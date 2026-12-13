import * as vscode from "vscode";
import * as path from "path";
import { getScriptLocations, type ScriptLocation } from "./scriptLocations";
import { scriptRange } from "./scriptEditor";

type GutterMode = "off" | "favorites" | "all";

export function filterGutterScripts<T extends ScriptLocation>(
  scripts: readonly T[], mode: GutterMode, isPinned: (name: string) => boolean
): readonly T[] {
  if (mode === "all") return scripts;
  return mode === "favorites" ? scripts.filter(({ name }) => isPinned(name)) : [];
}

export type RunResult = { exitCode: number; durationMs?: number };
type RunScript = (
  uri: vscode.Uri, name: string, token: vscode.CancellationToken, started: () => void
) => Promise<RunResult>;

const GUTTER_SETTING = "npmPlay.gutterIcon";
const PACKAGE_GLOB = "**/package.json";

export class ScriptGutter implements vscode.Disposable {
  private readonly subscriptions: vscode.Disposable[];
  private controller?: vscode.TestController;
  private discovery?: vscode.CancellationTokenSource;
  private filesystemRefresh?: ReturnType<typeof setTimeout>;
  constructor(
    private readonly getIsPinned: () => (cwd: string, name: string) => boolean,
    private readonly runScript: RunScript
  ) {
    const watcher = vscode.workspace.createFileSystemWatcher(PACKAGE_GLOB);
    const onFileChanged = (uri: vscode.Uri) => {
      if (this.mode() === "off" || uri.path.split("/").includes("node_modules")) return;
      clearTimeout(this.filesystemRefresh);
      this.filesystemRefresh = setTimeout(() => this.requestRefresh(), 100);
    };
    this.subscriptions = [
      watcher,
      watcher.onDidCreate(onFileChanged),
      watcher.onDidChange(onFileChanged),
      watcher.onDidDelete(onFileChanged),
      vscode.workspace.onDidChangeWorkspaceFolders(() => this.requestRefresh()),
      vscode.workspace.onDidGrantWorkspaceTrust(() => this.requestRefresh()),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration(GUTTER_SETTING)) this.requestRefresh();
      })
    ];
    this.requestRefresh();
  }

  private mode(): GutterMode {
    if (!vscode.workspace.isTrusted) return "off";
    const setting = vscode.workspace.getConfiguration().get<string>(GUTTER_SETTING, "off");
    return setting === "all" || setting === "favorites" ? setting : "off";
  }

  requestRefresh(): void {
    void this.refresh().catch((error) => console.error("npm-play: Cannot refresh gutter scripts", error));
  }

  async refresh(): Promise<void> {
    this.cancelDiscovery();

    const mode = this.mode();
    if (mode === "off") {
      this.controller?.items.replace([]);
      return;
    }

    const discovery = this.discovery = new vscode.CancellationTokenSource();
    const token = discovery.token;
    try {
      const files = await vscode.workspace.findFiles(PACKAGE_GLOB, "**/node_modules/**", undefined, token);
      if (token.isCancellationRequested) return;
      const isPinned = this.getIsPinned();
      const packages = await Promise.all(files.map(async (uri) => {
        try {
          const bytes = await vscode.workspace.fs.readFile(uri);
          const scripts = getScriptLocations(new TextDecoder().decode(bytes));
          const cwd = path.dirname(uri.fsPath);
          return { uri, scripts: filterGutterScripts(scripts, mode, (name) => isPinned(cwd, name)) };
        } catch {
          // A package can be removed or become unreadable during discovery.
          return { uri, scripts: [] };
        }
      }));
      if (token.isCancellationRequested) return;
      if (!this.controller && !packages.some(({ scripts }) => scripts.length > 0)) return;

      const controller = this.controller ??= this.createController();
      const items: vscode.TestItem[] = [];
      for (const { uri, scripts } of packages) {
        for (const script of scripts) {
          const id = JSON.stringify([uri.toString(), script.name]);
          const item = controller.items.get(id) ?? controller.createTestItem(id, script.name, uri);
          item.range = scriptRange(script);
          item.description = vscode.workspace.asRelativePath(uri);
          items.push(item);
        }
      }
      controller.items.replace(items);
    } finally {
      if (this.discovery === discovery) {
        this.discovery = undefined;
        discovery.dispose();
      }
    }
  }

  private createController(): vscode.TestController {
    const controller = vscode.tests.createTestController("npm-play", "npm-play Scripts");
    controller.createRunProfile("Run npm-play Script", vscode.TestRunProfileKind.Run,
      (request, token) => this.run(controller, request, token), true);
    return controller;
  }

  private async run(controller: vscode.TestController, request: vscode.TestRunRequest, requestToken: vscode.CancellationToken): Promise<void> {
    const run = controller.createTestRun(request);
    const cancellation = new vscode.CancellationTokenSource();
    const tokens = [requestToken, run.token];
    const listeners = tokens.map((token) => token.onCancellationRequested(() => cancellation.cancel()));
    if (tokens.some((token) => token.isCancellationRequested)) cancellation.cancel();
    const items: vscode.TestItem[] = [];
    if (request.include) items.push(...request.include);
    else controller.items.forEach((item) => items.push(item));
    const excluded = new Set(request.exclude?.map((item) => item.id));
    try {
      // Run sequentially, including when VS Code requests a run of the entire controller.
      for (const item of items) {
        if (excluded.has(item.id)) continue;
        const current = controller.items.get(item.id);
        if (cancellation.token.isCancellationRequested || !current?.uri) {
          run.skipped(item);
          continue;
        }
        try {
          const result = await this.runScript(current.uri, current.label, cancellation.token, () => run.started(item));
          if (result.exitCode === -1) run.skipped(item); // TestRun has no cancelled state.
          else if (result.exitCode === 0) run.passed(item, result.durationMs);
          else run.failed(item, new vscode.TestMessage(`Script exited with code ${result.exitCode}. See the task terminal for output.`), result.durationMs);
        } catch (error) {
          run.errored(item, new vscode.TestMessage(error instanceof Error ? error.message : String(error)));
        }
      }
    } finally {
      listeners.forEach((listener) => listener.dispose());
      cancellation.dispose();
      run.end();
    }
  }

  dispose(): void {
    clearTimeout(this.filesystemRefresh);
    this.cancelDiscovery();
    this.controller?.dispose();
    this.subscriptions.forEach((subscription) => subscription.dispose());
  }

  private cancelDiscovery(): void {
    this.discovery?.cancel();
    this.discovery?.dispose();
    this.discovery = undefined;
  }
}
