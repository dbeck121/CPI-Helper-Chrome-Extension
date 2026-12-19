# iFlow Dependency Viewer 0.4.13

[Feature discussion #381](https://github.com/dbeck121/CPI-Helper-Chrome-Extension/issues/381)

iFlow Dependency Viewer 0.4.13. Find consumers of a flow before changing its contract. Review exact ProcessDirect matches, possible JMS delivery and Script Collection references separately. Unresolved targets and incomplete coverage stay visible.

## Live CPI check in Edge

The combined extension on Cloud Foundry read 252 of 266 designs in 19.0 seconds and reported 14 failed reads and 251 relationships. Retrying those failures took 2.4 seconds. Coverage reached 266 of 266, with zero outstanding read errors and 269 relationships in 21.5 seconds overall. Timings are rounded. Coverage measures successful reads. It does not certify every edge against message traffic.

These observations came from automated interaction with an authenticated test tenant. This version was exercised in the combined unpacked extension. The screenshots below use synthetic data. Neo, restricted-role accounts and a separate live installation of this version were not tested.

## Local verification

The upstream npm test suite passed on this branch. The standalone and combined extensions were tested with simulated tenants in Chrome, Edge, Chromium and Firefox. 346 checks per distribution across the four browsers (87 each on Chrome, Edge and Chromium, 85 on Firefox). Cases included cycles, ambiguous targets, cancellation, partial reads and recovery.

Run the following from a clean checkout with the upstream base commit 2778ea9 in the Git history, Node.js and Playwright Chromium available. The default plugin command runs the local suite. Browser-specific tests are documented in the plugin manual.

~~~sh
npm ci
npm test
npm run build:iflow-dependency-viewer
npm run test:iflow-dependency-viewer
~~~

## Limits

This is static analysis of visible designs. Matching a JMS queue indicates a possible relationship. Dynamic expressions, duplicate identities and unread designs can prevent resolution. An incomplete scan cannot establish absence of dependencies.

## Runtime archives

SHA-256 values cover unsigned local builds. Review material under docs/review is excluded from the extension.

| File | SHA-256 |
| --- | --- |
| CPI-Helper-iFlow-Dependency-Viewer-0.4.13.zip | c8585dd8757f2d3d1352a0cadd452f4c07a68cea8449017817ed25392686e625 |

## Simulated browser screenshots

### Before

![Before](chrome-before.png)

### Activation

![Activation](chrome-activation.png)

### Toolbar

![Toolbar](chrome-toolbar.png)

### Impact

![Impact](chrome-impact.png)

### Map

![Map](chrome-map.png)

### Collections

![Collections](chrome-collections.png)

### Ambiguous

![Ambiguous](chrome-ambiguous.png)

### Partial

![Partial](chrome-partial.png)

### Read errors

![Read errors](chrome-read-errors.png)

### Cycle path

![Cycle path](chrome-cycle-path.png)

### Dark

![Dark](chrome-dark.png)
