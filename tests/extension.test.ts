import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as path from "path";

// IMPORTANT: mock fs BEFORE importing the extension module
vi.mock("fs", () => {
  return {
    readFileSync: vi.fn(),
    accessSync: vi.fn(),
    existsSync: vi.fn(),
    constants: { F_OK: 0 },
  };
});

// Mock vscode BEFORE importing the extension module
vi.mock("vscode", () => {
  // Minimal VS Code surface needed for unit tests
  class MarkdownString {
    value: string;
    isTrusted = false;
    constructor(value: string) {
      this.value = value;
    }
  }
  class Position {
    constructor(public line: number, public character: number) {}
  }
  class Range {
    constructor(public start: Position, public end: Position) {}
  }
  class CodeLens {
    constructor(public range: Range, public command?: any) {}
  }
  class Hover {
    constructor(public contents: MarkdownString, public range: Range) {}
  }
  class EventEmitter<T> {
    private _listeners: Array<(e: T) => void> = [];
    event = (listener: (e: T) => void) => {
      this._listeners.push(listener);
      return { dispose: () => {} };
    };
    fire = (e: T) => {
      for (const l of this._listeners) l(e);
    };
    dispose() {}
  }

  class CancellationTokenSource {
    private readonly emitter = new EventEmitter<void>();
    readonly token = {
      isCancellationRequested: false,
      onCancellationRequested: this.emitter.event
    };
    cancel() {
      if (this.token.isCancellationRequested) return;
      this.token.isCancellationRequested = true;
      this.emitter.fire();
    }
    dispose() {}
  }
  class TestMessage {
    constructor(public message: string) {}
  }

  // Task-related minimal mocks
  class ShellExecution {
    constructor(public command: string, public args: any[], public options: any) {}
  }
  class Task {
    public presentationOptions: any;
    public isBackground = false;
    constructor(
      public definition: any,
      public scope: any,
      public name: string,
      public source: string,
      public execution: any
    ) {}
  }

  class TreeItem {
    label: string;
    collapsibleState: number;
    description?: string;
    iconPath?: any;
    tooltip?: any;
    command?: any;
    contextValue?: string;
    constructor(label: string, collapsibleState: number = 0) {
      this.label = label;
      this.collapsibleState = collapsibleState;
    }
  }

  class ThemeIcon {
    constructor(public id: string, public color?: any) {}
  }

  class ThemeColor {
    constructor(public id: string) {}
  }

  const configStore = new Map<string, any>();

  const vscodeMock = {
    MarkdownString,
    Position,
    Range,
    CodeLens,
    Hover,
    EventEmitter,
    CancellationTokenSource,
    TestMessage,
    TestRunProfileKind: { Run: 1 },
    ShellExecution,
    Task,
    TreeItem,
    ThemeIcon,
    ThemeColor,
    TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
    QuickPickItemKind: { Separator: -1, Default: 0 },
    TaskScope: { Workspace: "Workspace" },
    TaskRevealKind: { Always: "Always" },
    TaskPanelKind: { Dedicated: "Dedicated", Shared: "Shared" },
    ShellQuoting: { Strong: 2 },
    Uri: {
      file: (p: string) => ({ path: p, fsPath: p, toString: () => `file://${p}` }),
    },
    workspace: {
      isTrusted: true,
      onDidGrantWorkspaceTrust: vi.fn(() => ({ dispose: vi.fn() })),
      getConfiguration: vi.fn(() => ({
        get: (key: string, def: any) => {
          return configStore.has(key) ? configStore.get(key) : def;
        },
      })),
      getWorkspaceFolder: vi.fn(() => undefined),
      createFileSystemWatcher: vi.fn(() => ({
        onDidChange: vi.fn(() => ({ dispose: vi.fn() })),
        onDidCreate: vi.fn(() => ({ dispose: vi.fn() })),
        onDidDelete: vi.fn(() => ({ dispose: vi.fn() })),
        dispose: vi.fn(),
      })),
      onDidChangeConfiguration: vi.fn(() => ({ dispose: vi.fn() })),
      onDidChangeWorkspaceFolders: vi.fn(() => ({ dispose: vi.fn() })),
      onDidChangeTextDocument: vi.fn(() => ({ dispose: vi.fn() })),
      findFiles: vi.fn(async () => []),
      fs: { readFile: vi.fn() },
      asRelativePath: vi.fn((u: any) => u.fsPath ?? String(u)),
    },
    window: {
      activeTextEditor: undefined,
      onDidChangeActiveTextEditor: vi.fn(() => ({ dispose: vi.fn() })),
      showWarningMessage: vi.fn(async () => "Cancel"),
      showInformationMessage: vi.fn(async () => undefined),
      showQuickPick: vi.fn(async () => undefined),
      createStatusBarItem: vi.fn(() => ({
        text: "",
        tooltip: "",
        command: "",
        show: vi.fn(),
        dispose: vi.fn(),
      })),
      registerTreeDataProvider: vi.fn(() => ({ dispose: () => {} })),
    },
    tasks: {
      executeTask: vi.fn(async () => undefined),
      onDidStartTaskProcess: vi.fn(() => ({ dispose: vi.fn() })),
      onDidEndTaskProcess: vi.fn(() => ({ dispose: vi.fn() })),
      onDidEndTask: vi.fn(() => ({ dispose: vi.fn() })),
    },
    tests: { createTestController: vi.fn() },
    languages: {
      registerCodeLensProvider: vi.fn(() => ({ dispose: () => {} })),
      registerHoverProvider: vi.fn(() => ({ dispose: () => {} })),
    },
    commands: {
      registerCommand: vi.fn(() => ({ dispose: () => {} })),
      executeCommand: vi.fn(async () => undefined),
    },
    StatusBarAlignment: { Left: 1 },
  };

  // helper for tests to set config
  (vscodeMock as any).__setConfig = (key: string, value: any) => {
    configStore.set(key, value);
  };
  (vscodeMock as any).__clearConfig = () => configStore.clear();

  return vscodeMock;
});

