# iFlow Layout Studio 0.4.20

[Feature discussion #382](https://github.com/dbeck121/CPI-Helper-Chrome-Extension/issues/382)

iFlow Layout Studio 0.4.20 puts Auto layout next to Save. It uses the last chosen style or defaults to horizontal. Preview geometry before applying it, then use Undo layout before making other edits. SAP Save stays under the developer's control.

## Live CPI check in Edge

On an undeployed Cloud Foundry lab flow, the combined extension placed Auto layout beside Save. The preview covered 11 shapes and 8 routes. The horizontal change was applied in the editor, a second application was disabled and Undo verified the original geometry. The edit was discarded without saving. Earlier 0.4.19 standalone and combined runs saved a three-input example. Independent exports after Undo and a second Save matched the original flow XML byte for byte. SAP may retain draft history.

These observations came from automated interaction with an authenticated test tenant. This version was exercised in the combined unpacked extension. The screenshots below use synthetic data. Neo, restricted-role accounts and a separate live installation of this version were not tested.

## Local verification

The upstream npm test suite passed on this branch. The standalone and combined extensions were tested with simulated tenants in Chrome, Edge, Chromium and Firefox. All four styles applied and undid a simulated diagram with 1,732 shapes and 1,910 connections in each browser. Smaller cases covered stale edits, unsupported models, the compact header and keyboard controls.

Run the following from a clean checkout with the upstream base commit 2778ea9 in the Git history, Node.js and Playwright Chromium available. The default plugin command runs the local suite. Browser-specific tests are documented in the plugin manual.

~~~sh
npm ci
npm test
npm run build:iflow-layout-studio
npm run test:iflow-layout-studio
~~~

## Limits

The web-accessible bridge uses an internal SAP editor API. Its registration needs maintainer discussion. A different model or a later edit can invalidate the plan or undo snapshot. The developer controls SAP Save and Deploy.

## Runtime archives

SHA-256 values cover unsigned local builds. Review material under docs/review is excluded from the extension.

| File | SHA-256 |
| --- | --- |
| iFlow-Layout-Studio-0.4.20-chromium.zip | 82a2665f3b136793f486a43fc2c8fc3ea17742b2d345fa86d25b8a5908711974 |
| iFlow-Layout-Studio-0.4.20-firefox.zip | 82a2665f3b136793f486a43fc2c8fc3ea17742b2d345fa86d25b8a5908711974 |

## Simulated browser screenshots

### Before enabling Layout Studio

![Before enabling Layout Studio](chrome-before.png)

### After enabling Layout Studio

![After enabling Layout Studio](chrome-header.png)

### Multilingual labels

![Multilingual labels](msedge-labels.png)

### Preview

![Preview](chrome-light.png)

### Dark

![Dark](chrome-dark.png)

### Complex flow

![Complex flow](chrome-complex.png)

### Compact

![Compact](firefox-compact.png)
