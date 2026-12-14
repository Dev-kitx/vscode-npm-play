import * as vscode from "vscode";
import * as fs from "fs";
import * as path from "path";
import { getScriptLocations } from "./scriptLocations";
import { scriptRange } from "./scriptEditor";
import { ScriptGutter, type RunResult } from "./scriptGutter";
import { registerScriptFavoriteMenu } from "./scriptFavoriteMenu";
import { watchScriptHistoryVisibility } from "./scriptHistoryVisibility";

type PackageJson = { name?: string; scripts?: Record<string, string> };

type ScriptLensData = {
  fileUri: string;
  cwd: string;
  scriptName: string;
  scriptCmd?: string;
};

type ScriptKey = string;

type ScriptRunStatus = {
  running: boolean;
  lastExitCode?: number; // 0 = success, positive = fail, -1 = cancelled/killed
  lastRunAt?: number; // epoch ms
  runCount: number;
  lastDurationMs?: number; // how long the last run took
};

const STATE_SCRIPT_STATS = "npmPlay.stats.v1"; // workspaceState (map)
const STATE_PINNED = "npmPlay.pinned.v1"; // workspaceState (string[])
const TASK_TYPE = "npmPlay";
const STATS_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const STATS_MAX_ENTRIES = 200;

function readJsonFile<T>(filePath: string): T | undefined {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

function fileExists(p: string): boolean {
  try {
    fs.accessSync(p, fs.constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

function detectPackageManager(cwd: string): "npm" | "yarn" | "pnpm" {
  const hasPnpm = fileExists(path.join(cwd, "pnpm-lock.yaml"));
  const hasYarn = fileExists(path.join(cwd, "yarn.lock"));
  const hasNpm = fileExists(path.join(cwd, "package-lock.json"));

  if ([hasPnpm, hasYarn, hasNpm].filter(Boolean).length > 1) {
    const chosen = hasPnpm ? "pnpm" : hasYarn ? "yarn" : "npm";
    vscode.window.showWarningMessage(
      `npm-play: Multiple lock files detected in "${path.basename(cwd)}". Using ${chosen}. Consider removing extra lock files or setting npmPlay.packageManager explicitly.`
    );
  }

  if (hasPnpm) return "pnpm";
  if (hasYarn) return "yarn";
  if (hasNpm) return "npm";
  return "npm";
}

function getConfiguredPackageManager(cwd: string): "npm" | "yarn" | "pnpm" {
  const cfg = vscode.workspace.getConfiguration();
  const setting = cfg.get<string>("npmPlay.packageManager", "auto");
  if (setting === "npm" || setting === "yarn" || setting === "pnpm") return setting;
  return detectPackageManager(cwd);
}

function makeScriptKey(cwd: string, scriptName: string): ScriptKey {
  return `${cwd}::${scriptName}`;
}

function loadStatsMap(
  context: vscode.ExtensionContext
): Record<ScriptKey, ScriptRunStatus> {
  return context.workspaceState.get<Record<ScriptKey, ScriptRunStatus>>(
    STATE_SCRIPT_STATS,
    {}
  );
}

function pruneStatsMap(
  map: Record<ScriptKey, ScriptRunStatus>
): Record<ScriptKey, ScriptRunStatus> {
  const cutoff = Date.now() - STATS_MAX_AGE_MS;
  let entries = Object.entries(map).filter(
    ([, st]) => !st.lastRunAt || st.lastRunAt > cutoff
  );
  if (entries.length > STATS_MAX_ENTRIES) {
    entries.sort((a, b) => (b[1].lastRunAt ?? 0) - (a[1].lastRunAt ?? 0));
    entries = entries.slice(0, STATS_MAX_ENTRIES);
  }
  return Object.fromEntries(entries);
}

async function saveStatsMap(
  context: vscode.ExtensionContext,
  map: Record<ScriptKey, ScriptRunStatus>
): Promise<void> {
  await context.workspaceState.update(STATE_SCRIPT_STATS, pruneStatsMap(map));
}

function loadPinnedSet(context: vscode.ExtensionContext): Set<ScriptKey> {
  const keys = context.workspaceState.get<string[]>(STATE_PINNED, []);
  return new Set(keys);
}

async function savePinnedSet(
  context: vscode.ExtensionContext,
  set: Set<ScriptKey>
): Promise<void> {
  await context.workspaceState.update(STATE_PINNED, [...set]);
}

function getOrInitStatus(
  map: Record<ScriptKey, ScriptRunStatus>,
  key: ScriptKey
): ScriptRunStatus {
  if (!map[key]) {
    map[key] = { running: false, runCount: 0 };
  }
  return map[key];
}

function isDangerous(scriptName: string, scriptCmd?: string): boolean {
  const s = `${scriptName} ${scriptCmd ?? ""}`.toLowerCase();

  const keywords = [
    "rm",
    "remove",
    "delete",
    "clean",
    "purge",
    "prune",
    "reset",
    "wipe",
    "nuke",
    "uninstall",
    "reinstall",
    "format",
    "drop",
    "migrate:reset"
  ];

  return keywords.some((k) => s.includes(k));
}

function formatWhen(ts?: number): string {
  if (!ts) return "never";
  const diffMs = Date.now() - ts;
  const sec = Math.floor(diffMs / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  return `${day}d ago`;
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const min = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${min}m${s > 0 ? ` ${s}s` : ""}`;
}

function canRunScriptName(name: string): boolean {
  // VS Code still builds a shell command from the argument array. Reject
  // shell syntax and option-like names even where platform quoting differs.
  return /^[a-zA-Z0-9_.@]/.test(name) && !/[^a-zA-Z0-9_.@: /-]/.test(name) && name === name.trim();
}

function packageManagerExecutable(pm: string, platform = process.platform, searchPath = process.env.PATH ?? ""): string {
  if (platform !== "win32") return pm;
  // PowerShell can prefer npm.ps1 (or the equivalent Corepack shim) and
  // reject it under its execution policy. Use the existing .exe or .cmd.
  for (const dir of searchPath.split(path.win32.delimiter).filter(Boolean)) {
    for (const extension of [".exe", ".cmd"]) {
      if (fs.existsSync(path.win32.join(dir, pm + extension))) return pm + extension;
    }
  }
  return pm + ".cmd";
}

function createScriptExecution(
  cwd: string,
  pm: "npm" | "yarn" | "pnpm",
  scriptName: string,
  debug: boolean
): vscode.ShellExecution {
  return new vscode.ShellExecution(packageManagerExecutable(pm), [
    "run",
    { value: scriptName, quoting: vscode.ShellQuoting.Strong }
  ], {
    cwd,
    ...(debug ? { env: { NODE_OPTIONS: "--inspect-brk" } } : {})
  });
}

function makeTask(
  cwd: string,
  label: string,
  execution: vscode.ShellExecution,
  perScriptTerminal: boolean,
  scriptName?: string
): vscode.Task {
  const definition: vscode.TaskDefinition = {
    type: TASK_TYPE,
    cwd,
    label,
    scriptName
  };

  const wsFolder =
    vscode.workspace.getWorkspaceFolder(vscode.Uri.file(cwd)) ?? undefined;

  const task = new vscode.Task(
    definition,
    wsFolder ?? vscode.TaskScope.Workspace,
    label,
    "Package Script Runner",
    execution
  );

  task.presentationOptions = {
    reveal: vscode.TaskRevealKind.Always,
    panel: perScriptTerminal
      ? vscode.TaskPanelKind.Dedicated
      : vscode.TaskPanelKind.Shared,
    clear: false,
    focus: false
  };

  task.isBackground = false;
  return task;
}

async function confirmDanger(scriptName: string): Promise<boolean> {
  const cfg = vscode.workspace.getConfiguration();
  const enabled = cfg.get<boolean>("npmPlay.dangerConfirm", true);
  if (!enabled) return true;

  const pick = await vscode.window.showWarningMessage(
    `This script looks potentially destructive: "${scriptName}". Run anyway?`,
    { modal: true },
    "Run",
    "Cancel"
  );
  return pick === "Run";
}

function codeLensesShown(): boolean {
  return vscode.workspace.getConfiguration().get<string>("npmPlay.codeLens", "show") !== "hide";
}

function statusBadge(st?: ScriptRunStatus): string {
  return st?.running ? "●"
    : st?.lastExitCode === 0 ? "✔"
    : st?.lastExitCode === -1 ? "⊘"
    : typeof st?.lastExitCode === "number" ? "✖"
    : "";
}

function scriptTooltip(name: string, cmd: string, st?: ScriptRunStatus): vscode.MarkdownString {
  const result = st?.running ? "running"
    : st?.lastExitCode === 0 ? "last: success"
    : st?.lastExitCode === -1 ? "last: cancelled"
    : typeof st?.lastExitCode === "number" ? `last: fail (${st.lastExitCode})`
    : "last: unknown";
  const tooltip = new vscode.MarkdownString([
    `**${name}**`,
    "",
    `\`${cmd}\``,
    "",
    `**Status:** ${[statusBadge(st), result].filter(Boolean).join(" ")}`,
    `**Last run:** ${formatWhen(st?.lastRunAt)}`,
    `**Run count:** ${st?.runCount ?? 0}`,
    ...(typeof st?.lastDurationMs === "number" ? [`**Duration:** ${formatDuration(st.lastDurationMs)}`] : [])
  ].join("\n"));
  tooltip.isTrusted = false;
  return tooltip;
}

class PackageJsonScriptsCodeLensProvider implements vscode.CodeLensProvider, vscode.HoverProvider, vscode.Disposable {
  private readonly _onDidChangeCodeLenses = new vscode.EventEmitter<void>();
  public readonly onDidChangeCodeLenses = this._onDidChangeCodeLenses.event;
  private readonly _watcher: vscode.FileSystemWatcher;
  private readonly _configListener: vscode.Disposable;
  private readonly _trustListener: vscode.Disposable;

  constructor() {
    this._trustListener = vscode.workspace.onDidGrantWorkspaceTrust(() => this._onDidChangeCodeLenses.fire());
    this._configListener = vscode.workspace.onDidChangeConfiguration((e) => {
      if (
        e.affectsConfiguration("npmPlay.codeLens") ||
        e.affectsConfiguration("npmPlay.packageManager") ||
        e.affectsConfiguration("npmPlay.showDebugLens") ||
        e.affectsConfiguration("npmPlay.dangerConfirm") ||
        e.affectsConfiguration("npmPlay.terminalPerScript")
      ) {
        this._onDidChangeCodeLenses.fire();
      }
    });

    this._watcher = vscode.workspace.createFileSystemWatcher("**/package.json");
    this._watcher.onDidChange(() => this._onDidChangeCodeLenses.fire());
    this._watcher.onDidCreate(() => this._onDidChangeCodeLenses.fire());
    this._watcher.onDidDelete(() => this._onDidChangeCodeLenses.fire());
  }

  dispose() {
    this._watcher.dispose();
    this._configListener.dispose();
    this._trustListener.dispose();
    this._onDidChangeCodeLenses.dispose();
  }

  provideCodeLenses(
    document: vscode.TextDocument,
    token: vscode.CancellationToken
  ): vscode.CodeLens[] {
    if (token.isCancellationRequested || !vscode.workspace.isTrusted || !codeLensesShown()) return [];

    const filePath = document.uri.fsPath;
    const cwd = path.dirname(filePath);

    const pkg = readJsonFile<PackageJson>(filePath);
    const scripts = pkg?.scripts;
    if (!scripts || Object.keys(scripts).length === 0) return [];

    const showDebug = vscode.workspace
      .getConfiguration()
      .get<boolean>("npmPlay.showDebugLens", false);

    const lenses: vscode.CodeLens[] = [];

    // Status map (for badges + tooltips)
    const map = (this._context?.workspaceState
      ? this._context.workspaceState.get<Record<ScriptKey, ScriptRunStatus>>(
          STATE_SCRIPT_STATS,
          {}
        )
      : {}) as Record<ScriptKey, ScriptRunStatus>;

    for (const location of getScriptLocations(document.getText())) {
      const { name } = location;
      if (!Object.prototype.hasOwnProperty.call(scripts, name)) continue;
      const cmd = scripts[name];
      if (typeof cmd !== "string") continue;
      const range = scriptRange(location);

      const key = makeScriptKey(cwd, name);
      const st = map[key];

      const badge = statusBadge(st);

      const durationStr =
        badge && typeof st?.lastDurationMs === "number"
          ? ` ${formatDuration(st.lastDurationMs)}`
          : "";

      const tooltip = scriptTooltip(name, cmd, st);

      const data: ScriptLensData = {
        fileUri: document.uri.toString(),
        cwd,
        scriptName: name,
        scriptCmd: cmd
      };

      lenses.push(
        new vscode.CodeLens(range, {
          title: `▶ ${name}${badge ? `  ${badge}${durationStr}` : ""}`,
          tooltip: tooltip.value,
          command: "npmPlay.runScript",
          arguments: [data]
        })
      );

      if (showDebug) {
        lenses.push(
          new vscode.CodeLens(range, {
            title: `🐞 Debug`,
            tooltip: new vscode.MarkdownString(
              "Runs with `NODE_OPTIONS=--inspect-brk` (best-effort)."
            ).value,
            command: "npmPlay.runScriptDebug",
            arguments: [data]
          })
        );
      }
    }

    return lenses;
  }

  provideHover(document: vscode.TextDocument, position: vscode.Position, token: vscode.CancellationToken): vscode.Hover | undefined {
    if (token.isCancellationRequested || (vscode.workspace.isTrusted && codeLensesShown()) || !this._context) return;
    const location = getScriptLocations(document.getText()).find(({ line, column, keyLength }) =>
      position.line === line && position.character >= column && position.character < column + keyLength
    );
    if (!location) return;

    const { name, command } = location;
    const key = makeScriptKey(path.dirname(document.uri.fsPath), name);
    const status = loadStatsMap(this._context)[key];
    return new vscode.Hover(scriptTooltip(name, command, status), scriptRange(location));
  }

  private _context?: vscode.ExtensionContext;
  public setContext(ctx: vscode.ExtensionContext) {
    this._context = ctx;
    this._onDidChangeCodeLenses.fire();
  }
}

// ---- Script History Sidebar ----

class HistoryItem extends vscode.TreeItem {
  constructor(
    public readonly cwd: string,
    public readonly scriptName: string,
    public readonly status: ScriptRunStatus
  ) {
    super(scriptName, vscode.TreeItemCollapsibleState.None);

    const badge = statusBadge(status) || "○";

    const dur =
      typeof status.lastDurationMs === "number"
        ? ` · ${formatDuration(status.lastDurationMs)}`
        : "";

    this.description = `${badge}${dur} · ${path.basename(cwd)} · ${formatWhen(status.lastRunAt)}`;

    this.iconPath = status.running
      ? new vscode.ThemeIcon("loading~spin")
      : status.lastExitCode === 0
      ? new vscode.ThemeIcon("pass", new vscode.ThemeColor("testing.iconPassed"))
      : status.lastExitCode === -1
      ? new vscode.ThemeIcon("circle-slash")
      : typeof status.lastExitCode === "number"
      ? new vscode.ThemeIcon("error", new vscode.ThemeColor("testing.iconFailed"))
      : new vscode.ThemeIcon("circle-outline");

    const tooltipLines = [
      `**${scriptName}**`,
      "",
      `📁 ${path.basename(cwd)}`,
      `⏱ Last run: ${formatWhen(status.lastRunAt)}${typeof status.lastDurationMs === "number" ? ` (took ${formatDuration(status.lastDurationMs)})` : ""}`,
      `🔁 ${status.runCount} run${status.runCount !== 1 ? "s" : ""}`
    ];
    this.tooltip = new vscode.MarkdownString(tooltipLines.join("\n"));

    this.command = {
      command: "npmPlay.rerunFromHistory",
      title: "Re-run",
      arguments: [{ fileUri: "", cwd, scriptName } as ScriptLensData]
    };

    this.contextValue = "historyItem";
  }
}

class ScriptHistoryProvider
  implements vscode.TreeDataProvider<HistoryItem>, vscode.Disposable
{
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<
    HistoryItem | undefined | void
  >();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;
  private _context?: vscode.ExtensionContext;

  setContext(ctx: vscode.ExtensionContext) {
    this._context = ctx;
    this._onDidChangeTreeData.fire();
  }

  refresh() {
    this._onDidChangeTreeData.fire();
  }

  dispose() {
    this._onDidChangeTreeData.dispose();
  }

  getTreeItem(element: HistoryItem): vscode.TreeItem {
    return element;
  }

  getChildren(): HistoryItem[] {
    if (!this._context) return [];
    const map = loadStatsMap(this._context);

    return Object.entries(map)
      .filter(([, st]) => st.lastRunAt !== undefined)
      .sort((a, b) => (b[1].lastRunAt ?? 0) - (a[1].lastRunAt ?? 0))
      .slice(0, 50)
      .map(([key, st]) => {
        const sep = key.indexOf("::");
        const cwd = key.slice(0, sep);
        const scriptName = key.slice(sep + 2);
        return new HistoryItem(cwd, scriptName, st);
      });
  }
}

// ---- Command handlers ----

type RunOptions = { token: vscode.CancellationToken; started: () => void };
type PendingRun = {
  scriptName: string;
  startTime: number;
  exitCode?: number;
  options?: RunOptions;
  resolve: (result: RunResult) => void;
};

class ScriptRunner implements vscode.Disposable {
  private readonly pending = new Map<ScriptKey, PendingRun>();
  private readonly subscriptions: vscode.Disposable[];

  constructor(private readonly context: vscode.ExtensionContext, private readonly refresh: () => void) {
    this.subscriptions = [
      vscode.tasks.onDidStartTaskProcess(({ execution }) => {
        const key = this.taskKey(execution.task);
        if (key) this.pending.get(key)?.options?.started();
      }),
      vscode.tasks.onDidEndTaskProcess(({ execution, exitCode }) => {
        const key = this.taskKey(execution.task);
        const pending = key && this.pending.get(key);
        if (pending) pending.exitCode = exitCode;
      }),
      vscode.tasks.onDidEndTask(({ execution }) => {
        // A task can end without a process event (e.g. launch was cancelled).
        const key = this.taskKey(execution.task);
        if (key) this.finish(key, this.pending.get(key)?.exitCode ?? -1);
      })
    ];
  }

  private taskKey({ definition }: vscode.Task): ScriptKey | undefined {
    const { type, cwd, scriptName } = definition;
    if (type === TASK_TYPE && typeof cwd === "string" && typeof scriptName === "string") {
      return makeScriptKey(cwd, scriptName);
    }
  }

  async runScript({ cwd, scriptName }: ScriptLensData, debug = false, options?: RunOptions): Promise<RunResult> {
    if (options?.token.isCancellationRequested) return { exitCode: -1 };
    if (!vscode.workspace.isTrusted) {
      void vscode.window.showWarningMessage("npm-play: Trust this workspace before running package scripts.");
      return { exitCode: -1 };
    }

    if (!canRunScriptName(scriptName)) {
      void vscode.window.showWarningMessage("npm-play: This script name cannot be passed safely to the shell.");
      return { exitCode: -1 };
    }

    // Use the current saved command, including for runs launched from history or Testing.
    const scripts = readJsonFile<PackageJson>(path.join(cwd, "package.json"))?.scripts;
    const savedCommand = scripts && Object.prototype.hasOwnProperty.call(scripts, scriptName) ? scripts[scriptName] : undefined;
    if (typeof savedCommand !== "string") {
      void vscode.window.showWarningMessage(`npm-play: "${scriptName}" is not a script in the saved package.json.`);
      return { exitCode: -1 };
    }
    const pm = getConfiguredPackageManager(cwd);
    if (isDangerous(scriptName, savedCommand) && !(await confirmDanger(scriptName))) {
      return { exitCode: -1 };
    }

    const key = makeScriptKey(cwd, scriptName);
    if (options?.token.isCancellationRequested || this.pending.has(key)) return { exitCode: -1 };

    const config = vscode.workspace.getConfiguration();
    const perScriptTerminal = config.get<boolean>("npmPlay.terminalPerScript", true);
    const label = perScriptTerminal
      ? `npm-play: ${scriptName} (${path.basename(cwd)})`
      : config.get<string>("npmPlay.terminalName", "npm-play Scripts");
    const task = makeTask(cwd, label, createScriptExecution(cwd, pm, scriptName, debug), perScriptTerminal, scriptName);

    const map = loadStatsMap(this.context);
    const st = getOrInitStatus(map, key);
    const startTime = Date.now();
    st.running = true;
    st.runCount = (st.runCount ?? 0) + 1;
    st.lastRunAt = startTime;
    const completion = new Promise<RunResult>((resolve) => this.pending.set(key, { scriptName, startTime, options, resolve }));

    let cancellation: vscode.Disposable | undefined;
    try {
      await saveStatsMap(this.context, map);
      this.refresh();
      if (options?.token.isCancellationRequested) {
        this.finish(key, -1);
      } else {
        const execution = await vscode.tasks.executeTask(task);
        cancellation = options?.token.onCancellationRequested(() => execution.terminate());
        if (options?.token.isCancellationRequested && this.pending.has(key)) execution.terminate();
      }
      return await completion;
    } catch (error) {
      this.finish(key, 1);
      throw error;
    } finally {
      cancellation?.dispose();
    }
  }

  private finish(key: ScriptKey, code: number): void {
    const pending = this.pending.get(key);
    if (!pending) return;
    this.pending.delete(key);
    const exitCode = pending.options?.token.isCancellationRequested ? -1 : code;
    const durationMs = Date.now() - pending.startTime;
    const map = loadStatsMap(this.context);
    const st = getOrInitStatus(map, key);
    st.running = false;
    st.lastExitCode = exitCode;
    st.lastRunAt = Date.now();
    st.lastDurationMs = durationMs;
    void saveStatsMap(this.context, map)
      .catch((error) => console.error("npm-play: Cannot save script status", error))
      .then(() => {
        this.refresh();
        const notifyAfterMs = vscode.workspace.getConfiguration().get<number>("npmPlay.notifyAfterMs", 0);
        if (notifyAfterMs > 0 && durationMs >= notifyAfterMs) {
          void vscode.window.showInformationMessage(
            `npm-play: "${pending.scriptName}" finished ${statusBadge(st)} in ${formatDuration(durationMs)}`
          );
        }
        pending.resolve({ exitCode, durationMs });
      });
  }

  dispose(): void {
    this.subscriptions.forEach((subscription) => subscription.dispose());
  }
}

async function runLauncher(context: vscode.ExtensionContext, runner: ScriptRunner): Promise<void> {
  const files = await vscode.workspace.findFiles(
    "**/package.json",
    "**/node_modules/**",
    50
  );

  type LauncherItem = vscode.QuickPickItem & { data?: ScriptLensData };

  // Build per-package groups
  const groups: Array<{ groupLabel: string; items: LauncherItem[] }> = [];

  for (const uri of files) {
    const filePath = uri.fsPath;
    const cwd = path.dirname(filePath);
    const pkg = readJsonFile<PackageJson>(filePath);
    const scripts = pkg?.scripts;
    if (!scripts) continue;

    const rel = vscode.workspace.asRelativePath(uri);
    const groupLabel = pkg.name ? `${pkg.name}  —  ${rel}` : rel;
    const items: LauncherItem[] = [];

    for (const [name, cmd] of Object.entries(scripts)) {
      items.push({
        label: `▶ ${name}`,
        description: cmd,
        data: { fileUri: uri.toString(), cwd, scriptName: name, scriptCmd: cmd }
      });
    }

    if (items.length > 0) groups.push({ groupLabel, items });
  }

  if (groups.length === 0) {
    vscode.window.showInformationMessage("No package.json scripts found in workspace.");
    return;
  }

  const pinned = loadPinnedSet(context);
  const allItems: LauncherItem[] = [];

  // Pinned section first
  const pinnedItems: LauncherItem[] = [];
  for (const group of groups) {
    for (const item of group.items) {
      const key = makeScriptKey(item.data!.cwd, item.data!.scriptName);
      if (pinned.has(key)) {
        pinnedItems.push({ ...item, label: `⭐ ${item.label.slice(2).trim()}` });
      }
    }
  }

  if (pinnedItems.length > 0) {
    allItems.push({ label: "Pinned", kind: vscode.QuickPickItemKind.Separator });
    allItems.push(...pinnedItems);
    allItems.push({ label: "All Scripts", kind: vscode.QuickPickItemKind.Separator });
  }

  for (const group of groups) {
    allItems.push({ label: group.groupLabel, kind: vscode.QuickPickItemKind.Separator });
    allItems.push(...group.items);
  }

  const pick = await vscode.window.showQuickPick(allItems, {
    placeHolder: "Pick a script to run",
    matchOnDescription: true,
    matchOnDetail: true
  });

  if (!pick?.data) return;

  await runner.runScript(pick.data);
}

async function toggleFavorite(context: vscode.ExtensionContext, cwd: string, scriptName: string): Promise<void> {
  const pinned = loadPinnedSet(context);
  const key = makeScriptKey(cwd, scriptName);
  const wasPinned = pinned.delete(key);
  if (!wasPinned) pinned.add(key);
  await savePinnedSet(context, pinned);
  void vscode.window.showInformationMessage(
    wasPinned ? `npm-play: Unpinned "${scriptName}"` : `npm-play: Pinned "${scriptName}" ⭐`
  );
}

async function togglePin(context: vscode.ExtensionContext): Promise<boolean> {
  const files = await vscode.workspace.findFiles(
    "**/package.json",
    "**/node_modules/**",
    50
  );

  const pinned = loadPinnedSet(context);

  type PinItem = vscode.QuickPickItem & { data: ScriptLensData };
  const items: PinItem[] = [];

  for (const uri of files) {
    const filePath = uri.fsPath;
    const cwd = path.dirname(filePath);
    const pkg = readJsonFile<PackageJson>(filePath);
    const scripts = pkg?.scripts;
    if (!scripts) continue;

    for (const [name, cmd] of Object.entries(scripts)) {
      const key = makeScriptKey(cwd, name);
      items.push({
        label: `${pinned.has(key) ? "⭐" : "☆"}  ${name}`,
        description: vscode.workspace.asRelativePath(uri),
        detail: cmd,
        data: { fileUri: uri.toString(), cwd, scriptName: name, scriptCmd: cmd }
      });
    }
  }

  if (items.length === 0) {
    vscode.window.showInformationMessage("No scripts found.");
    return false;
  }

  const pick = await vscode.window.showQuickPick(items, {
    placeHolder: "Select a script to pin or unpin  (⭐ = currently pinned)",
    matchOnDescription: true,
    matchOnDetail: true
  });

  if (!pick) return false;

  await toggleFavorite(context, pick.data.cwd, pick.data.scriptName);
  return true;
}

// ---- Extension lifecycle ----

export function activate(context: vscode.ExtensionContext) {
  const provider = new PackageJsonScriptsCodeLensProvider();
  provider.setContext(context);
  context.subscriptions.push(provider); // ensures watcher + listeners are disposed on deactivation

  const packageJsonSelector = { language: "json", pattern: "**/package.json" };
  context.subscriptions.push(
    vscode.languages.registerCodeLensProvider(packageJsonSelector, provider),
    vscode.languages.registerHoverProvider(packageJsonSelector, provider)
  );

  const historyProvider = new ScriptHistoryProvider();
  historyProvider.setContext(context);
  context.subscriptions.push(historyProvider);
  context.subscriptions.push(
    vscode.window.registerTreeDataProvider("npmPlay.historyView", historyProvider),
    watchScriptHistoryVisibility()
  );

  const runner = new ScriptRunner(context, () => {
    provider.setContext(context);
    historyProvider.refresh();
  });
  const gutter = new ScriptGutter(
    () => {
      const pinned = loadPinnedSet(context);
      return (cwd, scriptName) => pinned.has(makeScriptKey(cwd, scriptName));
    },
    (uri, scriptName, token, started) => runner.runScript(
      { fileUri: uri.toString(), cwd: path.dirname(uri.fsPath), scriptName },
      false, { token, started }
    )
  );
  context.subscriptions.push(runner, gutter, ...registerScriptFavoriteMenu(async (uri, name) => {
    await toggleFavorite(context, path.dirname(uri.fsPath), name);
    gutter.requestRefresh();
  }));

  context.subscriptions.push(
    vscode.commands.registerCommand(
      "npmPlay.runScript",
      async (data: ScriptLensData) => {
        if (!data?.cwd || !data?.scriptName) return;
        await runner.runScript(data);
      }
    ),

    vscode.commands.registerCommand(
      "npmPlay.runScriptDebug",
      async (data: ScriptLensData) => {
        if (!data?.cwd || !data?.scriptName) return;
        await runner.runScript(data, true);
      }
    ),

    vscode.commands.registerCommand("npmPlay.launcher", async () => {
      await runLauncher(context, runner);
    }),

    vscode.commands.registerCommand("npmPlay.togglePin", async () => {
      if (await togglePin(context)) gutter.requestRefresh();
    }),

    vscode.commands.registerCommand(
      "npmPlay.rerunFromHistory",
      async (data: ScriptLensData) => {
        if (!data?.cwd || !data?.scriptName) return;
        await runner.runScript(data);
      }
    )
  );

  // Status bar launcher
  const enableStatusBar = vscode.workspace
    .getConfiguration()
    .get<boolean>("npmPlay.enableStatusBar", true);

  if (enableStatusBar) {
    const item = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Left,
      100
    );

    const statusText = vscode.workspace
      .getConfiguration()
      .get<string>("npmPlay.statusBarText", "npm-play ▶");

    item.name = "Package Script Launcher";
    item.text = statusText;
    item.tooltip = "npm-play: Script Launcher";
    item.command = "npmPlay.launcher";
    item.show();
    context.subscriptions.push(item);
  }
}

export function deactivate() {}

// ---- test exports (no runtime impact) ----
export const __test__ = {
  readJsonFile,
  fileExists,
  detectPackageManager,
  getConfiguredPackageManager,
  makeScriptKey,
  loadStatsMap,
  saveStatsMap,
  pruneStatsMap,
  loadPinnedSet,
  savePinnedSet,
  getOrInitStatus,
  isDangerous,
  formatWhen,
  formatDuration,
  canRunScriptName,
  packageManagerExecutable,
  createScriptExecution,
  makeTask,
  confirmDanger,
  PackageJsonScriptsCodeLensProvider,
  ScriptHistoryProvider,
  HistoryItem,
};
