# CPI-Helper Chrome-Extension

| [Plugin Dev](/docs/readme/PluginREADME.md) | [Contribution](/docs/readme/contributing.md) | [Code of conduct](/docs/readme/code_of_conduct.md) | [License](/docs/LICENSE) |
| ------------------------------------------ | -------------------------------------------- | -------------------------------------------------- | ------------------------ |

> [!WARNING]
> **Other extensions in the stores use the name "CPI Helper" and have nothing to do with us.** A browser extension on a CPI page can read what your session can read, including secrets and credentials, and could send them to a foreign server. Only install extensions you trust, and check who published them. Use the store links below. If you do not want to trust us blindly: CPI Helper is open source, you can read every line of the [source code](https://github.com/dbeck121/CPI-Helper-Chrome-Extension) and build it yourself.

This browser extension makes SAP Integration Suite (Cloud Integration) faster to work with: a floating toolbar on every CPI page, a search over the whole tenant, the last processed messages next to your iFlow, inline trace right in the diagram and a payload viewer that is fun to use.

Please check the CPI-Helper [Landing page](https://dbeck121.github.io/CPI-Helper-Chrome-Extension/?page=home). More information on our [LinkedIn Page](https://www.linkedin.com/company/kangoolutions).

Install it for [Chrome](https://chrome.google.com/webstore/detail/sap-cpi-helper/epoggeaemnkacpinjfgccbjakglngkpb), [Edge](https://microsoftedge.microsoft.com/addons/detail/sap-cpi-helper/chnohkopccdfgpglplooonoaigfgfkda) or [Firefox](https://addons.mozilla.org/de/firefox/addon/cpi-helper/).

![The CPI Helper toolbar next to the message sidebar](https://raw.githubusercontent.com/dbeck121/CPI-Helper-Chrome-Extension/main/images/whatsnew/4.0-toolbar.png)

## Privacy and Data Protection

CPI Helper does not collect or send any data. It only talks to the Cloud Integration tenant you have open in your browser, with your own session. Settings, recent artifacts and snippets stay in your browser storage. A few plugins of the community call external services (e.g. an AI API or an external IDE), only when you switch them on and use them.

The stores (Chrome Web Store, Edge Add-ons, Firefox Add-ons) count installations anonymously, that is out of our hands.

It is open source so feel free to check the source code.

## Features

### Toolbar on every CPI page

- Floating toolbar with Trace, Messages, Info, Logs and Runtime. Drag it anywhere, it remembers the place. Wide with labels or compact with icons only and keyboard shortcuts.
- **Search** (Ctrl/⌘ + K) over every iFlow, API, mapping and package of the tenant and the monitor pages. On an iFlow it also runs actions like trace, deploy, info, logs and your plugins.
- **Jump to** the monitor pages and, on an iFlow, to its messages, deployment status and package. A red number shows the failed messages of the past hour.
- **Recent** artifacts with favorites on top.
- Header in the color of your tenant, follows the light and dark CPI theme.

### Integration Flow Designer

- Message sidebar with the last processed messages of the iFlow, error message on click, jump to logs, info and trace of a run
- Trace button to set the log level to trace (retriggered until you switch it off)
- Inline trace: the steps of a message are colored in the diagram, click a step to see properties, headers, body, log and info before this step
- Changes tab (experimental) shows side by side what a step did to body, headers and properties
- Payload viewer with pretty print that keeps CDATA, comments and big JSON numbers, search, fold, wrap, font size, fullscreen and download
- Info popup with deployment state, variables and undeploy
- Log viewer with filters
- Works with several runtimes like the Edge Integration Cell, also on API and MCP Server pages
- Snippets (extremely experimental, off by default): save copied steps and paste them into another iFlow

### Plugins

- Plugins of the community in their own toolbar section, e.g. Version History, iFlow Searcher, Timeline, Unlock, Credential Helper, GroovyDebugX and many more
- Switch them on and off under Manage plugins. Want to build one? See the [plugin readme](/docs/readme/PluginREADME.md).

### Browser popup

- Useful links of the current tenant and your last visited artifacts
- Tenant name, color and icon, settings and plugin settings of the current tab

## Changelog

### 4.0.0

- [Plugin] iFlow Dependency Viewer 0.4.13 by Zefeng Yuan maps ProcessDirect calls, JMS queues and Script Collections across packages. Trace callers and destinations across multiple levels, inspect cycles and review unresolved targets and incomplete scans. Resume interrupted design reads without repeating completed work. The map fits nearby columns to the available width. Back returns to your filtered review after a retry. Clear the result search to reveal remaining errors. Inspect read errors groups failures by cause. Retry one temporary error directly from its row without changing the selected iFlow. A sign-in redirect or rate limit stops further reads and removes retry advice. Close SAP News before opening the viewer to keep keyboard focus in the panel.
- [Info] Warning about look-alikes: other extensions in the stores use the name "CPI Helper" and are not from us. Only install extensions you trust, the source code of the original is open. The warning is at the top of this readme and shown once in the What's new dialog.
- [Plugin] New Version History plugin: view the version history of an iFlow and revert to an earlier version directly in the editor. Special thanks to [Gregor Schütz](https://github.com/DevGregor)
- [Plugin] New MPL Table Sorter plugin: sort the Monitor Message Processing table by one or more columns. Special thanks to [Prem Sai Daggolu](https://github.com/premsaidaggolu)
- [Plugin] New Create named Groovy script plugin: create a Groovy resource with a name of your choice in the current iFlow. Special thanks to [Björn Konzmann](https://github.com/BKonzi)
- [Plugin] New Enhanced Package View plugin: deployment status per runtime, open in a new tab, copy the name and jump to the messages, right in the artifact list of a package. Special thanks to [Alexander Aigner](https://github.com/aaigi)
- [Feature] New floating toolbar instead of the buttons in the page header: Trace, Messages, Info, Logs and Runtime in a toolbar you can drag anywhere. Wide with labels or compact with icons only, it remembers position and variant. In the compact variant hovering shows the name and the keyboard shortcut.
- [Feature] The toolbar is on every CPI page now, also outside of iFlows, with Search, Jump to, Recent and Plugins.
- [Feature] Search (Ctrl/⌘ + K) finds every iFlow, API, mapping and package of the tenant and the monitor pages. On an iFlow it also runs actions: trace, deploy, trace and deploy, message sidebar, info, logs and plugins.
- [Feature] Search learns what you use: pages, artifacts and actions you pick often rank higher and show up right away when the search opens, e.g. Security Material. Older picks count less over time.
- [Feature] Jump to opens the monitor pages and, on an iFlow, its messages, deployment status and package. A red number shows the failed messages of the past hour, it can be switched off in the browser popup.
- [Feature] Plugins have their own section in the toolbar. Plugins with a single action run it directly, plugins with more content open it in a panel next to the toolbar. The plugin settings are under Manage plugins.
- [Feature] CPI Helper toolbar on the new API and MCP Server pages. They use the integration cell runtime by default.
- [Feature] Rewritten browser action popup: faster, without jQuery and Semantic UI, and it can open the plugin settings of the current tab. Artifact names in the popup are now escaped. Special thanks to [Alexander Aigner](https://github.com/aaigi)
- [Feature] The browser tab title shows a readable name of the current app. Thanks to [Alexander Aigner](https://github.com/aaigi)
- [Feature] For plugin developers: toolbarButton for direct toolbar actions, an optional icon for toolbar entries and a select dropdown for plugin settings. Thanks to [Alexander Aigner](https://github.com/aaigi)
- [Feature] New payload viewer for trace bodies, headers and attachments: pretty print that keeps CDATA, comments and big JSON numbers, search, fold, font size, wrap, fullscreen and a resizable editor that remembers its height. Updated the Ace editor to 1.44.
- [Feature] Inline trace (experimental): new Changes tab shows side by side what a step did to body, headers and properties.
- [Feature] Inline trace: new Response tab on calls to a receiver (message flows) shows what came back: status, URL, response body and headers, request headers and everything else the adapter logged. On errors the body the adapter logged, otherwise the content the next step got.
- [Feature] Inline trace: all steps of a message load, the first ones right away and the rest in the background (up to 5,000 instead of a fixed limit of 300). Steps with many runs, e.g. after a splitter, load a run only when it is opened.
- [Feature] Snippets (experimental, off by default): save copied steps and paste them into other iFlows. Uses internals of the SAP editor and a lot will not work, so it is hidden in the danger zone of the settings. Use at your own risk.
- [Improvement] The toolbar may reach below the bottom edge of the screen when it is tall, e.g. with many plugins. Only its header has to stay visible.
- [Improvement] Activating a plugin asks for confirmation first: plugins are community code, not reviewed by the CPI Helper team and used at your own risk.
- [Plugin] XML to XSD: generates the XSD for a message mapping from a sample XML and can add it to the open iFlow as a schema resource. Thanks to [Jorge Sá](https://github.com/19jmrs)
- [Plugin] CPI Explorer: searches the configuration of all iFlows of a tenant, e.g. where a host, endpoint or parameter is used, with package and iFlow filters. Thanks to [Lokesh Bhukya](https://github.com/lokeshbhukya)
- [Feature] For plugin developers: toolbar entries on pages without an artifact (e.g. Monitoring) with toolbarButton.globalToolbar or messageSidebarContent.globalToolbar, limited to pages by the plugin's condition. Thanks to [Vladimir Balko](https://github.com/vbalko-claimate)
- [Info] New contribution rules, PR template and an automatic PR check: screenshots, a data flow statement and a security checklist for every pull request, and plugins must not run or declare anything while they are switched off. See [Contribution](/docs/readme/contributing.md).
- [Improvement] Unlock plugin: locked packages can be unlocked right from the package view. Thanks to [Gregor Schütz](https://github.com/DevGregor)
- [Improvement] jQuery and Fomantic UI are gone: own lightweight UI kit and stylesheet, about 3 MB less loaded into every CPI page. Dialogs and toasts take the look of the new toolbar and follow the light and dark CPI theme.
- [Improvement] More robust plugins: one failing plugin no longer affects the others, and plugin settings are read far less often.
- [For plugin developers] Plugins can no longer use `$` or the Fomantic modules (`.modal`, `.tab`, `$.toast`, ...). See the UI helpers in the [plugin readme](/docs/readme/PluginREADME.md).
- [Fix] Inline trace: steps that ran more than once (e.g. in a loop or after a splitter) open their trace again, and steps stay clickable after the message sidebar was closed or refreshed. Before, one failed click could block every further click.
- [Fix] Inline trace: clicks on steps no longer stop working until a page refresh. Steps stayed unclickable after the inline trace was switched off and on again or switched to another message, and after a tab of a step (e.g. its trace) failed to load. A tab that fails now shows a notice instead.
- [Fix] CPI Helper starts on the first load after the login redirect, also when the tenant opens on its start page.
- [Fix] APIs and iFlows on the integration cell show their deploy state again, and the runtime picker marks where they are deployed.
- [Fix] The CPI Helper button in the new shell header opens on the first click and no longer disappears. Thanks to [Alexander Aigner](https://github.com/aaigi)
- [Fix] The CPI Helper popup no longer opens empty the first time. Thanks to [Alexander Aigner](https://github.com/aaigi)
- [Fix] CPI Helper stops cleanly after the extension was reloaded or updated instead of flooding the console. Thanks to [Alexander Aigner](https://github.com/aaigi)

### 3.26.0

- [Feature] New Plugins tab in the global CPI Helper popup. Special thanks to [Alexander Aigner](https://github.com/aaigi)
- [Improvement] Better plugin feature stability. Thanks to [Alexander Aigner](https://github.com/aaigi)
- [Fix] Visited packages were only displayed as "Design" after a recent SAP update. Thanks to [Philippe Addor](https://github.com/fippu82)
- [Fix] Inline trace now works with iFlows that use custom BPMN element ids. Thanks to [mjhidalgo](https://github.com/mjhidalgo)

### 3.25.0

- [Plugin] GroovyDebugX now also with Contiva Groovy IDE and has many improvements. Special thanks to [Sunil Pharswan](https://linkedin.com/in/sunilph).
- [Plugin] New xsltDebugX Plugin to debug XSLT. Special thanks to [Sunil Pharswan](https://linkedin.com/in/sunilph).
- [Fix] Better backend performance. Thanks to SAP and [Ankit Dusad](https://github.com/ankdusad)

### 3.24.3

- [Feature] Experimental - Now working with different runtimes like Edge Integration Cell. Thanks to [Nic Frigius](https://www.contiva.com), [Philippe Addor](https://www.linkedin.com/in/philippeaddor/) and [Riteek Khaul](https://github.com/riteek1997)
- [Plugin] New "Environment Traffic Light" Plugin shows an indicator about your landscape. Special thanks to [Aman Anand](https://github.com/heyamananand).
- [Plugin] GroovyDebugX IDE Plugin works now with Groovy Script v2 Elements. Special thanks to [Sunil Pharswan](https://linkedin.com/in/sunilph).

### 3.23.0

- [Plugin] GroovyDebugX IDE Plugin to send payload, headers and properties to external IDE. Special thanks to [Sunil Pharswan](https://linkedin.com/in/sunilph).
- [Fix] Better error handling when fetching api messages. Thanks to [Philippe Addor](https://github.com/fippu82)

### 3.22.0

- [Fix] Persist message downloads now have meaningful filenames
- [Fix] Some small ui bugs

### 3.21.0

- [Plugin] Connectivity Credentials Manager - Save, load, and manage connection profiles for SAP CPI connectivity tests. Special thanks to [Vladimir Balko](https://github.com/vbalko-claimate).
- [Fix] Message sidebar now correctly shows only messages from the current iFlow when switching between tabs or iFlows

### 3.20.0

- [Plugin] iFlow Searcher - Highlight Content Modifier and Scripts with key words. Special thanks to [Filip](https://github.com/krrrsmanovic).
- [Improvement] Less load on backend
- [Improvement] Optimized reload button in message sidebar)

### 3.19.1

- [Fix] Fix problems with edge cell
- [Improvement] Optimized reload button in message sidebar
- [Feature] Toggle to shut off auto reload
- [Fix] Fix problems with edge cell

### 3.19.0

- [Improvement] Less load on backend
- [Improvement] Reload button in message sidebar

### 3.18.2

- [Improvement] Improved performance of the extension.
- [Fix] Some ui fixes
- [Fix] Solved problem with Firefox.

### 3.18.0

- [Improvement] Might survive login in some cases (experimental).
- [Improvement] Improved performance of the extension.
- [Fix] Solved problem with activating trace (on non-Edge Cell and Edge Cell tenants).
- [Fix] Solved problem with error on not deployed Integration Flows.
- [Fix] Solved problem with Firefox.

### 3.17.2

- [Fix] Solved problem with activating trace (on non-Edge Cell and Edge Cell tenants) because of SAP bug.
- [Fix] Could not beautify logs in some cases.

### 3.17.0

- [Improvement] UI Bugfixes (Dark-mode Darker color for trace, Trace-inline tool editor detect mode you selected by default).
- [Improvement] XML declaration preserved by code beautify function.
- [Plugin] WHINT Interface Documentation Plugin - Update v1.2
- [Plugin] Performance stats plugin has better color for dark mode.
- [Plugin] Settings Pane Resizer plugin opens settings pane on page load even if Pause mode is active.
- [Feature] Color mode detected a theme and applied by default (in case of dark mode).
- [Feature] More compatibale with DARK CPI extension dark mode.
- [Feature] Position of popup is now state aware.
- [Feature] Body download option now with proper extension.
- [Feature] Text wrap option and theme of editor has clear information.
- [Feature] General UI Bugfix & backend global element to organize. [Read more here with snapshot note](https://github.com/dbeck121/CPI-Helper-Chrome-Extension/pull/194). Special thanks to [Omkar](https://github.com/incpi).
- [Fix] Solved problem with activating trace in situations with multiple runtimes.
- [Fix] Solved problem with Firefox
- [Fix] Solved problem with activating trace (on non-Edge Cell and Edge Cell tenants).

### 3.16.0

- [Improvement] Plugin Engine now supports multiple artifacts, providing plugin developers with more versatility and an improved user interface for specific artifacts.
- [Plugin] Introducing the new Groovy Helper plugin, designed to improve the user experience with a quick look feature and enhanced productivity tools.
- [Feature] The Dark-CPI Old-UI feature has been updated to function seamlessly as a light theme, ensuring a consistent user interface.
- [Bugfix] Resolved an issue with the page in Inlinetrace where a modal on-screen problem required a hard reload to fix. This has now been addressed and corrected.
- [Bugfix] Fix problems with Firefox

### 3.15.0

- [Improvement] UI Bugfixes (Dark-mode Darker color for trace, Trace-inline tool editor detect mode you selected by default).
- [Improvement] xml declaration added while prettify code is not gonna removed.
- [Plugin] Performance stats plugin has better color for dark mode.
- [Feature] Color mode detected a theme and applied by default (in case of dark mode)
- [Feature] More compatibale with DARK CPI extension dark mode
- [Feature] position of popup with state aware.
- [Feature] Download Option for body only with proper extension.
- [Feature] Text wrap Option and theme of editor has clear information.
- [Feature] General UI BigFix & backend global element to organize. [read more here with snapshot notes](https://github.com/dbeck121/CPI-Helper-Chrome-Extension/pull/194). Special thanks to [Omkar](https://github.com/incpi).

### 3.14.0

- [Improvement] Update to Manifest V3. This is a major and necessary under the hood update and may cause some issues. Please report any issues.
- [Plugin] New plugin "Get Message ID logs" to get details for messageid in message Sidebar
- [Plugin] Apache Camel Update Message Remover Plugin (Beta). Get rid of annoying Apache Camel update message. This plugin is in beta and may not
- [Improvement] CPI Helper survives login procedure and does not need reload after login (beta)

### 3.13.0

- [Plugin] "Credential Helper" Plugin to add a search help for existing Security Material aliases and Key Store entries. Special thanks to Gregor Schütz from [AGILITA AG](https://www.agilita.ch/)
- [Plugin] "Unlock" Plugin to unlock integration flows directly from design screen. Special thanks to Gregor Schütz from [AGILITA AG](https://www.agilita.ch/).
- [Plugin] "Timeline" Plugin now with sorting options. Again special thanks to Gregor Schütz from [AGILITA AG](https://www.agilita.ch/).
- [Improvement] Filter to remove extra Empty Steps from Trace & Tool is now more compact.Special thanks to [Omkar](https://github.com/incpi).
- [Feature] The CPi helper extension now includes compatibility with the Dark CPI extension. For **Dark Theme Users** Special thanks to [Omkar](https://github.com/incpi).
- [Feature] New global Button for all Logging & Security Materials search with All category supported. Special thanks to [Omkar](https://github.com/incpi).
- [Feature] Debug Logging button UI as well as by parameters.
- [Feature] Can select default log level at extension page. Special thanks to [Omkar](https://github.com/incpi).
- [BugFix] Many UI and Bug fixes (adaptations to new SAP Horizon theme)

### 3.12.1

- [Improvement] Better payload viewer & Update payload directly in trace Body panel. Special thanks to [Omkar](https://github.com/incpi).
- [Improvement] Once trace expired, no popup will be shown instead warning will be given.
- [Improvement] UI Icon are changed + UI Bugfixes
- [Feature] Resize Body from Content modifier.
- [Feature] Regex/ find /replace featured added with Ctrl + F (find) in formatted payload(Trace body tab).
- [Feature] Release of the [webpage](https://dbeck121.github.io/CPI-Helper-Chrome-Extension).
- [Bugfix] Some general fixes. Shows Content Enricher in Trace now

### 3.11.0

- [Feature] Plugin: New Timeline Plugin: Get overview about message flow. Thanks to Gregor Schütz from [AGILITA AG](https://www.agilita.ch/)
- [Improvement] Create a project webpage on Github with improved structure and design. Special thanks to [Omkar](https://github.com/incpi)
- [Bugfix] Some ui fixes
- [Improvement] Improved stability

### 3.10.0

- [Feature]Plugin: Trace Step Modifier (Beta) - Performance stats in trace. Thanks to [Omkar](https://github.com/incpi)
- [Bugfix] Some ui fixes
- [Improvement] Improved stability

### 3.9.0

- [Improvement] Hundreds of ui improvements. Thanks to [Omkar](https://github.com/incpi) for the great contribution
- UI 3.8.1 fix
- New Plugin: "Trace Modifier"
  - Trace step uppper limit [Over write Global host variable with iflow variable] [read more](https://incpi.github.io/cpihelper-plugin/)
- New Configs: (\* FireFox: Limited UI support)
  - Preset Themes
  - Zoom Level
  - Trace step uppper limit [Global Host]
  - [feature] auto light color adjuster(if you pick too bright color)
- For Plugin:
  - Popup Mode [Separate / Joint]
  - Engine enhanced with new fatures
  - Plugin Page UI Changed
- [Improvement] Many under the hood improvements
- [Improvement] Updated Fomantic UI to 2.9.3
- [Bugfix] Many small fixes

### 3.8.0

- [Improvement] Improved "flying error dialog". No mouse over but you need to klick now. Thanks to [Omkar](https://github.com/incpi)
- [Improvement] Many more ui improvements. Thanks to [Omkar](https://github.com/incpi)
- [Feature] Trace survives page reload
- [Improvement] Logs now sorted
- [Bugfix] Many small fixes

### 3.7.1

- [Bugfix] Problem with trace and x-csrf token

### 3.7.0

- [Plugin] Improved Figaf Plugin with link to editor in scripts, and xslt
- [Improvement] Use of theme-color tag to improve color scheme.
- [Bugfix] Fix error with timeout
- [Bugfix] Fix ui bug with buttons

### 3.6.1

- [Bugfix] Fix error in logs

### 3.6.1

- [Bugfix] Fix error in inline debug

### 3.6.0

- [Feature] Added TPM/IA links to "Tenant URLs"
- [Feature] Added debug mode
- [Feature] Added option to add buttons in Script editor for plugins
- [Improvement] Better management and timing of api calls to reduce load to SAP server
- [Improvement] "Lazy Mode" activated for Extension window (no need to click)
- [Bugfix] Bugfix for "Settings Pane Resizer" Plugin
- [Update] JSZip dependency to 3.10.x

### 3.5.3

- [Improvement] "WHINT Interface Documentation" plugin updated
- [Improvement] "Settings Pane Resizer" plugin updated
- [Bugfix] Many bugfixes

### 3.4.0

- [Feature] New plugin "Settings Pane Resizer" and many bugfixes. Thanks to [Philippe Addor](https://github.com/fippu82) and BMT Business meets Technology AG
- [Bugfix] Improved handling of message popup. Thanks to [Omkar](https://github.com/incpi)

### 3.3.2

- [Bugfix] Fix bug when using Chinese as browser default language

### 3.3.0

- [Feature] Improved Firefox version
- [Feature] UI improvements in message popup
- [Bugfix] Some bugfixes

### 3.2.0

- [Feature] Porting to Firefox. Thanks to [Andrea Pagliarani](https://github.com/archetypon)
- [Feature] Improved plugin: "Simple Notepad (Beta)" now with optional encryption. Thanks to [Nick Yang](https://github.com/SAPNickYang)
- [Bugfix] Some bugfixes

### 3.1.0

- [Feature] New plugin "WHINT IFD".
- [Feature] New plugin "Simple Notepad".
- [Feature] New plugin "Reference".

### 3.0.7

- [Bugfix] Logs now sorted with LogEnd attribute instead LogStart
- [Bugfix] Some UI fixes
- [Bugfix] Fixes in Plugin Engine
- [Bugfix] Log button

### 3.0.x

- [Design] New design
- [Feature] New plugin "My AI Coding Buddy". More details [here](https://blogs.sap.com/2022/12/13/how-i-use-ai-models-from-openai-in-my-sap-ci-is-development/). Thanks to [Nick Yang](https://github.com/SAPNickYang)
- [Feature] Better popup window with last visited artifacts. Now better structured.

### 2.7.0

- [Feature] Better popup window with last visited artifacts. Now includes packages.

### 2.6.3

- [Bugfix] Trial account of Integration Suite is working again

### 2.6.2

- [Bugfix] Some bugfixes

### 2.6.1

- [Bugfix] Some bugfixes

### 2.6.0

- [Feature] Support for new SAP Integration Suite version.
- [Feature] Support for Chinese CI tenant
- [Bugfix] Some bugfixes

### 2.5.0

- [Feature] Download option for message step in trace mode. [See Issue #29](https://github.com/dbeck121/CPI-Helper-Chrome-Extension/issues/29). Thanks to [Nick Yang](https://github.com/SAPNickYang)
- [Bugfix] Longer Timeouts for API calls to CI-Tenant

### 2.4.1

- [Bugfix] MessageList is now ordered by LogEnd not LogStart.

### 2.4.0

- [Feature] More information in message sidebar like CustomHeaderProperties and duration on mouse hover.

### 2.3.0

- [Feature] "Last Visited" now includes all types of Artifacts. Thanks to [Nick Yang](https://github.com/SAPNickYang)
- [Feature] Works now with "Rest API" and "SOAP API" IFlow Type. Thanks to [Nick Yang](https://github.com/SAPNickYang)

### 2.2.0

- [Feature] First third-party plugins are shipped with CPI-Helper like the [figaf plugin](https://figaf.com/cpihelper/)

### 2.1.2

- [Improvement] Enhanced logs popup. Thanks to [Nick Yang](https://github.com/SAPNickYang)
- [Bugfix] Fixed timezone in logs popup. Thanks to [Nick Yang](https://github.com/SAPNickYang)

### 2.1.1

- [Improvement] More features for plugins
- [Bugfix] Some bugs fixed in plugin engine

### 2.1.0

- [Feature] There is a very limited plugin engine that you can use to add features to CPI-Helper. (see [plugin readme](plugins/README.md))
- [Feature] Syntax highlighting for SQL in Payloads
- [Improvement] Shows size of payload in inline trace body viewer
- [Improvement] Info tab has more info in inline trace

### 2.0.2

- [Improvement] Some UI improvements. Thx to [Robert Fels](https://github.com/robertfels)
- [Bugfix] Recently visited IFlows are back again

### 2.0.1

- [Improvement] Some UI improvements

### 2.0.0

- [Feature] One can now view XML in properties view of logs and InlineTrace
- [Feature] Option to open Message Sidebar at start of the Integration Flow Designer
- [Feature] Info tab in logs popup to see Custom Header Logs and more
- [Feature] Info tab in InlineTrace popup with some step information

### 1.8.1

- [Bugfix] Button bar sometimes needed a refresh

### 1.8.0

- [Feature] InlineTrace for Adapters in Beta Mode (Click the colored adapter text)

### 1.7.3

- [Feature] Better InlineTrace colors

### 1.7.2

- [Feature] Added exchange properties to persist log

### 1.7.0

- [Feature] New logo, new colors
- [Feature] Logs viewer in beta mode

### 1.6.0

- [Feature] More links in regards to monitoring in pop-up. Thanks to [Nick Yang](https://github.com/SAPNickYang)
- [Feature] Showing "DeployedVersion" in Info menu. Thanks to [Nick Yang](https://github.com/SAPNickYang)
- [Feature] Loading indicator.
- [Feature] Some design improvements.
- [Bugfix] cpiHelper now works in OData mode. Thanks to [Nick Yang](https://github.com/SAPNickYang)
- [Bugfix] Minor bugfixes

### 1.5.0

- [Feature] Improved design of the message window. New InlineTrace Button.
- [Bugfix] Minor bugfixes

### 1.4.0

- [Bugfix] Now you can show the current integration flow in tab name with $iflow.name in custom name for tab
- [Bugfix] Minor bugfixes with powertrace

### 1.3.1

- [Bugfix] Fixed a bug that prevented the plugin to run under Ubuntu and other Linux systems
- [Bugfix] Minor bugfixes

### 1.3.0

- [Feature] Tracebutton will retrigger trace until pressed again
- [Feature] Deployment state is shown in message sidebar

### 1.2.3

- [Feature] Discarded Runs will not be shown in message sidebar
- [Bugfix] Minor bugfixes

### 1.2.2

- [Bugfix] CPIHelper did not load after tenant update v2

### 1.2.1

- [Bugfix] CPIHelper did not load after tenant update

### 1.2.0

- [Feature] Select tab icon, text and tenant color for your tenants
- [Bugfix] Improved compatibility with Cloud Foundry

### 1.1.1

- [Bugfix] Fixed some css issues

### 1.1.0

- [Feature] View and delete variables in info pop-up
- [Feature] What's new screen when updating

### 1.0.3

- [Improvement] Improved speed beautifier with big xml structures

### 1.0.2

- [Bugfix] Fixed icon in Chrome Store

### 1.0.1

- [Bugfix] Fixed issue with error pop-up

### 1.0.0

- [Feature] Pop up to see trace messages directly in designer
- [Feature] Added beautifier to trace in designer
- [Feature] Content logs in trace pop-up
- [Feature] Show error in InlineTrace PopUp
- [Improvement] Smaller message sidebar
- [Improvement] New icon

### 0.8.0

- [Improvement] Many design improvements

### 0.7.0

- [Feature] Added inline-trace feature in designer

### 0.5.6

- [Improvement] Improved xcsrf token exchange

### 0.5.5

- [Bugfix] Fixed not working trace in some cases

### 0.5.3

- [Bugfix] Info-popup deployed on time is now in locale time zone
- [Bugfix] Fixed bug in info-popup

### 0.5.0

- [Improvement] Improved design of plugin-popup in browser-bar
- [Feature] Added last visited IFlows in browser-bar-popup
- [Feature] Added useful links in browser-bar-popup
- [Feature] Added undeploy button in info-popup

### 0.4.0

- [Feature] Added popup with deployment info

### 0.3.1

- [Bug] Fixed timezone offset in message sidebar

### 0.3.0

- [Improvement] A few design changes
- [Feature] Processed message error message on hovering over the message date (if exists)

### 0.2.2

- [Improvement] A few design changes

### 0.2.1

- [Improvement] Word-wrap when Integration-Flow name is very long
- [Improvement] Smaller Message-Sidebar

### 0.2

First public version.

- [Feature] Message Sidebar
- [Feature] Trace button

## Installation

### From the store (recommended)

Add CPI Helper from the [Chrome Web Store](https://chrome.google.com/webstore/detail/sap-cpi-helper/epoggeaemnkacpinjfgccbjakglngkpb), [Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/sap-cpi-helper/chnohkopccdfgpglplooonoaigfgfkda) or [Firefox Add-ons](https://addons.mozilla.org/de/firefox/addon/cpi-helper/). Updates are installed automatically.

[![Chrome Web Store](https://storage.googleapis.com/web-dev-uploads/image/WlD8wC6g8khYWPJUsQceQkhXSlv1/YT2Grfi9vEBa2wAPzhWa.png)](https://chrome.google.com/webstore/detail/sap-cpi-helper/epoggeaemnkacpinjfgccbjakglngkpb)

### From sources (developer mode)

> - Clone or download the repo, unpack if necessary.
> - Chrome or Edge: open `chrome://extensions` (or `edge://extensions`) and switch on Developer mode.
> - Click "Load unpacked" and select the folder of the repo.
> - To update: pull the new version and click the reload button of the extension.

Firefox: open `about:debugging#/runtime/this-firefox`, "Load Temporary Add-on" and select the `manifest.json`.

## Usage

### The toolbar

On every CPI page CPI Helper shows a floating toolbar. On an iFlow, API or MCP Server it has Trace, Messages, Info, Logs and Runtime, everywhere it has Search, Jump to, Recent and your plugins. Drag it by its header, switch between wide and compact with the button at the bottom. In the compact variant hovering a button shows its name and keyboard shortcut.

- **Trace** sets the log level of the current iFlow to trace and keeps it there until you switch it off.
- **Messages** opens the message sidebar (see below).
- **Info** shows the deployment state, variables and an undeploy button.
- **Logs** opens the log viewer of the iFlow.
- **Runtime** switches between runtimes, e.g. Cloud Integration and the Edge Integration Cell. The number shows how many there are.

### Search

Click Search or press **Ctrl/⌘ + K**. It finds every iFlow, API, mapping and package of the tenant and the monitor pages. On an iFlow it also runs actions: start or stop the trace, deploy, trace and deploy, open the message sidebar, info, logs and your plugins.

![Search over the artifacts of the tenant](https://raw.githubusercontent.com/dbeck121/CPI-Helper-Chrome-Extension/main/images/whatsnew/4.0-search.png)

### Jump to and Recent

**Jump to** opens the monitor pages. On an iFlow it also has the messages of this iFlow, its deployment status and its package. A red number shows the failed messages of the past hour, it can be switched off in the browser popup. **Recent** lists your last artifacts, star the ones you need often and they stay on top. Ctrl/⌘ + click opens a page in a new tab.

![Jump to with the monitor pages](https://raw.githubusercontent.com/dbeck121/CPI-Helper-Chrome-Extension/main/images/whatsnew/4.0-jump.png)

### Message sidebar and inline trace

The message sidebar lists the last processed messages of the iFlow. Click the status to see the error message, use the buttons of a message for its logs, info and trace. Click the time of a message to switch on the inline trace: the steps it ran through turn green, the failed step red.

![Inline trace with the message sidebar](https://raw.githubusercontent.com/dbeck121/CPI-Helper-Chrome-Extension/main/docs/images/screenshots/4.0-inline-trace.png)

Click a colored step to see what the message looked like before this step: properties, headers, body, log, info and, experimental, the changes the step made. The body opens formatted in the payload viewer with search, fold, wrap, font size, fullscreen and download. Drag the handle below the editor to make it bigger, CPI Helper remembers the height.

![Trace of a step in the payload viewer](https://raw.githubusercontent.com/dbeck121/CPI-Helper-Chrome-Extension/main/docs/images/screenshots/4.0-payload-viewer.png)

Run steps exist for messages with log level trace and for a short time for failed messages. SAP deletes traces after about one hour.

### Plugins

Active plugins have their own section in the toolbar. A plugin with a single action runs it directly, a plugin with more content opens a panel next to the toolbar. Switch plugins on and off under **Manage plugins**.

![Compact toolbar with an open plugin panel](https://raw.githubusercontent.com/dbeck121/CPI-Helper-Chrome-Extension/main/images/whatsnew/4.0-plugins.png)

### Browser popup

The CPI Helper button in the browser toolbar shows useful links of the current tenant and your last visited artifacts. There you also set the name, color and icon of a tenant, the message sidebar and badge settings and the plugin settings of the current tab.

## FAQ

### How can I activate the inline trace?

Switch on Trace, run a message and open the message sidebar. Click the time of the message. If a trace is available, the steps that processed the message change color. Click a step to see the trace before it.

### How long is the trace available?

SAP deletes trace messages after a while, normally after about one hour.

### Something does not work. Is there a debug mode?

Yes. Open a deployed iFlow, extend the url with `?cpihelper_debug=true&cpihelper_debug_download_duration=60000` and press enter to load again. Reproduce the error, after 60 seconds the debug log downloads automatically.

Example url:

```
https://xxxxxtrial.integrationsuite-trial.cfapps.us10-001.hana.ondemand.com/shell/design/contentpackage/test/integrationflows/test?cpihelper_debug=true&cpihelper_debug_download_duration=60000
```

Please open an [issue](https://github.com/dbeck121/CPI-Helper-Chrome-Extension/issues) with the debug log and answer these questions:

- Which browser and CPI Helper version?
- Trial account or custom domain?
- Cloud Foundry or Neo?
- Does the error occur all the time or only sometimes?

We all work in IT and I guess we all know that a message like "My CPI Helper does not work, please help!" will definitely not help you. I need more information.

## Contributing

See [Contribution guidelines for this project](docs/readme/contributing.md) if you want to take part in this project. Beginners are welcome.

If you have ideas, open an [issue](https://github.com/dbeck121/CPI-Helper-Chrome-Extension/issues) or write a comment at the [SAP Community](https://blogs.sap.com/2020/03/05/cpi-chrome-plugin-to-enhance-sap-cloud-platform-integration-usability/#).

### Contributors

<a href="https://github.com/dbeck121/CPI-Helper-Chrome-Extension/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=dbeck121/CPI-Helper-Chrome-Extension&columns=8" />
</a>

## License

[GNU GPLv3](https://choosealicense.com/licenses/gpl-3.0/)
