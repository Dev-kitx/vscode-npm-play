# Release checklist

The current Marketplace listing is [Dev-kitx.npm-scripts-play](https://marketplace.visualstudio.com/items?itemName=Dev-kitx.npm-scripts-play).
Changes for that listing should go through a PR into the upstream repository,
whose maintainers own the [release](.github/workflows/release.yml) and
[publishing](.github/workflows/publish.yml) workflows. Don't run the publishing
workflow or upload a package from a fork without the publisher's authorization.

## Validate the installable artifact

```sh
npm ci
npm test
npm run package:vsix
npm run test:vsix
```

`package:vsix` runs the production typecheck and bundle and writes
`dist/npm-play.vsix`. Inspect the file list for `dist/extension.js`, the icon,
README, changelog, original license, and `ThirdPartyNotices.txt`. The output is a
local artifact, not a release.

`test:vsix` installs the VSIX in isolated Restricted Mode and trusted profiles
on the manifest's minimum VS Code version. The
[verification workflow](.github/workflows/verify-vsix.yml) runs it on Windows
and Linux without accessing publishing credentials. On headless Linux, use
`xvfb-run -a npm run test:vsix`. Optionally set `VSCODE_EXECUTABLE` to an
installed Code executable to repeat the checks on another version.

In a clean VS Code profile, use **Extensions → Install from VSIX…** and run the
[README's manual checks](README.md#manually-verify-codelens-and-gutter-options).
Confirm the status bar launcher, both favorite menus, the six combinations,
Testing result icons/duration, and cancellation. Also open the sample in
Restricted Mode and verify Run/Debug and gutter actions are unavailable. For
package-manager or debugger changes, repeat on each shell/manager you claim to
support.

## Prepare the upstream release

1. Use a conventional `feat:` PR/squash title for the feature release. Review
   the generated release PR for the version bump and changelog; keep the version
   consistent between the manifest and lockfile.
2. Verify Marketplace description, screenshots, icon, attribution, and support
   link from the exact release commit. Keep a copy of the validated VSIX.
3. Have a Dev-kitx maintainer merge the release PR and verify the resulting
   listing/version. If publishing authentication needs updating, use Microsoft's
   [Trusted Publishing setup for GitHub Actions](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#publish-with-github-actions-and-trusted-publishing).
