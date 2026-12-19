<!--

Read the contribution rules first: docs/readme/contributing.md

We know this template is extra work. CPI Helper is maintained voluntarily and unpaid,
and without the template we cannot keep up with the number of pull requests:
a complete PR can be reviewed in minutes, an incomplete one takes hours. Thank you for filling it in.
PRs that leave this template empty or skip a section are closed without review.
An automatic check runs on every PR and lists what is missing.

Found a security problem? Do not open a PR or issue, see SECURITY.md.
-->

## Type of change

<!-- Check exactly one. -->

- [ ] Bugfix
- [ ] Core feature or improvement (needs an issue discussed first)
- [x] New plugin (needs an issue discussed first)
- [ ] Change to an existing plugin
- [ ] Docs, tests or tooling only

## What and why

iFlow Diff Viewer 0.5.11 compares a running cloud deployment with the last saved design. Two builds can have the same version label and different code. Open Deployment Diff in the editor or pick a flow in the global toolbar. Review source, configuration and unresolved changes, then inspect the raw files. Unsaved editor changes are outside this comparison.

**Automated checks on Cloud Foundry in Edge.** This build selected the current undeployed lab flow and reported no visible cloud deployment. In 0.5.10, two deployed examples matched independent downloads of two JARs and four design ZIPs. The first had 12 file differences and no source changes. The second had 13 file differences and one changed flow model. Refreshing an undeployed sample preserved the warning to verify deployment and access.

**Simulated tenants.** Chrome, Edge, Chromium and Firefox passed 530 checks per build across the four browsers, both standalone and combined. Neo and other runtime locations lack a verified archive contract. Maintainer discussion and author review are pending.

<!-- What does this PR change, and which problem does it solve?
     Link the issue: "Fixes #123" or "Issue: #123". Required for core features and new plugins. -->

## How to reproduce

n/a

<!-- Bugfix only: steps to reproduce the bug before the fix, and what happens now instead.
     Other types: write "n/a". -->

## Screenshots / GIF

Generate the synthetic screenshots from the [Edge test](../../tests/iflow-diff-viewer/check.mjs) after installing dependencies and Microsoft Edge. Run these commands in PowerShell.

~~~powershell
npm run build:iflow-diff-viewer
$env:DIFF_BROWSER = "msedge"
node tests/iflow-diff-viewer/check.mjs --packaged
~~~

Review the toolbar, deployment, parameters and dark theme images in `test-results/iflow-diff-viewer/` before attaching them. The review ZIP includes the same views in `evidence/msedge-*.png`. These images use synthetic data.

<!-- Required for every visible change (toolbar, popup, plugin panel, dialogs). Before and after, light and dark theme if the look differs.
     Write "No UI change" only if nothing visible changes. -->

## Data flow

- Deployment Diff reads the catalog, runtime status, deployed JAR, saved ZIP and parameter models from the current tenant. Recheck reads them again. Files and comparisons stay in memory.
- Version history uses the existing CSRF-protected PUT with an empty body and WebDAV REPORT. It reads revision records and never restores a revision. Historical content can be unavailable.
- Local ZIPs stay in the browser. The XML namespace identifiers for OMG and W3C are compared as strings. The plugin sends no requests to those hosts.

<!-- Exactly one of the two. Every request that does not go to the SAP Cloud Integration tenant counts:
     fetch, XHR, WebSocket, images, iframes, scripts, fonts, links that send data in the URL. -->

- [x] This PR sends **no data** anywhere except the CPI tenant the user has open.
- [ ] This PR sends data to the following hosts (list each host, what is sent and when):

## Checklist

General
- [x] Target branch is `dev`, one topic per PR.
- [ ] I tested the change myself on a real CPI tenant. Tenant type (Neo / Cloud Foundry): Cloud Foundry Browser(s): Edge (automated lab only, personal confirmation pending) (Firefox too if browser APIs are touched).
- [ ] I read and understand every line, including code written by AI tools.
- [ ] All code is my own or GPL-3.0 compatible, copied code names its source.
- [x] Changelog line added to `README.md` and `whatsNew/whatsNewLog.js` (`[Feature]`, `[Fix]`, `[Plugin]`, ...). Not needed for docs, tests or tooling only.

Security
- [x] No `eval`, `new Function`, `setTimeout`/`setInterval` with strings, and no code loaded from a remote source.
- [x] No minified, bundled or obfuscated code. Everything is readable source.
- [x] Data from the tenant or user input never goes into `innerHTML` unescaped (use `textContent` or escape it).
- [x] No new `permissions`, `host_permissions` or `web_accessible_resources` in `manifest.json`, no new scripts injected into the page itself.
- [x] No new library without an issue discussed first.
- [x] No passwords, tokens or keys in `chrome.storage.sync` or plugin settings (they sync through the Google account). Nothing stored beyond what the feature needs, no secrets in the console.
- [x] Changes on the tenant (save, deploy, undeploy, delete, unlock, revert) only after an explicit click, destructive ones ask with `cpihConfirm` first.

Core changes only (anything outside `plugins/`)
- [ ] Works on Neo and Cloud Foundry tenants, or the PR says why only one is affected.
- [x] Existing plugins still work (the plugin API in `scripts/plugins.js` is unchanged, or the change is described above).

Plugins only
- [x] The plugin file only declares and registers: either one `(() => { ... })();` wrapper with declarations and `pluginList.push(plugin)`, or just `var plugin = { ... };` and `pluginList.push(plugin);`. No listeners, intervals, observers or injected scripts outside hooks.
- [x] Nothing runs while the plugin is not activated.
- [x] External calls (if any) only happen after a user action and are named in the plugin `description`.
- [x] If the plugin needs an account, a license or a paid service, the `description` says so.
- [x] CSS is scoped to the plugin (classes prefixed with the plugin id), no global styles.
- [x] Plugin metadata (`id` = file name, `author`, `email`, `website`, `description`) is filled in.
