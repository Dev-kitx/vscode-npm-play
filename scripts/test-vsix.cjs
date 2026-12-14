const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { downloadAndUnzipVSCode } = require("@vscode/test-electron");
const { engines } = require("../package.json");

const root = path.resolve(__dirname, "..");
const cachePath = process.env.NPM_PLAY_VSCODE_CACHE || path.join(root, ".vscode-test");
const minimumVersion = engines.vscode.replace(/^\^/, "");

function run(executable, args, env = process.env) {
  const result = spawnSync(executable, args, { env, stdio: "inherit", timeout: 180_000 });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `VS Code exited with ${result.status ?? result.signal}`);
}

async function main() {
  const vsix = path.resolve(process.argv[2] ?? path.join(root, "dist/npm-play.vsix"));
  fs.accessSync(vsix);
  fs.mkdirSync(cachePath, { recursive: true });

  const executable = process.env.VSCODE_EXECUTABLE ||
    await downloadAndUnzipVSCode({ version: minimumVersion, cachePath });
  const resources = process.platform === "darwin" ? "../Resources" : "resources";
  const bin = path.dirname(executable);
  const cli = [
    path.join(bin, resources, "app", "out", "cli.js"),
    // Recent Windows builds place resources in a commit-named subdirectory.
    ...(process.platform === "win32" ? fs.readdirSync(bin)
      .filter((name) => /^[\da-f]{10}$/i.test(name))
      .map((name) => path.join(bin, name, resources, "app", "out", "cli.js")) : [])
  ].find((candidate) => fs.existsSync(candidate));
  assert.ok(cli, "Cannot find the VS Code CLI next to the executable");

  const work = fs.mkdtempSync(path.join(cachePath, "installed-smoke-"));
  console.log(`VSIX smoke-test files and logs: ${work}`);
  const demo = process.env.NPM_PLAY_CAPTURE === "1";
  const workspace = path.join(work, demo ? "package-scripts-demo" : "workspace");
  fs.mkdirSync(workspace);
  fs.copyFileSync(path.join(root, "tests/vsix/fixture.json"), path.join(workspace, "package.json"));
  const extensions = path.join(work, "extensions");
  const cdpPort = demo && process.env.NPM_PLAY_CAPTURE_PORT;
  const args = [`--extensions-dir=${extensions}`, "--skip-welcome", "--skip-release-notes", "--disable-updates",
    ...(process.platform === "linux" ? ["--no-sandbox"] : [])];
  run(executable, [cli, ...args, `--user-data-dir=${path.join(work, "install")}`, "--install-extension", vsix],
    { ...process.env, ELECTRON_RUN_AS_NODE: "1" });

  for (const trusted of demo ? [true] : [false, true]) {
    const userData = path.join(work, trusted ? "trusted" : "restricted");
    const userSettings = path.join(userData, "User");
    fs.mkdirSync(userSettings, { recursive: true });
    fs.writeFileSync(path.join(userSettings, "settings.json"), JSON.stringify({
      "workbench.startupEditor": "none",
      "security.workspace.trust.startupPrompt": "never",
      "security.workspace.trust.banner": "never",
      "window.restoreWindows": "none",
      "testing.openTesting": "neverOpen",
      ...(demo ? {
        "window.title": "npm-play Marketplace preview",
        "editor.fontSize": 17,
        "editor.minimap.enabled": false,
        "debug.javascript.codelens.npmScripts": "never",
        "workbench.colorTheme": "Default Dark Modern"
      } : {})
    }));
    run(executable, [
      workspace, ...args,
      `--user-data-dir=${userData}`,
      `--extensionDevelopmentPath=${path.join(root, "tests/vsix")}`,
      `--extensionTestsPath=${path.join(root, "tests/vsix/index.cjs")}`,
      ...(cdpPort ? ["--remote-debugging-address=127.0.0.1", `--remote-debugging-port=${Number(cdpPort)}`] : []),
      ...(trusted ? ["--disable-workspace-trust"] : [])
    ], { ...process.env, NPM_PLAY_EXTENSIONS: extensions, NPM_PLAY_TRUSTED: String(trusted) });
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
