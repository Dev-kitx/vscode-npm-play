const assert = require("node:assert/strict");
const path = require("node:path");
const vscode = require("vscode");
const { setTimeout: sleep } = require("node:timers/promises");

async function until(get, message, timeout = 10000) {
  const deadline = Date.now() + timeout;
  do {
    if (await get()) return;
    await sleep(100);
  } while (Date.now() < deadline);
  assert.fail(message);
}

exports.run = async () => {
  const loaded = vscode.extensions.getExtension("Dev-kitx.npm-scripts-play");
  assert.ok(loaded, "The VSIX extension must be installed");
  assert.ok(!path.relative(process.env.NPM_PLAY_EXTENSIONS, loaded.extensionPath).startsWith(".."),
    "Test the installed VSIX, not the development copy");
  await loaded.activate();
  const cwd = vscode.workspace.workspaceFolders[0].uri.fsPath;
  const uri = vscode.Uri.file(path.join(cwd, "package.json"));
  const editor = await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
  const scriptPosition = new vscode.Position(4, 8);
  const config = vscode.workspace.getConfiguration("npmPlay", uri);
  const lenses = async () => (await vscode.commands.executeCommand("vscode.executeCodeLensProvider", uri))
    .filter((lens) => lens.command?.command.startsWith("npmPlay."));
  const data = (scriptName) => ({ cwd, fileUri: uri.toString(), scriptName });
  const run = (scriptName) => vscode.commands.executeCommand("npmPlay.runScript", data(scriptName));
  const hoverMatches = async (position, expected) => {
    const hovers = await vscode.commands.executeCommand("vscode.executeHoverProvider", uri, position);
    return hovers.some((hover) => hover.contents.some((part) => (part.value ?? part).includes(expected)));
  };

  assert.equal(vscode.workspace.isTrusted, process.env.NPM_PLAY_TRUSTED === "true");
  console.log(`Installed VSIX activated in VS Code ${vscode.version}; trusted=${vscode.workspace.isTrusted}`);
  if (process.env.NPM_PLAY_CAPTURE === "1") {
    await config.update("codeLens", "hide", vscode.ConfigurationTarget.Workspace);
    await config.update("gutterIcon", "favorites", vscode.ConfigurationTarget.Workspace);
    await vscode.commands.executeCommand("npmPlay.toggleFavorite", { uri, lineNumber: 5 });
    // Let discovery publish the pinned item before opening the Testing container.
    await sleep(900);
    await vscode.commands.executeCommand("workbench.view.extension.test");
    await vscode.commands.executeCommand("workbench.action.closeAuxiliaryBar");
    console.log("Marketplace preview ready for a screenshot for the next 90 seconds");
    await sleep(90000);
    return;
  }
  if (!vscode.workspace.isTrusted) {
    await config.update("gutterIcon", "all", vscode.ConfigurationTarget.Workspace);
    let taskStarted = false;
    const started = vscode.tasks.onDidStartTask(() => { taskStarted = true; });
    try {
      await run("build preview");
      assert.equal((await lenses()).length, 0);
      assert.equal(taskStarted, false, "Package task started in Restricted Mode");
    } finally {
      started.dispose();
    }
    return;
  }

  assert.equal((await lenses()).length, 3);
  await config.update("showDebugLens", true, vscode.ConfigurationTarget.Workspace);
  await until(async () => (await lenses()).length === 6, "Debug lenses did not appear");
  for (const mode of ["show", "hide"]) {
    await config.update("codeLens", mode, vscode.ConfigurationTarget.Workspace);
    for (const gutter of ["off", "favorites", "all"]) {
      await config.update("gutterIcon", gutter, vscode.ConfigurationTarget.Workspace);
      await until(async () => (await lenses()).length === (mode === "show" ? 6 : 0),
        `Unexpected CodeLens count for ${mode}/${gutter}`);
    }
  }

  const taskExits = [];
  const taskStarts = [];
  const ended = vscode.tasks.onDidEndTaskProcess((event) => {
    taskExits.push([event.execution.task.definition.scriptName, event.exitCode]);
  });
  const started = vscode.tasks.onDidStartTaskProcess((event) => {
    taskStarts.push(event.execution.task.definition.scriptName);
  });
  try {
    // Toggle using both menu command argument shapes. The second toggle removes the
    // first favorite; the third enables it again for the actual Testing run.
    await config.update("gutterIcon", "favorites", vscode.ConfigurationTarget.Workspace);
    const select = (line) => { editor.selection = new vscode.Selection(line, 8, line, 8); };
    select(4);
    await vscode.commands.executeCommand("npmPlay.toggleFavorite", uri);
    await vscode.commands.executeCommand("npmPlay.toggleFavorite", { uri, lineNumber: 5 });
    await vscode.commands.executeCommand("npmPlay.toggleFavorite", { uri, lineNumber: 5 });
    await sleep(1000);
    await vscode.commands.executeCommand("testing.runAtCursor");
    await until(() => taskExits.some(([name, exit]) => name === "build preview" && exit === 0),
      "Favorites gutter run did not pass; task exits: " + JSON.stringify(taskExits));
    await until(() => hoverMatches(scriptPosition, "last: success"), "Passing run did not update history/hover");

    await config.update("gutterIcon", "all", vscode.ConfigurationTarget.Workspace);
    await sleep(1000);
    select(5);
    await vscode.commands.executeCommand("testing.runAtCursor");
    await until(() => taskExits.some(([name]) => name === "test:fail"),
      "All-scripts gutter run did not complete");
    const failureCode = taskExits.find(([name]) => name === "test:fail")[1];
    // PowerShell can normalize a failed native command to 1; POSIX shells pass 7 through.
    assert.ok(typeof failureCode === "number" && failureCode > 0, "Failing task did not return a nonzero exit code");
    await until(() => hoverMatches(new vscode.Position(5, 8), `last: fail (${failureCode})`), "Failing run did not update history/hover");

    select(6);
    const watchRun = vscode.commands.executeCommand("testing.runAtCursor");
    await until(() => taskStarts.includes("watch"), "The long-running script did not start");
    await vscode.commands.executeCommand("testing.cancelRun");
    await until(() => hoverMatches(new vscode.Position(6, 8), "last: cancelled"),
      "Cancelling Testing did not stop the task and update history");
    await watchRun;
  } finally {
    ended.dispose();
    started.dispose();
  }
};
