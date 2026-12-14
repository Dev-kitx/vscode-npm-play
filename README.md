# 🚀 npm-play — Run npm scripts like a pro

[![Latest Release](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FDev-kitx%2Fvscode-npm-play%2Fmain%2F.github%2Fbadges%2Frelease.json)](https://github.com/Dev-kitx/vscode-npm-play/releases/latest)
[![Visual Studio Marketplace Version](https://img.shields.io/visual-studio-marketplace/v/Dev-kitx.npm-scripts-play?label=VS%20Marketplace&logo=visualstudiocode)](https://marketplace.visualstudio.com/items?itemName=Dev-kitx.npm-scripts-play)
[![Visual Studio Marketplace Installs](https://img.shields.io/visual-studio-marketplace/i/Dev-kitx.npm-scripts-play)](https://marketplace.visualstudio.com/items?itemName=Dev-kitx.npm-scripts-play)
[![codecov](https://codecov.io/gh/Dev-Kitx/vscode-npm-play/branch/main/graph/badge.svg)](https://codecov.io/gh/Dev-Kitx/vscode-npm-play)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**npm-play** runs `package.json` scripts from CodeLens or native gutter buttons.
Pin favorites, open them from the launcher, and see the last run's status and duration
without leaving the editor.

Think of it as **npm scripts, but actually pleasant**.

Originally developed by [@aakashbasa](https://github.com/aakashbasa) and published by
[Dev-kitx](https://github.com/Dev-kitx).

---

## ✨ Features

### ▶ Run scripts inline (CodeLens)

By default, every script in `package.json` gets a **▶ Run** button above it — no terminal
typing, no argument prompts. Set `npmPlay.codeLens` to `"hide"` to remove the Run, status
badge, and optional Debug CodeLens. Hover over the script key to see status and duration
even with CodeLens hidden.

![VS Code showing Run CodeLens above package.json scripts and the last run's status and duration](assets/inline-codelens.png)

### ▶ Run scripts from the gutter

Set `npmPlay.gutterIcon` to `"favorites"` for pinned scripts, or `"all"` for every script.
These are native VS Code Testing controls: `testing.gutterEnabled` must be `true` for the
icons to appear, and the same scripts appear in the **Testing** sidebar. Clicking an icon
runs the script through npm-play, with the same terminal, confirmation prompts, and history.
**Run All Tests** can also run the listed scripts, so enable only the scripts you want in
that list. Settings and pin changes take effect without reloading. Save `package.json` to
update the gutter locations.

![VS Code showing a gutter play button and a Testing entry for the pinned build preview script](assets/gutter-favorites.png)

---

### 🟢 Script status badges

Each script shows a live status badge inline, updated after every run:

| Badge | Meaning            |
|-------|--------------------|
| ●     | Currently running  |
| ✔     | Last run succeeded |
| ✖     | Last run failed    |
| ⊘     | Last run cancelled |

Duration is shown alongside the badge when available, e.g. `✔ 3.5s`.

Hover over any script to see a tooltip with:

- Last run time
- Run count
- Exit status
- Duration

---

### 📋 Script history sidebar

A **Script History** panel in the Explorer sidebar shows your 50 most recently run scripts,
sorted by last run time. Each entry displays:

- Status icon (✔ pass / ✖ error / ⊘ cancelled / ● running)
- Script name and duration
- Package folder and relative time

Click any entry to **re-run** the script instantly.

---

### ⭐ Favorite scripts (pin / unpin)

Pin your most-used scripts so they always appear at the top of the launcher.

Open the Command Palette and run **Package Scripts: Pin / Unpin Script**, or right-click
a script's **line number** in the active `package.json` and choose **npm-play: toggle favorite**.
The line-number menu offers this action only on lines with a single script key. VS Code
doesn't expose the clicked line when building the text context menu, so the text menu
shows the action throughout `package.json` but only toggles a favorite on a script line.
The text menu does nothing with multiple cursors or a selection spanning several lines.

- `⭐` marks currently pinned scripts
- `☆` marks unpinned scripts
- Pinned scripts appear in a dedicated **Pinned** section at the top of the launcher
- Pins are saved per workspace by package folder and script name, so reordering or moving a
  script within the file does not unpin it.

---

### 🧭 Script launcher

Search and run scripts across your entire workspace from a single quick-pick.

Open the Command Palette and run: **Package Scripts: Open Launcher**

- Scripts are **grouped by package** with separators showing the package name
- Pinned scripts float to the top in their own section
- Works great in monorepos
- Fast fuzzy search across script names and commands

---

### 🔔 Long-run notifications

Optionally get a notification when a slow script finishes (useful for builds running in the
background). Set `npmPlay.notifyAfterMs` to the threshold in milliseconds.

Example — notify after 10 seconds:

```json
"npmPlay.notifyAfterMs": 10000
```

The notification shows the script name, result badge, and how long it took.
Set to `0` (default) to disable.

---

### 🐞 Debug scripts

Enable an optional **🐞 Debug** CodeLens next to each script:

- Runs scripts with `NODE_OPTIONS=--inspect-brk`
- Best-effort debugging — works when the script runs Node directly

Enable via `npmPlay.showDebugLens: true`.

---

### 🛑 Danger-zone protection

Scripts that look destructive (e.g. `clean`, `rm`, `reset`, `prune`, `drop`) trigger a
confirmation dialog before running. Configurable via `npmPlay.dangerConfirm`.

Running scripts requires a trusted workspace. In Restricted Mode, run controls are
hidden and execution is blocked. To keep the script name a literal shell argument,
option-like names and names with shell metacharacters are not supported. Use ordinary
names such as `build:preview`, `test/unit`, or `build preview`.

---

### 📍 Status bar launcher

A quick-access launcher button in the status bar (configurable text and visibility).

---

### 🧠 Smart package manager detection

When set to `auto`, npm-play detects your package manager from lock files:

- `pnpm-lock.yaml` → `pnpm`
- `yarn.lock` → `yarn`
- `package-lock.json` → `npm`

If multiple lock files are detected in the same folder, npm-play warns you and tells you
which one it picked.

---

## ⚙️ Configuration

All settings are optional. Defaults work out of the box.

Open **Settings → Extensions → Package Scripts**, or edit `.vscode/settings.json` directly.

```json
{
  "npmPlay.packageManager": "auto",
  "npmPlay.codeLens": "show",
  "npmPlay.gutterIcon": "off",
  "npmPlay.showDebugLens": false,
  "npmPlay.enableStatusBar": true,
  "npmPlay.statusBarText": "npm-play ▶",
  "npmPlay.dangerConfirm": true,
  "npmPlay.terminalPerScript": true,
  "npmPlay.terminalName": "npm-play Scripts",
  "npmPlay.notifyAfterMs": 0
}
```

### Setting details

| Setting | Default | Description |
|---------|---------|-------------|
| `npmPlay.packageManager` | `"auto"` | `auto`, `npm`, `yarn`, or `pnpm` |
| `npmPlay.codeLens` | `"show"` | `show` or `hide` npm-play's Run, status, and Debug CodeLens. Status remains available on hover. |
| `npmPlay.gutterIcon` | `"off"` | `off`, `favorites` (pinned scripts), or `all`. Enabled scripts appear in Testing; icons require `testing.gutterEnabled`. |
| `npmPlay.showDebugLens` | `false` | Show 🐞 Debug CodeLens when `npmPlay.codeLens` is `"show"`. |
| `npmPlay.enableStatusBar` | `true` | Show the status bar launcher |
| `npmPlay.statusBarText` | `"npm-play ▶"` | Customize the status bar label |
| `npmPlay.dangerConfirm` | `true` | Ask before running destructive scripts |
| `npmPlay.terminalPerScript` | `true` | Use a dedicated terminal per script |
| `npmPlay.terminalName` | `"npm-play Scripts"` | Task label when scripts share a terminal |
| `npmPlay.notifyAfterMs` | `0` | Notify when a script takes longer than N ms (0 = off) |

---

## 🚫 What npm-play intentionally does NOT do

- ❌ No argument prompts
- ❌ No task configuration required
- ❌ No background daemons
- ❌ No telemetry
- ❌ No magic config files

Fast. Predictable. Explicit.

---

## 🧩 Perfect for

- Monorepos with multiple packages
- Frontend + backend projects
- Open source maintainers
- Anyone tired of retyping `npm run build`

---

## 🛠 Development

```bash
npm install
npm run bundle       # production build
npm run bundle:watch # rebuild on save
npm test             # unit tests (Vitest)
npm run typecheck    # TypeScript check without emit
npm run package:vsix # build a local Marketplace-format package
npm run test:vsix    # install and exercise it in isolated VS Code profiles
```

> [!NOTE]
> Bundled with esbuild, tested with Vitest. Reload the Extension Host after rebuilding
> (`Developer: Restart Extension Host` in the Command Palette).

### Manually verify CodeLens and gutter options

1. Run `npm install` and `npm run bundle`, then press **F5** (**Run Extension**).
   In the Extension Development Host, open a trusted sample folder with this `package.json`:

   ```json
   {
     "name": "npm-play-demo",
     "scripts": {
       "hello": "node -p \"'hello'\"",
       "fail": "node -e \"process.exit(1)\"",
       "clean:demo": "echo Nothing is deleted"
     }
   }
   ```

2. Open the file, set `testing.gutterEnabled` and `npmPlay.showDebugLens` to `true`, and
   use **Package Scripts: Pin / Unpin Script** to pin only `hello`.
3. Change the following pairs in Settings without restarting. The Testing sidebar should
   list exactly the scripts with gutter icons.

   | `npmPlay.codeLens` | `npmPlay.gutterIcon` | npm-play CodeLens | Gutter icons |
   | --- | --- | --- | --- |
   | `show` | `off` | Run and Debug above each script | None |
   | `show` | `favorites` | Run and Debug above each script | `hello` only |
   | `show` | `all` | Run and Debug above each script | All three scripts |
   | `hide` | `off` | None | None |
   | `hide` | `favorites` | None | `hello` only |
   | `hide` | `all` | None | All three scripts |

4. With `hide` and `all`, click `hello` and `fail` in the gutter. Verify terminal output,
   pass/fail results in Testing, Script History entries, and status/duration when hovering
   over each script key. Click `clean:demo` and decline the confirmation; Testing should
   show it as skipped. In `favorites`, unpin and re-pin `hello` and verify its icon and
   Testing entry disappear and return. Save changes that move or remove a script key and
   check that its icon moves or disappears.
5. Right-click a script's text and its line number to try **npm-play: toggle favorite**.
   The line-number menu should hide it on non-script lines; the text menu should do
   nothing there. Test a long-running script and cancel it from Testing. Confirm its
   history and status show cancellation. Finally, check the status bar opens the launcher.

See [Support](SUPPORT.md) for reporting issues and the [release checklist](RELEASE.md)
for testing and publishing a candidate.
