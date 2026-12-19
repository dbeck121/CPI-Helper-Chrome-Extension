# iFlow Diff Viewer 0.5.11

[Feature discussion #380](https://github.com/dbeck121/CPI-Helper-Chrome-Extension/issues/380)

iFlow Diff Viewer 0.5.11 compares a running cloud deployment with the last saved design. Two builds can have the same version label and different code. Open Deployment Diff in the editor or pick a flow in the global toolbar. Review source, configuration and unresolved changes, then inspect the raw files. Unsaved editor changes are outside this comparison.

## Live CPI check in Edge

The combined extension on Cloud Foundry selected the current package and an undeployed lab flow. The unavailable-deployment warning matched the SAP header and remained visible after clearing the search. In 0.5.10, two deployed examples were cross-checked against two JARs and four design ZIPs. The first had 12 file differences and no source changes. The second had 13 file differences and one changed flow model. The deployed examples were not repeated on 0.5.11.

These observations came from automated interaction with an authenticated test tenant. This version was exercised in the combined unpacked extension. The screenshots below use synthetic data. Neo, restricted-role accounts and a separate live installation of this version were not tested.

## Local verification

The upstream npm test suite passed on this branch. The standalone and combined extensions were tested with simulated tenants in Chrome, Edge, Chromium and Firefox. 530 checks per distribution across the four browsers (133 each on Chrome, Edge and Chromium, 131 on Firefox). Cases included archive identity, configuration, paired resources and HTTP 429.

Run the following from a clean checkout with the upstream base commit 2778ea9 in the Git history, Node.js and Playwright Chromium available. The default plugin command runs the local suite. Browser-specific tests are documented in the plugin manual.

~~~sh
npm ci
npm test
npm run build:iflow-diff-viewer
npm run test:iflow-diff-viewer
~~~

## Limits

Only the saved design is compared with the visible cloud deployment. The archive and model interfaces may vary across SAP builds and runtime locations. Revision metadata does not establish historical content. No revision is restored to obtain a diff.

## Runtime archives

SHA-256 values cover unsigned local builds. Review material under docs/review is excluded from the extension.

| File | SHA-256 |
| --- | --- |
| CPI-Helper-iFlow-Diff-Viewer-0.5.11.zip | 5b6deefd0d0652531ef54edd1f94a62fd9bb3e13164ca560174f1340492b5e2e |

## Simulated browser screenshots

### Before

![Before](chrome-before.png)

### Activation

![Activation](chrome-activation.png)

### Toolbar

![Toolbar](chrome-toolbar.png)

### Deployment

![Deployment](chrome-deployment.png)

### Configuration

![Configuration](chrome-configuration.png)

### Parameters

![Parameters](chrome-parameters.png)

### Groovy

![Groovy](chrome-groovy.png)

### Sources

![Sources](chrome-sources.png)

### Directory error

![Directory error](chrome-directory-error.png)

### Failure

![Failure](chrome-failure.png)

### Paired

![Paired](chrome-paired.png)

### Dark

![Dark](chrome-dark.png)
