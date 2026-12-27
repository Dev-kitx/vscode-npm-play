# Changelog

All notable changes to this project will be documented in this file.




## [v0.2.2] - 2026-12-27

_No notable changes._

## [v0.2.1] - 2026-12-23

### 🐛 Bug Fixes

- auto-fix engines.vscode on Dependabot pull_request events too (#73) ([799cc30](https://github.com/Dev-kitx/vscode-npm-play/commit/799cc306f4fba0402a4d77aeae86b9e863a796e8)) by @aakashbasa
- use 'dependabot' prefix without slash in head_ref check (#75) ([c5f5e17](https://github.com/Dev-kitx/vscode-npm-play/commit/c5f5e17526e03ebb0bb57dfc62483aee8085c703)) by @aakashbasa

## [v0.2.0] - 2026-12-14

### ✨ Features

- add gutter run buttons and right click add-to-favorites (#68) ([1af77e7](https://github.com/Dev-kitx/vscode-npm-play/commit/1af77e706dc8047899432083695690c460f683e3)) by @bmpenuelas

## [Unreleased]

- Added `npmPlay.codeLens` to show or hide Run, status badge, and Debug CodeLens live. Run status and duration remain available on script hover.
- Added `npmPlay.gutterIcon` for native, clickable run controls on pinned or all scripts, with matching entries and results in VS Code's Testing view.
- Fixed script status and duration tracking when multiple scripts share a terminal.
- Replace developer branding in command and Settings labels while keeping npm-play source labels, attribution, and existing IDs.
- Toggle favorites from the package.json context menu. The line-number menu offers the action only on script lines.
- Pass script names as literal task arguments and block script execution in untrusted workspaces.
- Add the Marketplace icon, dependency notice, and installed-VSIX verification on Windows and Linux.
- Restore the Script History view in workspaces with a package.json and declare its view icon.















## [v0.1.14] - 2026-12-06

### 🔧 Maintenance

- consolidate dependabot dependency updates (#65) ([ef71349](https://github.com/Dev-kitx/vscode-npm-play/commit/ef71349aeb3a42818ae6589e49667133e67861f1)) by @aakashbasa

## [v0.1.13] - 2026-09-07

_No notable changes._

## [v0.1.12] - 2026-08-29

_No notable changes._

## [v0.1.11] - 2026-08-15

### 🔧 Maintenance

- grouped dependabot PRs #52, #53 (#54) ([f9243aa](https://github.com/Dev-kitx/vscode-npm-play/commit/f9243aae6c7d8616a2dd54584d24a523f2c32cc0)) by @aakashbasa

## [v0.1.10] - 2026-07-19

### 🔧 Maintenance

- grouped dependabot PRs #44, #46, #47 + bump engines.vscode to ^1.125.0 (#48) ([894bd58](https://github.com/Dev-kitx/vscode-npm-play/commit/894bd585969581d4dd195b459db279a2663d3658)) by @aakashbasa

## [v0.1.9] - 2026-06-01

### 📌 Other Changes

- Update VS Code engine version to ^1.118.0 (#41) ([185e812](https://github.com/Dev-kitx/vscode-npm-play/commit/185e8128d939bc607f3c1378454bd5a3c792abe9)) by @aakashbasa

## [v0.1.8] - 2026-06-01

_No notable changes._

## [v0.1.7] - 2026-04-19

### 🐛 Bug Fixes

- module resolution dependency issue (#36) ([0d0f4d0](https://github.com/Dev-kitx/vscode-npm-play/commit/0d0f4d0faaec85a67415055ef983fce1fd71684e)) by @aakashbasa

### 📌 Other Changes

- AKA-12: grouped dependabot pr's (#33) ([501b977](https://github.com/Dev-kitx/vscode-npm-play/commit/501b977b419c8c248843c6c35efa0d9ad178bf47)) by @aakashbasa

## [v0.1.6] - 2026-04-08

### 🔧 Maintenance

- update vscode engine to 1.110.0 (#26) ([cc12325](https://github.com/Dev-kitx/vscode-npm-play/commit/cc12325e089ad4e965539ea8a2665ea06916358f)) by @aakashbasa

## [v0.1.5] - 2026-04-08

_No notable changes._

## [v0.1.4] - 2026-04-07

### 🐛 Bug Fixes

- Remove icon property from package.json (#22) ([9aaf2fe](https://github.com/Dev-kitx/vscode-npm-play/commit/9aaf2fe8230b09edbd5dcd4c1213c996d64b381c)) by @aakashbasa

## [v0.1.3] - 2026-04-07

### 🐛 Bug Fixes

- missing repo name ([117d80f](https://github.com/Dev-kitx/vscode-npm-play/commit/117d80fe88d36dcfbb013ba68f33c0559d96a365)) by @aakashbasa

### 📌 Other Changes

- Merge pull request #20 from Dev-kitx/fix/build ([2eee1f1](https://github.com/Dev-kitx/vscode-npm-play/commit/2eee1f17f6aa22731ed5f91e868ded6e53d65c5e)) by @aakashbasa

## [v0.1.2] - 2026-04-07

### 📦 Build

- use reusable workflows ([22bd2fd](https://github.com/Dev-kitx/vscode-npm-play/commit/22bd2fd9620794c09c6ba25af8201fee02f29f60)) by @aakashbasa

### 📌 Other Changes

- ignore package file ([1ec5a47](https://github.com/Dev-kitx/vscode-npm-play/commit/1ec5a47f37e13f9ac2240bcc585c91c692778dfb)) by @aakashbasa
- Merge pull request #18 from Dev-kitx/reusable-workflow-for-git-release ([37f4bad](https://github.com/Dev-kitx/vscode-npm-play/commit/37f4bada15b634405d96dd9373b387476a63dc0b)) by @aakashbasa

## [v0.1.1] - 2026-04-04

### 🐛 Bug Fixes

- reusable workflow name ([7a8d455](https://github.com/Dev-kitx/vscode-npm-play/commit/7a8d4558c4837317a4bda11fff55730f52627194)) by @aakashbasa

### 📌 Other Changes

- Merge pull request #16 from Dev-kitx/fix-workflow-name ([3eea2c9](https://github.com/Dev-kitx/vscode-npm-play/commit/3eea2c96e9cb677c5c4f716cd09039aa5a5330b5)) by @aakashbasa

## [v0.1.0] - 2026-04-04

### ✨ Features

- improve extension features ([8af15a9](https://github.com/Dev-kitx/vscode-npm-play/commit/8af15a98cfa0246c9f6a13c53c01f8a444de7174)) by @aakashbasa

### 📌 Other Changes

- Merge pull request #14 from Dev-kitx/improve-ext ([1d84bae](https://github.com/Dev-kitx/vscode-npm-play/commit/1d84bae439b22e09d15c8d2416e466fe974fe4a9)) by @aakashbasa
