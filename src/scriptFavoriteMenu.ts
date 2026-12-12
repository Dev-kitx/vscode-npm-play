import * as vscode from "vscode";
import * as path from "path";
import { getScriptLocations } from "./scriptLocations";

type LineNumberContext = { uri: vscode.Uri; lineNumber: number };
type FavoriteMenuContext = vscode.Uri | LineNumberContext;

function isPackageJson(document: vscode.TextDocument | undefined): document is vscode.TextDocument {
  return document !== undefined && path.posix.basename(document.uri.path) === "package.json";
}

function scriptsByLine(document: vscode.TextDocument): Map<number, string | undefined> {
  const lines = new Map<number, string | undefined>();
  for (const { line, name } of getScriptLocations(document.getText())) {
    const lineNumber = line + 1;
    // The line-number menu has no column; never guess between two scripts on one line.
    lines.set(lineNumber, lines.has(lineNumber) ? undefined : name);
  }
  return lines;
}

export function registerScriptFavoriteMenu(
  toggle: (uri: vscode.Uri, name: string) => Promise<void>
): vscode.Disposable[] {
  const updateContext = (document?: vscode.TextDocument) => {
    const lines: number[] = [];
    if (isPackageJson(document)) {
      for (const [line, name] of scriptsByLine(document)) {
        if (name !== undefined) lines.push(line);
      }
    }

    void vscode.commands.executeCommand("setContext", "npmPlay.favoriteScriptLines", lines);
    // Associate the line list with the active manifest, not another package.json in a split.
    void vscode.commands.executeCommand("setContext", "npmPlay.favoriteManifest",
      isPackageJson(document) && lines.length > 0 ? [document.uri.toString()] : []);
  };

  const registrations = [
    vscode.window.onDidChangeActiveTextEditor((editor) => updateContext(editor?.document)),
    vscode.workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
      if (contentChanges.length > 0 && document === vscode.window.activeTextEditor?.document) {
        updateContext(document);
      }
    }),
    vscode.commands.registerCommand("npmPlay.toggleFavorite", async (clicked?: FavoriteMenuContext) => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || !isPackageJson(editor.document) || !clicked) return;
      const { document } = editor;
      let lineNumber: number;
      if ("lineNumber" in clicked) {
        if (clicked.uri?.toString() !== document.uri.toString()) return;
        lineNumber = clicked.lineNumber;
      } else {
        // The text context menu only provides the URI. VS Code leaves a selection
        // in place on right-click inside it, so don't guess for ambiguous selections.
        if (clicked.toString() !== document.uri.toString() || editor.selections.length !== 1) return;
        const { start, end, active } = editor.selection;
        if (start.line !== end.line) return;
        lineNumber = active.line + 1;
      }

      // Re-read the current document so a stale menu can never pin a non-script line.
      const name = scriptsByLine(document).get(lineNumber);
      if (name !== undefined) await toggle(document.uri, name);
    })
  ];
  updateContext(vscode.window.activeTextEditor?.document);
  return registrations;
}
