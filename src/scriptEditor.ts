import * as vscode from "vscode";
import type { ScriptLocation } from "./scriptLocations";

export function scriptRange({ line, column, keyLength }: ScriptLocation): vscode.Range {
  return new vscode.Range(new vscode.Position(line, column), new vscode.Position(line, column + keyLength));
}