import * as fs from "fs";
import * as vscode from "vscode";
import { activate, __test__ } from "../src/extension";
import { getScriptLocations } from "../src/scriptLocations";
import { filterGutterScripts, ScriptGutter } from "../src/scriptGutter";
import { watchScriptHistoryVisibility } from "../src/scriptHistoryVisibility";

describe("npm-play package scripts - unit tests", () => {
  beforeEach(() => {
    (vscode as any).__clearConfig?.();
    Object.assign(vscode.workspace, { isTrusted: true });
    vi.clearAllMocks();
    vi.mocked(vscode.workspace.findFiles).mockReset().mockResolvedValue([]);
  });

  describe("readJsonFile", () => {
    it("returns parsed JSON for valid file", () => {
      (fs.readFileSync as any).mockReturnValueOnce(JSON.stringify({ scripts: { test: "vitest" } }));
      const out = __test__.readJsonFile<{ scripts: Record<string, string> }>("package.json");
      expect(out?.scripts?.test).toBe("vitest");
    });

    it("returns undefined on read/parse error", () => {
      (fs.readFileSync as any).mockImplementationOnce(() => {
        throw new Error("boom");
      });
      const out = __test__.readJsonFile<any>("missing.json");
      expect(out).toBeUndefined();
    });
  });

  describe("fileExists", () => {
    it("returns true when accessSync succeeds", () => {
      (fs.accessSync as any).mockImplementationOnce(() => {});
      expect(__test__.fileExists("/x")).toBe(true);
    });

    it("returns false when accessSync throws", () => {
      (fs.accessSync as any).mockImplementationOnce(() => {
        throw new Error("nope");
      });
      expect(__test__.fileExists("/x")).toBe(false);
    });
  });

  describe("detectPackageManager", () => {
    it("returns pnpm if pnpm-lock.yaml exists", () => {
      const cwd = "/repo";
      (fs.accessSync as any).mockImplementation((p: string) => {
        if (p === path.join(cwd, "pnpm-lock.yaml")) return;
        throw new Error("no");
      });
      expect(__test__.detectPackageManager(cwd)).toBe("pnpm");
    });

    it("returns yarn if yarn.lock exists", () => {
      const cwd = "/repo";
      (fs.accessSync as any).mockImplementation((p: string) => {
        if (p === path.join(cwd, "yarn.lock")) return;
        throw new Error("no");
      });
      expect(__test__.detectPackageManager(cwd)).toBe("yarn");
    });

    it("returns npm if package-lock.json exists", () => {
      const cwd = "/repo";
      (fs.accessSync as any).mockImplementation((p: string) => {
        if (p === path.join(cwd, "package-lock.json")) return;
        throw new Error("no");
      });
      expect(__test__.detectPackageManager(cwd)).toBe("npm");
    });

    it("defaults to npm if no lock files exist", () => {
      (fs.accessSync as any).mockImplementation(() => {
        throw new Error("no");
      });
      expect(__test__.detectPackageManager("/repo")).toBe("npm");
    });
  });

  describe("getConfiguredPackageManager", () => {
    it("returns configured value when set to npm/yarn/pnpm", () => {
      (vscode as any).__setConfig("npmPlay.packageManager", "yarn");
      expect(__test__.getConfiguredPackageManager("/repo")).toBe("yarn");
    });

    it("uses auto detection when config is auto", () => {
      (vscode as any).__setConfig("npmPlay.packageManager", "auto");
      (fs.accessSync as any).mockImplementation((p: string) => {
        if (p.endsWith("pnpm-lock.yaml")) return;
        throw new Error("no");
      });
      expect(__test__.getConfiguredPackageManager("/repo")).toBe("pnpm");
    });
  });

  describe("makeScriptKey", () => {
    it("creates stable key", () => {
      expect(__test__.makeScriptKey("/repo", "build")).toBe("/repo::build");
    });
  });

  describe("getOrInitStatus", () => {
    it("initializes missing status", () => {
      const map: any = {};
      const st = __test__.getOrInitStatus(map, "k1");
      expect(st.running).toBe(false);
      expect(st.runCount).toBe(0);
      expect(map.k1).toBeDefined();
    });

    it("returns existing status unchanged", () => {
      const map: any = { k1: { running: true, runCount: 7, lastExitCode: 0 } };
      const st = __test__.getOrInitStatus(map, "k1");
      expect(st.running).toBe(true);
      expect(st.runCount).toBe(7);
      expect(st.lastExitCode).toBe(0);
    });
  });

  describe("isDangerous", () => {
    it("flags dangerous names/commands", () => {
      expect(__test__.isDangerous("clean")).toBe(true);
      expect(__test__.isDangerous("build", "rm -rf dist")).toBe(true);
      expect(__test__.isDangerous("migrate:reset")).toBe(true);
    });

    it("does not flag normal scripts", () => {
      expect(__test__.isDangerous("build", "tsc -p .")).toBe(false);
      expect(__test__.isDangerous("test", "vitest run")).toBe(false);
    });
  });

  describe("formatWhen", () => {
    it("returns 'never' when no timestamp", () => {
      expect(__test__.formatWhen(undefined)).toBe("never");
    });

    it("formats seconds/minutes/hours/days", () => {
      const now = Date.now();
      expect(__test__.formatWhen(now - 5_000)).toMatch(/s ago$/);
      expect(__test__.formatWhen(now - 120_000)).toMatch(/m ago$/);
      expect(__test__.formatWhen(now - 3_600_000)).toMatch(/h ago$/);
      expect(__test__.formatWhen(now - 3 * 24 * 3_600_000)).toMatch(/d ago$/);
    });
  });

  describe("script execution", () => {
    it.each(["npm", "yarn", "pnpm"] as const)("passes a strongly quoted script argument to %s run", (manager) => {
      expect(__test__.createScriptExecution("/repo", manager, "build preview", false)).toMatchObject({
        command: process.platform === "win32" ? `${manager}.cmd` : manager,
        args: ["run", { value: "build preview", quoting: vscode.ShellQuoting.Strong }],
        options: { cwd: "/repo" }
      });
    });

    it("sets NODE_OPTIONS through the task environment", () => {
      expect(__test__.createScriptExecution("/repo", "npm", "dev", true).options?.env)
        .toEqual({ NODE_OPTIONS: "--inspect-brk" });
    });

    it("uses Windows shims without depending on PowerShell script policy", () => {
      expect(__test__.packageManagerExecutable("npm", "win32", "")).toBe("npm.cmd");
      vi.mocked(fs.existsSync).mockReturnValueOnce(true);
      expect(__test__.packageManagerExecutable("pnpm", "win32", "C:\\tools")).toBe("pnpm.exe");
      expect(__test__.packageManagerExecutable("yarn", "linux", "")).toBe("yarn");
    });

    it("allows common names but rejects shell syntax, option prefixes and line breaks", () => {
      for (const name of ["lint", "build:watch", "build preview", "test/unit", "@preview"]) {
        expect(__test__.canRunScriptName(name)).toBe(true);
      }
      for (const name of ["", "--version", "build\n", " spaced", "build&check", "test%PATH%", "foo'bar"]) {
        expect(__test__.canRunScriptName(name)).toBe(false);
      }
    });
  });

  describe("getScriptLocations", () => {
    it("returns correct line for script key", () => {
      const txt = [
        "{",
        '  "scripts": {',
        '    "build": "tsc -p .",',
        '    "test": "vitest"',
        "  }",
        "}",
      ].join("\n");

      expect(getScriptLocations(txt).map(({ name, line }) => [name, line]))
        .toEqual([["build", 2], ["test", 3]]);
    });

    it("uses the top-level script keys, not matching names in values or nested objects", () => {
      const txt = [
        "{",
        '  "other": { "scripts": { "test": "wrong" } },',
        '  "scripts": {',
        '    "echo": "test",',
        '    "te\\u0073t": "vitest"',
        "  }",
        "}"
      ].join("\r\n");

      expect(getScriptLocations(txt)[1]).toEqual({
        name: "test", command: "vitest", line: 4, column: 4, keyLength: 11
      });
    });
  });

  describe("confirmDanger", () => {
    it("returns true when dangerConfirm disabled", async () => {
      (vscode as any).__setConfig("npmPlay.dangerConfirm", false);
      const ok = await __test__.confirmDanger("clean");
      expect(ok).toBe(true);
      expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();
    });

    it("shows modal and returns true only when user picks Run", async () => {
      (vscode as any).__setConfig("npmPlay.dangerConfirm", true);
      (vscode.window.showWarningMessage as any).mockResolvedValueOnce("Run");
      const ok = await __test__.confirmDanger("clean");
      expect(ok).toBe(true);

      (vscode.window.showWarningMessage as any).mockResolvedValueOnce("Cancel");
      const ok2 = await __test__.confirmDanger("clean");
      expect(ok2).toBe(false);
    });
  });

  describe("formatDuration", () => {
    it("formats milliseconds below 1s", () => {
      expect(__test__.formatDuration(500)).toBe("500ms");
    });

    it("formats seconds with one decimal", () => {
      expect(__test__.formatDuration(3500)).toBe("3.5s");
    });

    it("formats minutes and seconds", () => {
      expect(__test__.formatDuration(90_000)).toBe("1m 30s");
      expect(__test__.formatDuration(60_000)).toBe("1m");
    });
  });

  describe("pruneStatsMap", () => {
    it("removes entries older than 30 days", () => {
      const old = Date.now() - 31 * 24 * 60 * 60 * 1000;
      const map: any = {
        "a::build": { running: false, runCount: 1, lastRunAt: old },
        "a::test": { running: false, runCount: 1, lastRunAt: Date.now() },
      };
      const pruned = __test__.pruneStatsMap(map);
      expect(pruned["a::build"]).toBeUndefined();
      expect(pruned["a::test"]).toBeDefined();
    });

    it("keeps entries with no lastRunAt (never run externally)", () => {
      const map: any = {
        "a::build": { running: false, runCount: 0 },
      };
      const pruned = __test__.pruneStatsMap(map);
      expect(pruned["a::build"]).toBeDefined();
    });
  });

  describe("loadPinnedSet / savePinnedSet", () => {
    it("returns empty set when nothing stored", () => {
      const fakeCtx = {
        workspaceState: {
          get: vi.fn((_k: string, def: any) => def),
          update: vi.fn(),
        },
      } as any;
      const set = __test__.loadPinnedSet(fakeCtx);
      expect(set.size).toBe(0);
    });

    it("round-trips pinned keys", async () => {
      const store = new Map<string, any>();
      const fakeCtx = {
        workspaceState: {
          get: vi.fn((k: string, def: any) => store.get(k) ?? def),
          update: vi.fn(async (k: string, v: any) => { store.set(k, v); }),
        },
      } as any;

      const set = new Set(["/repo::build", "/repo::test"]);
      await __test__.savePinnedSet(fakeCtx, set);
      const loaded = __test__.loadPinnedSet(fakeCtx);
      expect(loaded.has("/repo::build")).toBe(true);
      expect(loaded.has("/repo::test")).toBe(true);
      expect(loaded.size).toBe(2);
    });
  });

  describe("ScriptHistoryProvider", () => {
    it("returns items sorted by lastRunAt descending", () => {
      const now = Date.now();
      const fakeCtx = {
        workspaceState: {
          get: vi.fn((_k: string, def: any) => ({
            "/repo::build": { running: false, runCount: 2, lastRunAt: now - 5000, lastExitCode: 0 },
            "/repo::test": { running: false, runCount: 1, lastRunAt: now - 1000, lastExitCode: 1 },
          })),
        },
      } as any;

      const hp = new __test__.ScriptHistoryProvider();
      hp.setContext(fakeCtx);
      const children = hp.getChildren();

      expect(children.length).toBe(2);
      // test ran more recently so should be first
      expect(children[0].scriptName).toBe("test");
      expect(children[1].scriptName).toBe("build");
    });

    it("excludes scripts that have never run", () => {
      const fakeCtx = {
        workspaceState: {
          get: vi.fn((_k: string, def: any) => ({
            "/repo::build": { running: false, runCount: 0 }, // no lastRunAt
          })),
        },
      } as any;

      const hp = new __test__.ScriptHistoryProvider();
      hp.setContext(fakeCtx);
      expect(hp.getChildren().length).toBe(0);
    });
  });

  describe("Script History visibility", () => {
    const manifest = vscode.Uri.file("/repo/packages/app/package.json");
    const setContext = vi.mocked(vscode.commands.executeCommand);
    const findFiles = vi.mocked(vscode.workspace.findFiles);

    it("tracks workspace manifests on activation, creation, deletion and folder changes", async () => {
      const visibility = watchScriptHistoryVisibility();
      const watcher = vi.mocked(vscode.workspace.createFileSystemWatcher).mock.lastCall!;
      const { value: events } = vi.mocked(vscode.workspace.createFileSystemWatcher).mock.results[0];
      const onCreate = vi.mocked(events.onDidCreate).mock.lastCall![0];
      const onDelete = vi.mocked(events.onDidDelete).mock.lastCall![0];
      const onFoldersChanged = vi.mocked(vscode.workspace.onDidChangeWorkspaceFolders).mock.lastCall![0];
      try {
        expect(watcher).toEqual(["**/package.json", false, true, false]);
        expect(findFiles).toHaveBeenCalledWith("**/package.json", "**/node_modules/**", 1);
        await vi.waitFor(() => expect(setContext).toHaveBeenLastCalledWith("setContext", "npmPlay.hasPackageJson", false));

        onCreate(vscode.Uri.file("/repo/node_modules/dependency/package.json"));
        expect(findFiles).toHaveBeenCalledOnce();

        findFiles.mockResolvedValueOnce([manifest]);
        onCreate(manifest);
        await vi.waitFor(() => expect(setContext).toHaveBeenLastCalledWith("setContext", "npmPlay.hasPackageJson", true));

        onDelete(manifest);
        await vi.waitFor(() => expect(setContext).toHaveBeenLastCalledWith("setContext", "npmPlay.hasPackageJson", false));

        findFiles.mockResolvedValueOnce([manifest]);
        onFoldersChanged({ added: [], removed: [] });
        await vi.waitFor(() => expect(setContext).toHaveBeenLastCalledWith("setContext", "npmPlay.hasPackageJson", true));
      } finally {
        visibility.dispose();
      }
      expect(events.dispose).toHaveBeenCalledOnce();
    });

    it("does not restore the view from an older search after the last manifest is removed", async () => {
      let finishInitialScan!: (value: vscode.Uri[]) => void;
      findFiles.mockImplementationOnce(() => new Promise((resolve) => { finishInitialScan = resolve; }));
      const visibility = watchScriptHistoryVisibility();
      const { value: events } = vi.mocked(vscode.workspace.createFileSystemWatcher).mock.results[0];
      try {
        vi.mocked(events.onDidDelete).mock.lastCall![0](manifest);
        await vi.waitFor(() => expect(setContext).toHaveBeenCalledWith("setContext", "npmPlay.hasPackageJson", false));
        finishInitialScan([manifest]);
        await Promise.resolve();
        expect(setContext).toHaveBeenCalledOnce();
      } finally {
        visibility.dispose();
      }
    });
  });

  describe("gutter scripts", () => {
    const packageUri = vscode.Uri.file("/repo/package.json");
    const packageJson = '{\n  "scripts": {\n    "build": "tsc",\n    "test": "vitest",\n    "clean": "echo clean"\n  }\n}';
    const settingsChanged = (key: string) => ({ affectsConfiguration: (setting: string) => setting === key });

    function mockTestingController() {
      const items = new Map<string, vscode.TestItem>();
      const cancellation = new vscode.CancellationTokenSource();
      const run = {
        token: cancellation.token,
        started: vi.fn(),
        passed: vi.fn(),
        failed: vi.fn(),
        skipped: vi.fn(),
        errored: vi.fn(),
        end: vi.fn()
      };
      const controller = {
        items: {
          get: (id: string) => items.get(id),
          forEach: (callback: (item: vscode.TestItem) => void) => items.forEach((item) => callback(item)),
          replace: (replacement: readonly vscode.TestItem[]) => {
            items.clear();
            replacement.forEach((item) => items.set(item.id, item));
          },
        },
        createTestItem: vi.fn((id, label, uri) => ({ id, label, uri })),
        createRunProfile: vi.fn(),
        createTestRun: vi.fn(() => run),
        dispose: vi.fn()
      };
      vi.mocked(vscode.tests.createTestController).mockReturnValueOnce(controller as any);
      return { controller, items, run };
    }

    function mockContext(): vscode.ExtensionContext {
      const store = new Map();
      return {
        subscriptions: [],
        workspaceState: {
          get: (key: string, fallback: unknown) => store.get(key) ?? fallback,
          update: async (key: string, value: unknown) => { store.set(key, value); }
        }
      } as any;
    }

    it("identifies npm-play as the source of the status bar launcher", () => {
      const context = mockContext();
      activate(context);
      try {
        const item = vi.mocked(vscode.window.createStatusBarItem).mock.results[0].value;
        expect(item).toMatchObject({
          name: "Package Script Launcher",
          text: "npm-play ▶",
          command: "npmPlay.launcher"
        });
        expect(item.show).toHaveBeenCalledOnce();
      } finally {
        context.subscriptions.forEach((subscription) => subscription.dispose());
      }
    });

    it("suppresses run surfaces in Restricted Mode and refuses direct run and debug commands", async () => {
      const context = mockContext();
      Object.assign(vscode.workspace, { isTrusted: false });
      (vscode as any).__setConfig("npmPlay.enableStatusBar", false);
      (vscode as any).__setConfig("npmPlay.gutterIcon", "all");
      activate(context);
      try {
        expect(vscode.workspace.findFiles).toHaveBeenCalledOnce(); // History checks for one manifest even in Restricted Mode.
        const command = (name: string) => vi.mocked(vscode.commands.registerCommand).mock.calls
          .find(([id]) => id === name)![1];
        const data = { fileUri: packageUri.toString(), cwd: "/repo", scriptName: "build" };
        await command("npmPlay.runScript")(data);
        await command("npmPlay.runScriptDebug")(data);
        await command("npmPlay.rerunFromHistory")(data);
        expect(vscode.tasks.executeTask).not.toHaveBeenCalled();
        expect(vscode.window.showWarningMessage).toHaveBeenCalledTimes(3);

        const provider = vi.mocked(vscode.languages.registerCodeLensProvider).mock.calls[0][1];
        const document = { uri: packageUri, getText: () => packageJson } as vscode.TextDocument;
        const token = new vscode.CancellationTokenSource().token;
        expect(provider.provideCodeLenses(document, token)).toEqual([]);
        const refresh = vi.fn();
        provider.onDidChangeCodeLenses!(refresh);
        Object.assign(vscode.workspace, { isTrusted: true });
        vi.mocked(vscode.workspace.onDidGrantWorkspaceTrust).mock.calls.forEach(([listener]) => listener());
        expect(refresh).toHaveBeenCalledOnce();
        expect(vscode.workspace.findFiles).toHaveBeenCalledWith("**/package.json", "**/node_modules/**", undefined, expect.anything());

        await command("npmPlay.runScript")({ ...data, scriptName: "--version" });
        vi.mocked(fs.readFileSync).mockReturnValueOnce(packageJson);
        await command("npmPlay.runScript")({ ...data, scriptName: "removed" });
        expect(vscode.tasks.executeTask).not.toHaveBeenCalled();
      } finally {
        context.subscriptions.forEach((subscription) => subscription.dispose());
      }
    });

    it.each([
      ["off", []],
      ["favorites", ["test"]],
      ["all", ["build", "test", "clean"]]
    ] as const)("filters the %s mode", (mode, expected) => {
      const scripts = getScriptLocations(packageJson);
      expect(filterGutterScripts(scripts, mode, (name) => name === "test").map(({ name }) => name))
        .toEqual(expected);
    });

    it("refreshes Testing items on settings, pin changes, saved manifests, and workspace changes", async () => {
      const context = mockContext();
      const { items } = mockTestingController();
      (vscode as any).__setConfig("npmPlay.enableStatusBar", false);
      activate(context);
      try {
        expect(vscode.workspace.findFiles).toHaveBeenCalledOnce(); // History presence check only; no gutter discovery.
        expect(vscode.tests.createTestController).not.toHaveBeenCalled();

        vi.mocked(vscode.workspace.findFiles).mockResolvedValue([packageUri]);
        vi.mocked(vscode.workspace.fs.readFile).mockResolvedValue(Buffer.from(packageJson));
        const [changeSettings] = vi.mocked(vscode.workspace.onDidChangeConfiguration).mock.lastCall!;
        const setMode = (mode: string) => {
          (vscode as any).__setConfig("npmPlay.gutterIcon", mode);
          changeSettings(settingsChanged("npmPlay.gutterIcon"));
        };
        const labels = () => [...items.values()].map(({ label }) => label);
        const pin = vi.mocked(vscode.commands.registerCommand).mock.calls
          .find(([name]) => name === "npmPlay.togglePin")![1];
        const toggleTest = async () => {
          vi.mocked(fs.readFileSync).mockReturnValueOnce(packageJson);
          vi.mocked(vscode.window.showQuickPick).mockImplementationOnce(async (choices: any) =>
            choices.find((item: any) => item.data.scriptName === "test")
          );
          await pin();
        };

        setMode("favorites");
        await toggleTest();
        await vi.waitFor(() => expect(labels()).toEqual(["test"]));
        expect(vscode.tests.createTestController).toHaveBeenCalledWith("npm-play", "npm-play Scripts");
        const [testItem] = items.values();
        expect(testItem.uri).toBe(packageUri);
        expect(testItem.range.start).toEqual(new vscode.Position(3, 4));
        await toggleTest();
        await vi.waitFor(() => expect(labels()).toEqual([]));

        setMode("all");
        await vi.waitFor(() => expect(labels()).toEqual(["build", "test", "clean"]));
        vi.mocked(vscode.workspace.fs.readFile).mockResolvedValue(Buffer.from('{"scripts":{"test":"vitest"}}'));
        const watcher = vi.mocked(vscode.workspace.createFileSystemWatcher).mock.results.at(-1)!.value;
        vi.mocked(watcher.onDidChange).mock.lastCall![0](packageUri);
        await vi.waitFor(() => expect(labels()).toEqual(["test"]));
        expect([...items.values()][0].range.start.line).toBe(0);

        vi.mocked(vscode.workspace.findFiles).mockResolvedValue([]);
        vi.mocked(vscode.workspace.onDidChangeWorkspaceFolders).mock.lastCall![0]({ added: [], removed: [] });
        await vi.waitFor(() => expect(labels()).toEqual([]));

        vi.mocked(vscode.workspace.findFiles).mockResolvedValue([packageUri]);
        vi.mocked(vscode.workspace.onDidChangeWorkspaceFolders).mock.lastCall![0]({ added: [], removed: [] });
        await vi.waitFor(() => expect(labels()).toEqual(["test"]));
        setMode("off");
        expect(labels()).toEqual([]);
      } finally {
        context.subscriptions.forEach((subscription) => subscription.dispose());
      }
    });

    it("toggles the same favorite after its script moves to a different line", async () => {
      const context = mockContext();
      const { items } = mockTestingController();
      (vscode as any).__setConfig("npmPlay.enableStatusBar", false);
      (vscode as any).__setConfig("npmPlay.gutterIcon", "favorites");
      vi.mocked(vscode.workspace.findFiles).mockResolvedValue([packageUri]);
      let text = packageJson;
      vi.mocked(vscode.workspace.fs.readFile).mockImplementation(async () => Buffer.from(text));
      const document = { uri: packageUri, getText: () => text } as vscode.TextDocument;
      Object.assign(vscode.window, { activeTextEditor: { document } });
      activate(context);
      try {
        const execute = vi.mocked(vscode.commands.executeCommand);
        const linesPublished = () => execute.mock.calls
          .filter(([, key]) => key === "npmPlay.favoriteScriptLines").at(-1)?.[2];
        const toggle = vi.mocked(vscode.commands.registerCommand).mock.calls
          .find(([name]) => name === "npmPlay.toggleFavorite")![1];
        expect(linesPublished()).toEqual([3, 4, 5]);
        expect(execute).toHaveBeenCalledWith("setContext", "npmPlay.favoriteManifest", [packageUri.toString()]);

        await toggle({ uri: packageUri, lineNumber: 2 }); // scripts object, not a script
        await toggle({ uri: vscode.Uri.file("/other/package.json"), lineNumber: 4 });
        expect(__test__.loadPinnedSet(context).size).toBe(0);

        await toggle({ uri: packageUri, lineNumber: 4 });
        expect(__test__.loadPinnedSet(context)).toEqual(new Set(["/repo::test"]));
        await vi.waitFor(() => expect([...items.values()].map(({ label }) => label)).toEqual(["test"]));
        expect(vscode.window.showQuickPick).not.toHaveBeenCalled();

        const [changeDocument] = vi.mocked(vscode.workspace.onDidChangeTextDocument).mock.lastCall!;
        text = text.replace('\n    "test"', '\n\n    "test"');
        changeDocument({ document, contentChanges: [{}] } as any);
        expect(linesPublished()).toEqual([3, 5, 6]);
        await toggle({ uri: packageUri, lineNumber: 4 });
        expect(__test__.loadPinnedSet(context)).toEqual(new Set(["/repo::test"]));
        await toggle({ uri: packageUri, lineNumber: 5 });
        expect(__test__.loadPinnedSet(context).size).toBe(0);
        await vi.waitFor(() => expect(items.size).toBe(0));

        text = '{"scripts":{"build":"tsc","test":"vitest"}}';
        changeDocument({ document, contentChanges: [{}] } as any);
        expect(linesPublished()).toEqual([]);
        await toggle({ uri: packageUri, lineNumber: 1 });
        expect(__test__.loadPinnedSet(context).size).toBe(0);

        const [changeEditor] = vi.mocked(vscode.window.onDidChangeActiveTextEditor).mock.lastCall!;
        changeEditor({ document: { uri: vscode.Uri.file("/repo/other.json"), getText: () => packageJson } } as any);
        expect(linesPublished()).toEqual([]);
        expect(execute).toHaveBeenLastCalledWith("setContext", "npmPlay.favoriteManifest", []);
      } finally {
        Object.assign(vscode.window, { activeTextEditor: undefined });
        context.subscriptions.forEach((subscription) => subscription.dispose());
      }
    });

    it("only lets the text menu toggle an unambiguous script in the clicked manifest", async () => {
      const context = mockContext();
      const document = { uri: packageUri, getText: () => packageJson };
      const placeCursor = (start: number, end = start, count = 1) => {
        const selection = { start: { line: start }, end: { line: end }, active: { line: end } };
        Object.assign(vscode.window, {
          activeTextEditor: { document, selection, selections: Array(count).fill(selection) }
        });
      };
      (vscode as any).__setConfig("npmPlay.enableStatusBar", false);
      placeCursor(1); // The "scripts" section key, not a script.
      activate(context);
      try {
        const toggle = vi.mocked(vscode.commands.registerCommand).mock.calls
          .find(([name]) => name === "npmPlay.toggleFavorite")![1];
        await toggle(packageUri);
        placeCursor(1, 2);
        await toggle(packageUri);
        placeCursor(2, 2, 2);
        await toggle(packageUri);
        placeCursor(2);
        await toggle(vscode.Uri.file("/other/package.json"));
        expect(__test__.loadPinnedSet(context).size).toBe(0);

        await toggle(packageUri);
        expect(__test__.loadPinnedSet(context)).toEqual(new Set(["/repo::build"]));
        await toggle(packageUri);
        expect(__test__.loadPinnedSet(context).size).toBe(0);
      } finally {
        Object.assign(vscode.window, { activeTextEditor: undefined });
        context.subscriptions.forEach((subscription) => subscription.dispose());
      }
    });

    it("prevents a pending discovery from repopulating items after turning icons off", async () => {
      (vscode as any).__setConfig("npmPlay.gutterIcon", "all");
      vi.mocked(vscode.workspace.findFiles).mockResolvedValueOnce([packageUri]);
      let finishRead!: (bytes: Uint8Array) => void;
      vi.mocked(vscode.workspace.fs.readFile).mockImplementationOnce(() =>
        new Promise((resolve) => { finishRead = resolve; })
      );
      const gutter = new ScriptGutter(() => () => false, vi.fn());
      try {
        await vi.waitFor(() => expect(finishRead).toBeDefined());
        (vscode as any).__setConfig("npmPlay.gutterIcon", "off");
        vi.mocked(vscode.workspace.onDidChangeConfiguration).mock.lastCall![0](settingsChanged("npmPlay.gutterIcon"));
        finishRead(Buffer.from(packageJson));
        await new Promise((resolve) => setImmediate(resolve));
        expect(vscode.tests.createTestController).not.toHaveBeenCalled();
      } finally {
        gutter.dispose();
      }
    });

    it("runs through the existing task pipeline and reports pass, failure and declined confirmation", async () => {
      const context = mockContext();
      const { controller, items, run } = mockTestingController();
      (vscode as any).__setConfig("npmPlay.enableStatusBar", false);
      (vscode as any).__setConfig("npmPlay.gutterIcon", "all");
      (vscode as any).__setConfig("npmPlay.packageManager", "npm");
      (vscode as any).__setConfig("npmPlay.terminalPerScript", false);
      vi.mocked(vscode.workspace.findFiles).mockResolvedValue([packageUri]);
      vi.mocked(vscode.workspace.fs.readFile).mockResolvedValueOnce(Buffer.from(packageJson));
      vi.mocked(fs.readFileSync).mockReturnValueOnce(packageJson).mockReturnValueOnce(packageJson).mockReturnValueOnce(packageJson);
      activate(context);
      try {
        const [startProcess] = vi.mocked(vscode.tasks.onDidStartTaskProcess).mock.lastCall!;
        const [endProcess] = vi.mocked(vscode.tasks.onDidEndTaskProcess).mock.lastCall!;
        const [endTask] = vi.mocked(vscode.tasks.onDidEndTask).mock.lastCall!;
        const runTask = (exitCode: number) => async (task: vscode.Task) => {
          const execution = { task, terminate: vi.fn() };
          expect(task.name).toBe("npm-play Scripts");
          expect(task.source).toBe("Package Script Runner");
          expect(task.presentationOptions.panel).toBe(vscode.TaskPanelKind.Shared);
          startProcess({ execution, processId: 1 });
          endProcess({ execution, exitCode });
          endTask({ execution });
          return execution;
        };
        vi.mocked(vscode.tasks.executeTask).mockImplementationOnce(runTask(0)).mockImplementationOnce(runTask(2));
        await vi.waitFor(() => expect(items.size).toBe(3));
        const runProfile = controller.createRunProfile.mock.lastCall![2];
        await runProfile({}, new vscode.CancellationTokenSource().token);

        const [build, test, clean] = items.values();
        expect(run.started.mock.calls).toEqual([[build], [test]]);
        expect(run.passed).toHaveBeenCalledWith(build, expect.any(Number));
        expect(run.failed).toHaveBeenCalledWith(test, expect.objectContaining({ message: expect.stringContaining("2") }), expect.any(Number));
        expect(run.skipped).toHaveBeenCalledWith(clean);
        expect(run.end).toHaveBeenCalledOnce();
        expect(vscode.tasks.executeTask).toHaveBeenCalledTimes(2);
        expect(vscode.window.showWarningMessage).toHaveBeenCalledOnce();
        expect(__test__.loadStatsMap(context)).toMatchObject({
          "/repo::build": { running: false, lastExitCode: 0, runCount: 1 },
          "/repo::test": { running: false, lastExitCode: 2, runCount: 1 }
        });

        vi.mocked(fs.readFileSync).mockReturnValueOnce(packageJson);
        (vscode as any).__setConfig("npmPlay.terminalName", "Shared Build Scripts");
        const terminate = vi.fn();
        vi.mocked(vscode.tasks.executeTask).mockImplementationOnce(async (task) => {
          expect(task.name).toBe("Shared Build Scripts");
          const execution = { task, terminate };
          terminate.mockImplementation(() => endTask({ execution }));
          startProcess({ execution, processId: 1 });
          return execution;
        });
        const cancellation = new vscode.CancellationTokenSource();
        const secondRun = runProfile({ include: [build, test], exclude: [test] }, cancellation.token);
        await vi.waitFor(() => expect(run.started).toHaveBeenCalledTimes(3));
        cancellation.cancel();
        await secondRun;
        expect(terminate).toHaveBeenCalledOnce();
        expect(run.skipped).toHaveBeenCalledWith(build);
        expect(run.end).toHaveBeenCalledTimes(2);
        expect(vscode.tasks.executeTask).toHaveBeenCalledTimes(3);
        expect(__test__.loadStatsMap(context)["/repo::build"]).toMatchObject({
          running: false, lastExitCode: -1, runCount: 2
        });
      } finally {
        context.subscriptions.forEach((subscription) => subscription.dispose());
      }
    });
  });

  describe("CodeLens provider", () => {
    it("updates live, hides Run and Debug together, and preserves status on the script key", () => {
      const provider = new __test__.PackageJsonScriptsCodeLensProvider();
      const refresh = vi.fn();
      provider.onDidChangeCodeLenses(refresh);
      provider.setContext({
        workspaceState: {
          get: () => ({ "/repo::build": { running: false, lastExitCode: 0, lastDurationMs: 3500, runCount: 1 } })
        }
      } as any);
      refresh.mockClear();

      const [configurationChanged] = vi.mocked(vscode.workspace.onDidChangeConfiguration).mock.lastCall!;
      const changeSetting = (key: string, value: string) => {
        (vscode as any).__setConfig(key, value);
        configurationChanged({ affectsConfiguration: (setting) => setting === key });
      };
      const packageJson = '{"scripts": {\n  "build": "tsc"\n}}';
      const document = { uri: vscode.Uri.file("/repo/package.json"), getText: () => packageJson } as any;
      const token = { isCancellationRequested: false } as any;
      const position = new vscode.Position(1, 3);
      (vscode as any).__setConfig("npmPlay.showDebugLens", true);
      vi.mocked(fs.readFileSync).mockReturnValueOnce(packageJson);
      expect(provider.provideCodeLenses(document, token).map((lens) => lens.command?.command))
        .toEqual(["npmPlay.runScript", "npmPlay.runScriptDebug"]);
      expect(provider.provideHover(document, position, token)).toBeUndefined();

      changeSetting("npmPlay.gutterIcon", "all");
      expect(refresh).not.toHaveBeenCalled();
      changeSetting("npmPlay.codeLens", "hide");
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(provider.provideCodeLenses(document, token)).toEqual([]);
      const hover = provider.provideHover(document, position, token);
      expect(hover?.contents).toEqual(expect.objectContaining({ value: expect.stringContaining("last: success") }));
      expect(hover?.contents).toEqual(expect.objectContaining({ value: expect.stringContaining("3.5s") }));
      expect(provider.provideHover(document, new vscode.Position(1, 15), token)).toBeUndefined();

      changeSetting("npmPlay.codeLens", "show");
      expect(refresh).toHaveBeenCalledTimes(2);
      vi.mocked(fs.readFileSync).mockReturnValueOnce(packageJson);
      expect(provider.provideCodeLenses(document, token)).toHaveLength(2);
      provider.dispose();
    });

    it("creates lenses for each script and includes badge based on status map", () => {
      // mock package.json content
      (fs.readFileSync as any).mockReturnValueOnce(
        JSON.stringify({ scripts: { build: "tsc -p .", test: "vitest" } })
      );

      const provider = new __test__.PackageJsonScriptsCodeLensProvider();

      const fakeContext = {
        workspaceState: {
          get: vi.fn((_k: string, def: any) => ({
            "/repo::build": { running: false, runCount: 1, lastExitCode: 0, lastRunAt: Date.now() - 1000 },
            "/repo::test": { running: true, runCount: 3, lastRunAt: Date.now() - 1000 },
          })),
          update: vi.fn(),
        },
      } as any;

      provider.setContext(fakeContext);

      const document = {
        uri: { fsPath: "/repo/package.json", toString: () => "file:///repo/package.json" },
        getText: () =>
          [
            "{",
            '  "scripts": {',
            '    "build": "tsc -p .",',
            '    "test": "vitest"',
            "  }",
            "}",
          ].join("\n"),
      } as any;

      const token = { isCancellationRequested: false } as any;

      (vscode as any).__setConfig("npmPlay.showDebugLens", false);

      const lenses = provider.provideCodeLenses(document, token);

      expect(lenses.length).toBe(2);

      const titles = lenses.map((l: any) => l.command?.title);
      // build should have ✔, test should have ●
      // duration suffix may or may not appear (no lastDurationMs in this fixture → no suffix)
      expect(titles.find((t: string) => t.includes("build"))).toContain("✔");
      expect(titles.find((t: string) => t.includes("test"))).toContain("●");

      // With lastDurationMs set, duration appears in the title
      const fakeCtxWithDuration = {
        workspaceState: {
          get: vi.fn((_k: string, def: any) => ({
            "/repo::build": { running: false, runCount: 1, lastExitCode: 0, lastRunAt: Date.now() - 1000, lastDurationMs: 3500 },
          })),
          update: vi.fn(),
        },
      } as any;
      provider.setContext(fakeCtxWithDuration);
      (fs.readFileSync as any).mockReturnValueOnce(
        JSON.stringify({ scripts: { build: "tsc -p ." } })
      );
      const lenses2 = provider.provideCodeLenses(document, token);
      expect(lenses2[0].command?.title).toContain("3.5s");
    });
  });
});
