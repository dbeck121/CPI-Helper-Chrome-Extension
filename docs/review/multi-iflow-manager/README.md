# Multi iFlow Manager 0.3.39

[Feature discussion #379](https://github.com/dbeck121/CPI-Helper-Chrome-Extension/issues/379)

Multi iFlow Manager 0.3.39. Review a selection across packages before deploying, removing runtime instances or changing Trace. Stop prevents new submissions. Check any unconfirmed result in SAP before retrying.

## Live CPI check in Edge

In the combined extension on Cloud Foundry, the panel loaded 30 packages and 266 flows. Searching narrowed the list to one. Selecting it and clearing the filter restored all 266 rows with one selection and Selected only still off. No job was submitted in this run. In a separate 0.3.38 standalone run, one isolated flow reached STARTED in 20.52 seconds. After Trace, an independent read confirmed INFO was restored. Undeploy removed the runtime deployment and an export matched the original flow XML.

These observations came from automated interaction with an authenticated test tenant. This version was exercised in the combined unpacked extension. The screenshots below use synthetic data. Neo, restricted-role accounts and a separate live installation of this version were not tested.

## Local verification

The upstream npm test suite passed on this branch. The standalone and combined extensions were tested with simulated tenants in Chrome, Edge, Chromium and Firefox. 64 panel checks on each Chromium-family browser, plus the Firefox-specific suite. Separate cases covered batch order, stopping the queue, partial failures, log restoration and tab cleanup.

Run the following from a clean checkout with the upstream base commit 2778ea9 in the Git history, Node.js and Playwright Chromium available. The default plugin command runs the local suite. Browser-specific tests are documented in the plugin manual.

~~~sh
npm ci
npm test
npm run build:extension
npm run test:multi-iflow-manager
~~~

## Limits

Package-page automation depends on the SAP UI and current user permissions. Stop cannot recall an already submitted job. Unconfirmed results need a runtime check before any retry. The startup connection listener, background registration and browser-specific build workflow need maintainer discussion.

## Runtime archives

SHA-256 values cover unsigned local builds. Review material under docs/review is excluded from the extension.

| File | SHA-256 |
| --- | --- |
| CPI_Helper_Extension_v4.0.0_chromium.zip | 6b0cd09a5205a3ad5c761200cbdca7f351966716845f54c05b7b3c90a6f9cba1 |
| CPI_Helper_Extension_v4.0.0_firefox.zip | 9605f437498d22794e98d622e55dfaffe0cf4b3028acdc1f9a3cf0002c03cffe |

## Simulated browser screenshots

### Before

![Before](chrome-before.png)

### Activation

![Activation](chrome-activation.png)

### Toolbar

![Toolbar](chrome-toolbar.png)

### Light

![Light](chrome-light.png)

### Scope

![Scope](chrome-scope.png)

### Deploy review

![Deploy review](chrome-deploy-review.png)

### Queue

![Queue](chrome-queue.png)

### Partial

![Partial](chrome-partial.png)

### Trace

![Trace](chrome-trace.png)

### Scope dark

![Scope dark](chrome-scope-dark.png)

### Dark

![Dark](chrome-dark.png)
