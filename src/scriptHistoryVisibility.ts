import * as vscode from "vscode";

const PACKAGE_JSON = "**/package.json";
const DEPENDENCIES = "**/node_modules/**";

export function watchScriptHistoryVisibility(): vscode.Disposable {
  const watcher = vscode.workspace.createFileSystemWatcher(PACKAGE_JSON, false, true, false);
  let revision = 0;

  const refresh = async () => {
    const scan = ++revision;
    try {
      const files = await vscode.workspace.findFiles(PACKAGE_JSON, DEPENDENCIES, 1);
      if (scan === revision) {
        await vscode.commands.executeCommand("setContext", "npmPlay.hasPackageJson", files.length > 0);
      }
    } catch (error) {
      if (scan === revision) console.error("npm-play: Cannot update Script History visibility", error);
    }
  };
  const onManifestChanged = (uri: vscode.Uri) => {
    if (!uri.path.split("/").includes("node_modules")) void refresh();
  };

  const create = watcher.onDidCreate(onManifestChanged);
  const remove = watcher.onDidDelete(onManifestChanged);
  const workspaceChange = vscode.workspace.onDidChangeWorkspaceFolders(() => void refresh());
  void refresh();
  return {
    dispose() {
      revision++;
      create.dispose();
      remove.dispose();
      workspaceChange.dispose();
      watcher.dispose();
    }
  };
}
