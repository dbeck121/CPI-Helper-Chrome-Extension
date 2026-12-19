# Multi iFlow Manager

## 快速上手 · 0.3.39

使用中文等输入法搜索时，选好候选词后才更新结果。Esc 先交给输入法处理，完成输入后再按 Esc 清空搜索。编辑组名时，选词的 Enter 不会提交。

Chrome 和 Edge 使用 `CPI_Helper_Extension_v4.0.0_chromium.zip`，Firefox 使用 `CPI_Helper_Extension_v4.0.0_firefox.zip`。解压独立运行包，在 Chrome 或 Edge 加载含 manifest.json 的目录，在 Firefox 临时加载该文件。已装合装版时直接在 **Manage plugins** 启用本插件，避免同时运行两个 CPI Helper 副本。

1. 在浮动工具栏点 **MF**，核实租户，按包名或技术 ID 搜索并勾选。切换筛选后已选流仍保留。用 **Selected only** 核对选择，用 **Deselect hidden** 移除当前筛选隐藏的项。
2. 部署前核对包、版本、已选总数和隐藏项。默认最多三项在途。多个流程有先后依赖时，按目标顺序选择，在部署确认页勾选 **Deploy in the listed order**（辅助名称 **Wait for start**）。上一项确认 STARTED 后才会提交下一项。**Stop queue** 只会阻止尚未放行的操作。遇到 **Unconfirmed**，先在 SAP Monitor 核实，避免重复提交。
3. 排查时先 **Read log levels**，再 **Enable Trace**。结束后对同一部署执行 **Restore levels** 并重新读取。撤下用 **Undeploy**，确认前再次核对运行版本。此操作会中断运行服务。

以下实测按日期和当时版本保留。安装时请使用上方列出的包。

### 2026-12-19 · Manager 0.3.38 独立包运行操作

原 Edge 仅加载与 Chromium 包逐字节一致的 119 项。实验设计 1.0.4，未部署。先下载核对技术 ID、版本和实际入站。包内旧描述提到定时器，但流程 XML 无定时器，仅一个 ProcessDirect 入站，无外发消息流。搜索命中同包四项，只选技术 ID 精确相同的一项。Deploy 至 STARTED 1.0.4 用时 20.52 秒。准备 12.29 秒、部署 1.81 秒、启动 6.41 秒。准备中页面访问 5.04 秒、定位行 5.96 秒、打开控件 1.08 秒、最后核验 0.22 秒。各项单独取整。单次观察无法区分 SAP、网络与浏览器耗时。保留行、版本与最终状态核验。

读取 INFO 用时 0.57 秒，开启 TRACE 2.66 秒，恢复 INFO 1.56 秒，重读 INFO 0.32 秒。对照部署时间、版本、包和工件后只撤下这次运行部署，用时 3.12 秒。每项成功 1，未确认、停止、失败均为 0。未发送消息。刷新清单显示 Not listed，再由 SAP 包目录重新打开，页头显示 Not Deployed。前后两份下载 CRC 通过，9 项路径一致，流程 XML 逐字节相同。只有 metainfo.prop 和 parameters.prop 的 UTC 注释变化。见 edge-single-0417.json 的 managerWrite。

### 2026-12-19 · 原 Edge 独立包复测

同一临时扩展位置分次加载。替换解压内容后请在扩展管理页点“重新加载”，再刷新 CPI。只关开扩展时，换包后首次刷新未出现预期入口。不要在有未保存编辑的页面执行刷新。记录见 edge-single-0417.json。测试结束已恢复合装版，原两个入口可见，临时扩展已关闭。

Manager 0.3.38 独立包 119 个文件与 ZIP 相同。仅出现 Manager 增强入口。30 包、266 项，搜索独立草稿得到 1 项。选中后 Selected only 保持关闭。Read log levels 对未列出运行部署的草稿显示 1 skipped，成功、失败、未确认和停止均为 0。取消勾选后归零，无部署或日志写入。


### 2026-12-19 · Manager 0.3.38 同包补位

并发模式下，前一个确认页无法复用时，等待运行状态确认期间可以准备同包替代页。准备就绪不代表已提交。最多三个在途任务，仍需取得空位并再次核对当前租户、运行环境及目标身份。严格有序模式继续逐项等待。Stop queue 停止尚未放行的任务，已提交项继续核实结果，不会自动补发未确认写入。三路是当前策略，未证明为 SAP 上限。

原 Edge 较早合装记录 edge-parallel-038.json 中，三包四项 1.0.4 从未部署到全部 STARTED 用时 30.82 秒。首项在 20.535 秒确认，第四项同一时间开始检查，24.660 秒显示提交中。四项启用 Trace、恢复 INFO、撤下运行部署分别为 2.82、2.07、12.71 秒，最终均无运行部署，四个临时页关闭。一次实验不能代表稳定耗时。模拟回归 package-refill.mjs 覆盖预热、停止、版本变化与清理。

独立构建请在仓库根目录运行 `npm ci`、`npm test` 和 `npm run build:extension`，运行包输出至 `dist/`。联合验收另见候选目录中的 `CPI_HELPER_QUALITY_ACCEPTANCE.md`。

### 2026-12-19 · Manager 0.3.37 运行环境切换与有序停止

**使用** 复核列表中的包、技术 ID、版本和排序。默认最多三路，勾选 Wait for start 后改为逐项等待 STARTED。Stop queue 只停止尚未提交的任务。若运行环境已切换，请切回 Cloud Integration、刷新并在 Monitor 核实在途结果，再决定是否重新选择。不要自动重发未确认项。

**故障与修复** 离线 Edge 暂停临时页的运行预检，再切换发起页的运行环境。0.3.36 在预检结束后仍放行模拟部署一次。临时页只知道自己的环境。0.3.37 在发起页放行的同一轮事件中复核租户和运行环境，变化时停止等待任务，无额外 SAP 请求。合装模拟 Chrome、Edge、Chromium 中均零提交。见 stop-before-write.mjs。真实租户未人为切换运行环境。

**真实 Edge** Computer Use 操作原会话，Playwright 核实目标、在首项等待启动期间点击停止并独立回读。合装 0.3.36、0.3.37 各测一次，三包四项均为未部署的 1.0.4 实验流，无锁，单 ProcessDirect 入站，无定时器。首项显示 STARTING 后约 550 和 635 ms 点击停止，两个临时标签在点击返回后均已关闭。从检查至结果分别为 21.22 和 22.71 秒。均为一条成功、三条停止、零失败和零未确认。单项运行接口和 Monitor 确认首项 STARTED、INFO，其余三项未部署。只撤下首项运行副本，四项均回到 SAP 明确的未部署状态。设计身份、版本、修改时间、配置和流程正文摘要均一致。部署历史保留。独立 0.3.37 验证有序提示与取消，合装四入口逐个打开、Esc 清理及恢复原开关。详见候选目录 edge-ordered-036.json 和 edge-ordered-037.json。

### 2026-12-19 · Manager 0.3.36 部署确认与恢复

原 Edge 在 0.3.35 合装版中操作三包四个隔离实验流。四项均为 1.0.4、无锁、单 ProcessDirect 入站、地址各异、无定时器，初始未部署。首次 31.98 秒，三项成功，一项在提交前报告确认已变化。独立回读三项 STARTED，一项确实未部署。仅人工重选失败项，20.90 秒后启动成功，另三项部署时间不变。四项 INFO → TRACE → INFO 经 Monitor 逐项确认。Diff 0.5.10 核实同版本无源码变化、配置覆盖与运行值一致。撤下四个运行实例后恢复未部署。详见 edge-parallel-035.json。旧错误信息无法区分具体控件，原始触发因素未知。

0.3.36 的 submitFromPackage 分别核实包路径、原表格行和版本、弹窗、目标、运行配置及提交按钮。仅原可见按钮短暂禁用时等待最多 1.2 秒，恢复后重新向 SAP 核实设计和运行基线。最终放行后再次同步检查，禁止自动重发。若提示确认异常，请检查 SAP 弹窗并刷新运行状态，只选择已确认未提交的失败项。Unconfirmed 先核实实际运行状态。模拟故障见 deploy-dialog.mjs 与 stop-before-write.mjs。

原 Edge 使用 Computer Use 操作合装源码，Playwright 核对目标并独立回读。同组四项一次完成，36.17 秒，提交阶段相对首个界面事件分别为 11.584、12.265、13.059、28.469 秒。逐项回读均为目标 1.0.4、STARTED、INFO。撤下四个运行实例用时 12.56 秒，均收到 SAP 明确的未部署响应。设计身份、修改时间、配置和流程正文摘要均与操作前一致。独立 Chromium ZIP 重载后确认三包四项，取消后再次核实未部署。已恢复原扩展开关。未发送消息，保留部署历史。详见 edge-parallel-036.json。两轮各一个样本，未据此推断原故障根因或长期成功率。

### 2026-12-18 · Manager 0.3.35 确认范围

短窗口中 Cancel 获得焦点会滚过租户。确认页改成固定标题和操作区，中部可滚动，短窗口的目标清单与提示一起滚动。确认前核对租户、隐藏目标、技术 ID 与版本。Tab 可进入清单，Shift+Tab 从取消回到按序启动选项，Esc 取消并返回原操作。分组文本框仍可直接输入。

隔离 Edge 8 项跨包选择，810×630、680×460、560×380、1280×720 初始滚动偏移由 32、169、257、0 px 降至全零。独立与合装各四浏览器无新增失败。原 Edge 实验 F 筛选 1/266，确认 1 个包、1 个目标、1.0.5 和 Not listed 风险，取消后保留选中。

另一次 0.3.35 真实写入见 edge-manager-035.json。实验 F 1.0.5 从 Not listed 经 STARTING 至 STARTED 用时 27.08 秒（准备 10.74、部署 5.89、启动 10.45）。读 INFO、开启 TRACE、恢复 INFO 各用 0.66、1.44、1.07 秒。Diff 0.5.8 独立选择 F，已部署和已保存均为 1.0.5，源码变化和待审查各 0 项。重开 Manager 核对部署时间、版本及 INFO 后，仅撤销该运行实例，用时 5.65 秒。重开清单仍有 266 份设计，F 保留 1.0.5、Not listed、未选中。各操作均成功 1 项。证据为 Computer Use 读取的原 Edge 界面，未独立抓包或核验归档。

### 2026-12-18 · Manager 0.3.34 队列与会话

部署或 Trace 时若 SAP 发生跳转，先检查登录，在 Monitor 核实运行工件、部署时间及日志级别。Unconfirmed 可能已生效，禁止直接重放。重新登录后刷新清单，只选择仍有必要的操作。Stop 不会撤回已发送的请求。

原 Edge 解压合装版，Computer Use 确认实验 F，原设计 1.0.5，无运行工件。准备 12.85 秒，提交 1.89 秒，启动 6.22 秒，总计 20.96 秒。独立回读 STARTING → STARTED。读取 INFO 0.71 秒，启用 TRACE 1.62 秒，恢复 INFO 1.32 秒。重开 Manager 核实版本与同一部署时间，撤下该运行实例 3.01 秒。独立查询 404，设计归档 CRC、清单、版本和 10/10 份源码核对通过。四入口各一，逐一打开与 Esc 关闭均为 1 → 0。恢复原开关。见 edge-manager-034.json。

离线 Edge 故障注入，0.3.33 将重定向误判为连接中断，307 部署发送 5/5，302 Trace 发送 4/4。0.3.34 使用 sapFetch 手动拒绝跳转，保留未确认状态，取消剩余项。流清理失败不再覆盖错误。专项复测只发 1 和 2 次，余下 4 和 2 项停止。在途数量会变化，断言不超过通道数，禁止跟随跳转。见 public-queue.mjs、stop-before-write.mjs 和 check.mjs。505 行筛选中位 0.7 ms、P95 1.7 ms，未新增请求。未人为使真实登录过期。
## 2026-12-18 · 与 Diff 0.5.8 联合复核

实验 F 原为 1.0.5，无部署、无运行日志级别。Computer Use 确认 Manager 仅部署该实验流，准备 12.76 秒、提交 1.94 秒、启动 6.32 秒，界面总计 21.01 秒（分段独立取整）。独立读到 STARTING、STARTED 及对应版本，读取 INFO 用时 0.42 秒。Deployment Diff 自动比较和三次 Recheck 均显示 0 source changes、0 to review。三次独立核对响应归档 CRC 和身份，ZIP 的 10/10 份源码一致，JAR 的 9/10 份字节一致，参数文件排除注释和空行后相符。部署时间戳未变。仅撤销该次运行部署，3.31 秒，独立查询 404，设计仍为 1.0.5，10 份源码逐字节一致。

四款同时启用，每个入口各一，逐一打开各一个弹窗，Esc 后均无残留。关闭 Dependency，设置面板关闭后其余三个入口正常。已恢复 Manager 和 Diff 启用、其余关闭。见 edge-joint-058.json。

候选目录为 `dist/local-candidates/manager-0.3.33_diff-0.5.8_dependency-0.4.7_layout-0.4.8`。Diff 通用包 SHA-256 为 6981155ee5119a2d1cf048fcafe34ae91bf4abf5ce104cbc4471c9619abc8697。合装 Chromium 为 6ba090b639feeb701867044f55eb72988e682ea3d5cadcc23355ea1609265804，Firefox 为 495513e4c0d7bbfff398985e3f5e6fc157f4ab5d664710f9f591d2c0392818f0。旧版记录只适用于对应构建。真实验收使用原 Edge 的解压开发目录。Neo、受限账号和其他 SAP 编辑器构建未验收。任意历史正文仍受原有限制。作者本人确认和上游审核待办。

**停止与恢复**　Stop queue 会阻止尚未放行的部署。请等待已提交的项目完成核实。启用 Trace 后刷新页面时，选择同一部署，点 Read log levels，核对 Restore to 的值，再点 Restore levels。详细结果见 [原 Edge 验收](MULTI_IFLOW_MANAGER_BTP_ACCEPTANCE.md)。

## 2026-12-18 · Manager 0.3.33 三包四流实测

原 Edge 已加载合装源码，Computer Use 操作 SAP 和插件确认，Playwright 辅助选择并独立核实。使用隔离实验 B 和经 SAP 原生复制的三份设计，分在原包和两个新建实验包，后一个排队项与首批其中一项同包。确认每份 ZIP 的 CRC、清单技术身份及唯一 iflw 正文，只有一条 ProcessDirect 入站，无定时器。对三份副本分别设置唯一发送方地址，独立读取 Configure 核实四个值。原生配置保存时有 Mapping 输入格式提醒，未发送测试消息，未验收业务映射。四份设计均为 1.0.4，运行单项初始均为 404，无日志级别。

- 从其中一个包发起，确认清单四个包与技术 ID 组合均唯一匹配。首批部署与补位共 34.63 秒。当前包准备 1.23 秒，其余两包 16.61 和 17.19 秒，实际提交随准备完成推进。四项运行身份、版本、STARTED 均符合预期。读级别 0.77 秒，全部 INFO。批量 Trace 2.69 秒，四项 TRACE。恢复 2.50 秒，再读 0.63 秒，四项 INFO。
- 从包列表同号重部署。用 MutationObserver 只看插件行状态，以首个 Opening package 为 0。三个包同一观察周期开始准备，6.017 至 6.681 秒开始找行，11.125 至 11.830 秒开始打开部署控件，12.527、12.938 和 12.950 秒看到 Submitting in SAP，相差 423 ms。SAP 三条 DeployedOn 相差 214 ms。首项完成 21.082 秒，第四项在 21.105 秒开始复用同包页，21.970 秒提交，准备 0.89 秒。整批 29.82 秒，三个临时页均关闭。独立回读四个新部署时间、身份、版本及 STARTED。上述状态时间不是抓包时刻。两轮均零失败、零未确认、零停止。实测三路可用，不能推断租户上限。
- 最终只撤销四个实验运行副本，12.36 秒，4/4 成功。单项 404，回读四份 1.0.4 和配置匹配，两个新实验包、三份新设计及部署历史保留。未改原实验 B 的设计或配置。临时观察和监听已停止。受限角色、Neo、真实提交响应丢失仍未实测。

## 2026-12-18 · 原 Edge 实验与回归

**Manager 0.3.33**　部署确认期间 UI5 可能复用原行。原实现仅核对弹窗及节点，合成行改绑后仍提交一次。现在 submitFromPackage 在最后一次预检之后调用 matchesPackageRow，再核对原行名称和版本。若提示 Deployment confirmation changed，请刷新并重新选择，不自动重试。deploy-dialog.mjs 在改绑后提交 0 次，正常及响应丢失场景各提交 1 次。

原 Edge 解压合装版由 Computer Use 重载并操作确认框，Playwright 辅助过滤与独立回读。实验 B 设计 1.0.4，操作前单项运行查询 404，无运行日志级别。确认仅有该项。部署 30.98 秒，独立查询身份一致、STARTED 1.0.4。读取日志 0.53 秒，INFO。只移除本次运行部署 3.06 秒。上述均为插件计时。刷新后设计仍为 1.0.4，实验 A 仍为 Draft，两项独立运行查询均为 404。改绑故障仅作本地注入。此处仅记录单项。跨包实验见上方，受限角色仍未实测。

## 2026-12-17 · 原 Edge 追加验证

**Manager 0.3.33**　原 Edge 仅勾选独立实验 B。实验前设计 1.0.4，运行查询 404，无运行日志级别。首次 Deploy 21.15 秒，同号重新部署 16.82 秒。两次均经运行查询确认 STARTED，Read log levels 显示 INFO。最后仅 Undeploy 运行副本，2.97 秒后 Manager 报成功。独立复查两个实验流运行查询均为 404，刷新列表后 B 设计仍为 1.0.4。单目标计时不代表跨包并发。

## 历史候选与操作提示 · 2026-12-17

**Multi iFlow Manager 0.3.33** · 未确认的 Trace 可能延迟生效。Restore 若仍读到原级别，保留原记录并显示 Unconfirmed。请在 Monitor 复核，待出现 TRACE 再恢复。已确认且自然过期的 Trace 仍可正常清理。inventory 通过显式标记区分运行集合和名为 Runtime 的包。原 Edge 实验流两次部署 31.57 / 29.43 秒，复查 STARTED，INFO → TRACE → INFO，运行时撤销 2.98 / 3.21 秒，最终单项 404。草稿拦截通过。真实多包并发、跨权限和延迟落地待验。

下列旧版记录保留各自的验证范围。

## 0.3.32 operator checklist

Select by package and technical ID. Selected only is opt-in. Clear a search with Escape before closing. Review hidden selections and versions. Stop queue blocks pending work and keeps verification active for released requests. Check Monitor before any further action after Unconfirmed. A transition, missing version or ambiguous identity blocks a new write. Restore levels uses the recorded baseline and checks the temporary flags. A deploy may use an inactive SAP package tab.

Read the signed-in Edge record in MULTI_IFLOW_MANAGER_BTP_ACCEPTANCE.md. Three Chromium-family runs each cover 61 main cases and 11 supplementary scripts. Firefox has its own smaller suite.

Design and acceptance notes by Zefeng Yuan. See [Evidence for reviewers](MULTI_IFLOW_MANAGER_RELEASE.md#evidence-for-reviewers) for the verified Cloud Integration workflows and remaining coverage gaps.

## Technical analysis

- `plugins/run.js` owns a shared registry. `scripts/plugins.js` calls active plugins and renders cards using `settings.icon`, so keep an empty settings object. Register an opt-in global toolbar button and the same action on the artifact toolbar. Active toolbar discovery or the activation heartbeat lets the content script offer the current page once to a plugin-specific MV3 service worker on package and monitor routes. The worker pairs an active manager port with the matching tab ID and sender origin. Ordinary tabs receive no job. No new hosts, permissions, dependencies or core code changes. Render group editing and operation review inside the manager's UI Kit modal. Insert tenant values as text nodes.
- The command palette index has display data but no deployable version, may be stale and can silently miss packages. Read fresh SAP Integration Content OData V2 collections at the current origin under `/api/v1/`. Join `IntegrationPackages` → `IntegrationPackages('…')/IntegrationDesigntimeArtifacts` to `IntegrationRuntimeArtifacts` by technical ID. Keep design version and runtime version distinct. A missing match means **Not listed**. Only a verified runtime removal is labelled **Not deployed**. If individual preflight finds a running deployment omitted by the collection, show its status and stop before writing. Follow only same-origin collection continuations. Surface package failures and retain unavailable group IDs. Scope writes to Cloud Foundry's default Cloud Integration runtime. No fallback from an Edge Integration Cell selection.
- Existing `undeploy()` and `setLogLevel()` use shared editor state or return before completion. For API changes use same-origin fetch with timeouts, no redirects or automatic write retries. Fetch X-CSRF-Token from the OData service root. POST `DeployIntegrationDesigntimeArtifact` with quoted Id and Version, check TaskId via `BuildAndDeployStatus`, then read `IntegrationRuntimeArtifacts('…')`. DELETE only the runtime resource for undeploy and verify disappearance. An accepted request alone cannot establish success. Report inconclusive outcomes separately from rejection. Public deployment uses up to three independent slots or strict selection order. Runtime undeployment remains serial. Reuse one CSRF fetch per API batch. Share only in-flight design reads for the same package. Pace public design requests in this content script to ten per rolling second per the [SAP rate limits](https://help.sap.com/docs/integration-suite/sap-integration-suite/rate-limits-on-cloud-integration). Other tabs and users can still exhaust shared quotas. Version 0.3.26 limits each collection to 1,000 distinct pages and rejects continuation URLs with embedded user information. Closing cancels the inventory. On HTTP 401 or 429 stop the inventory and pending submissions and preserve verification of accepted work. Never accept the previous deployment timestamp as proof of a successful redeploy.
- On the Integration Suite China host pattern, `IntegrationPackages` returned a missing entity set error during acceptance. Reuse the read-only workspace catalog paths already used by Enhanced Package View. This is a dependency on the SAP web application. These paths have no public OData compatibility guarantee. Never switch services after an authorization failure. Deploy from the matching row in SAP's package list. Require a saved, unlocked and uniquely named design, the expected package, exact name and version, the SAP Deploy action, confirmation with the intended name and the Cloud Integration profile. Recheck design and runtime immediately before submission. Keep the tab until a new deployment timestamp appears with the target version. Then poll for STARTED on that exact deployment for up to five minutes. Up to three independent package queues can submit at once. Across all packages, reserve at most three slots from the start of submission preparation through verification. Recheck capacity each time a queue wakes. A Web Lock serializes submissions from the same package through detection of a new timestamp. Select **Deploy in the listed order** to process one at a time in selection order. The default queue reports individual failures and continues. Ordered mode stops before later submissions on a failure, an unconfirmed start or an ineligible item. No automatic write retries.
- For the tested Integration Suite China shell, use the same monitoring operations as CPI Helper's `getIflowInfoExtended` and `setLogLevel` in `scripts/contentScript.js`. These are SAP web application interfaces with no public OData compatibility guarantee. Each batch reads IntegrationComponentsListCommand and IntegrationComponentDetailCommand for eligible targets. An in-memory component ID lets a repeated detail read run in parallel with the list. No level, CSRF token or authorization decision is reused across batches. Check identity, deployment timestamp, runtime, version and effective level. A temporary Trace can have `traceActive=true` with `logLevel=INFO`. Check active flags before the baseline level.
- Log changes use a batch-local CSRF token from CPI Helper and IntegrationComponentSetMplLogLevelCommand. Check its XML acknowledgement, then read fresh detail and runtime state. A rejected request, ambiguous identity or uncertain result cannot trigger an alternate write. Read up to three levels concurrently until a fresh direct monitor list is available, then allow up to five concurrent direct reads. The page fallback stays capped at three. A failed list blocks any new detail requests using earlier component IDs. Trace and restoration run on at most two distinct iFlows at a time.
- On other shells or a missing list route (404), use Manage Integration Content in temporary inactive same-origin tabs. For SAPUI5, require the artifact ID, version, design link and known level, handle Chinese and English labels, and check the proposed transition before confirming. Reopen the monitor to verify each change. Unknown controls or incompatible dialogs stop that item.
- For undeployment, check both the individual runtime record and the full runtime collection. A missing item accompanied by a failed collection read leaves the result unconfirmed.
- Use an independent selection set across filters. Choosing a saved group replaces selection. Confirm an immutable scope including hidden members before writes. Unavailable members block actions until excluded. Persist named groups and pre-Trace levels in extension local storage keyed by full origin. Do not store payloads, tokens or credentials. Record the baseline before changing Trace. Preserve it on uncertain outcomes. Avoid overwriting unrelated log changes. Recheck plugin activation before subsequent changes.
- Separate Playwright harness under tests, outside the release ZIP. Use a temporary profile and the actual unpacked extension, intercept the entire browser context including temporary tabs. Check browser tab activation, new windows and cleanup after each case. Reject unexpected requests. Cover activation, light/dark layout, paging, duplicate identity, partial reads, persistence, cross-tenant isolation, destructive confirmation, progress, task errors, lost responses, permissions and log recovery. Keep the official npm test and live CDP workflows independent.

### Background execution and distribution

The worker in `plugins/multiIflowManager/worker.js` only manages inactive tabs and ports. It makes no SAP requests. No client secret, API service key, new login, popup exception or external service is required. A temporary tab can appear in the tab strip. The manager stays in place and submitted work is never retried automatically. Closing a temporary tab or losing the connection can leave an unconfirmed operation. Keep the manager open and inspect SAP before retrying. Background browser throttling and SAP UI changes can affect timing and compatibility.

The upstream PR checker flags any `manifest.json` background change, even without new permissions. Discuss this change in an upstream issue before submission. The official unit tests exercise the checker itself and do not approve this diff.

### Browser builds

**0.3.32** shows its version beside the title. Use **Refresh** after a session or runtime error. During refresh the counts are temporarily replaced by a loading message. A runtime 404 must carry the verified OData missing-entity code and message (Atom or JSON) before the flow can be treated as absent. Undeploy still requires a full inventory check. A write timeout (including HTTP 408) remains unconfirmed. Inspect Monitor before taking further action. Tab and Shift+Tab wrap inside the main dialog. Opening the toolbar action again will not create another manager.

Install only one CPI Helper build per browser profile. Extract the Chromium ZIP for Chrome or Edge, then load its directory in the extensions page. The Firefox ZIP uses an event page and is intended for temporary installation during review. Do not install a review archive as an extension.

Version 0.3.30 also detects a sign-in page inside an inactive package tab. Before submission the item fails. After submission its result stays unconfirmed. Both stop pending work without replay. Changing a saved group's selection or order affects the next action. Only **Replace members** saves the change. Invalid local groups disable saving to preserve the stored data.

Version 0.3.29 stops queued work on HTML session pages even when SAP responds with HTTP 200. After submission, a page cannot prove the outcome. Verify in SAP before retrying. Workspace, OData and direct monitoring reads enforce a 24 MiB response limit, including responses without a length header.

Version 0.3.28 closes the manager and its own pending confirmations on deactivation or removal of the activation key. Unsent jobs are cancelled. Verify any submitted operations in SAP before retrying. The worker tracks pending tab creation and releases message, removal and settings listeners after the last job. Its connection listener is still needed at MV3 startup and requires maintainer review.

Version 0.3.27 selects the two versioned ZIP names explicitly in CI and each store job. Older releases and local review archives in the same directory are excluded. The workflow tests verify the selections against the built names. Hosted publication remains untested.

The repository root is loadable directly in Chrome and Edge. Firefox requires the Firefox build. Both packages use the same source file for the background component. The Chromium ZIP declares only `service_worker`. The Firefox ZIP declares only `scripts`. The release workflow selects one by filename for each store. No host, permission or web-accessible resource is added. The old shared manifest reported a warning on Edge. A worker-only manifest failed installation in Firefox 155.

Run these commands from a Git checkout with Node 22+ and the existing dependencies. The wrapper `./zipFiles.sh` invokes the same builder. It replaces only the two current-version ZIPs. The check verifies CRC, assets, license, manifest equality apart from the intended Firefox declaration, and the three store selectors. It never uploads or signs a package.

```powershell
npm run build:extension
npm run test:extension-packages
$previous = $env:MIM_RELEASE
$channel = $env:MIM_BROWSER
try {
    $env:MIM_RELEASE = "1"
    foreach ($browser in "chrome", "msedge", "chromium") {
        $env:MIM_BROWSER = $browser
        npm run test:multi-iflow-manager
        if ($LASTEXITCODE) { throw "$browser failed" }
    }
    npm run test:multi-iflow-manager:firefox
    if ($LASTEXITCODE) { throw "Firefox failed" }
} finally {
    $env:MIM_RELEASE = $previous
    $env:MIM_BROWSER = $channel
}
```

With MIM_RELEASE=1 the browser tests verify and unpack the actual ZIPs in dist. Without it the Chromium suite loads the project root, and the Firefox test builds into a temporary directory. Use the Firefox ZIP with Firefox's temporary add-on loader. Signing, store approval and upstream acceptance are independent steps.

### Interface references

- [SAP Integration Content](https://api.sap.com/api/IntegrationContent/overview) and [SAP Help](https://help.sap.com/docs/integration-suite/sap-integration-suite/integration-content)
- [Deployment sequence](https://help.sap.com/docs/integration-suite/sap-integration-suite/get-runtime-status-of-deployed-integration-flow) and [build statuses](https://help.sap.com/docs/SAP_INTEGRATION_SUITE/51ab953548be4459bfe8539ecaeee98d/build-and-deploy-status)
- [Log configuration](https://help.sap.com/docs/integration-suite/sap-integration-suite/setting-log-levels) and [Trace expiry](https://help.sap.com/docs/integration-suite/sap-integration-suite/tracing-execution-of-integration-flow)
- Repository contracts in docs/readme/PluginREADME.md, docs/readme/contributing.md, .github/scripts/pr-check.mjs, scripts/plugins.js, common/ui-kit.js, common/jump-targets.js, scripts/contentScript.js and tests/e2e/README.md.

## Offline use

Run in the repository root with Node, the locked development dependencies and Playwright Chromium installed. A fresh checkout needs `npm ci` and `npx playwright install chromium` once. The checks need no .env or logged-in browser. They use an isolated temporary browser profile. The demo labels its synthetic host page and discards all changes when closed.

```powershell
npm run demo:multi-iflow-manager
node tests/multi-iflow-manager/large-list.mjs
node tests/multi-iflow-manager/filter-benchmark.mjs
node tests/multi-iflow-manager/package-benchmark.mjs
node tests/multi-iflow-manager/package-benchmark.mjs --current
node tests/multi-iflow-manager/monitor-benchmark.mjs
node tests/multi-iflow-manager/tab-lifecycle.mjs
npm run test:multi-iflow-manager
$env:MIM_BROWSER = "chrome"
npm run test:multi-iflow-manager
$env:MIM_BROWSER = "msedge"
npm run test:multi-iflow-manager
Remove-Item Env:MIM_BROWSER
npm test
```

The default channel uses Playwright's Chrome for Testing. The optional installed Chrome channel uses Playwright's browser pipe and `Extensions.loadUnpacked` in a fresh isolated profile. Do not run the offline harness against a signed-in profile. The demo opens the real extension from the repository. Select **Shipment update** and **Invoice posting** and deploy to see one successful deployment and one failed build. **Post refund** has a read-only log control. **Order intake** starts at ERROR and can be traced and restored. Leave the manager open and allow the extension to close its temporary tabs. The test harness handles HTTP(S) requests locally, rejects unexpected routes and checks browser errors. No demo flag or fake data is present in the plugin. Screenshots go under `test-results/mim/` and are excluded from the extension ZIP.

For a separate Firefox smoke test, use Node 22.4+ with native WebSocket support, Git and the repository history containing the baseline commit `2778ea9`. Run `npx playwright install firefox` and `npm run test:multi-iflow-manager:firefox`. The test creates two disposable headless profiles. WebDriver BiDi installs the archived upstream version first and then the local extension in the second profile. It compares console diagnostics after normalizing random extension IDs. The synthetic test covers activation, inventory, monitor tabs, Trace, restoration and public deployment. A successful comparison can still include pre-existing upstream errors.

The filter benchmark alternates between 505 rows and 500 matches, with four warm-up changes and 40 timed updates. It measures the input handler and synchronous layout in a single task, excluding painting, user input latency and SAP response time. The test checks the row order, selection, request count and number of disconnected rows. Only the five hidden rows should leave the table on each narrowing. Use the same browser build and workload when comparing measurements.

### Same-package deployments

Open the package's **Artifacts** list and start **MF** there to reuse the loaded SAP page. The China workspace path checks the package route, the saved version and the unique, enabled row action. If SAP already has a dialog or menu open, or the row is unavailable, the manager can use a separate inactive page. It does not dismiss existing prompts on the user's page. Once it has begun the local submission it never retries in another tab. It verifies the current design and deployment both before touching the menu and before confirming. SAP controls may render on the current page. Leave that page open and avoid navigating while the batch runs.

Each workspace package has a queue in selection order. Up to three queues can submit concurrently. This is a client limit. No SAP deployment concurrency ceiling has been verified. A temporary extension page reports readiness from the newly created tab. The worker checks the sender and job ID before navigating to SAP. A separate blank page and fixed delay still caused intermittent monitor timeouts in 0.3.15. The lifecycle stress test repeats twelve batches of three concurrent monitor tabs. Disabling the plugin also releases pending tabs. A successful submission can reuse the inactive page once the new deployment is visible and the SAP menu and dialog have closed. The manager and worker retain only the current batch's connection. Another tenant, package or batch cannot take it over. The agent repeats the design, version, runtime, activation and confirmation checks on every item. An item error closes the submission page. A lingering SAP dialog also causes the next item to use a new page. No submission is replayed. In ordered mode the manager can retain two inactive pages for the approved batch. It looks past the current local package when choosing the next remote page. If that local page is suddenly busy, the manager frees the more distant remote page before opening a fallback. It can start loading the next package while SAP processes the current one. A prepared page receives no iFlow or submission command until its turn. Alternating between two packages reuses both pages when their menus are closed. The next submission requires a verified STARTED result. Stopping or leaving the batch releases waiting pages. A preloaded page may appear as an inactive browser tab.

When all deployment slots are occupied, a free lane can load the next approved package while SAP starts earlier flows. Preparation sends only the package path and package ID. The worker receives the deployment target after slot admission. Every submission checks the design against a fresh server response. Stop prevents prepared but queued work from being sent.

**Stop queue** also stops work in preparation. Direct API operations check for Stop before writing. The temporary page requests a final release from the initiating manager through the existing extension port before it can act. This handshake is internal and requires no further clicks. Stop closes unused preloads and reusable package pages, prevents new releases and immediately marks queued rows as stopped. The progress bar counts those rows immediately and shows how many items are still running. Pending rows show a separate reason when SAP rate limiting or an unverified ordered start stopped the queue. After release, the manager continues to check the outcome even if the operator presses Stop. It cannot undo an accepted SAP operation. Check SAP before retrying an uncertain result. A 429 reported by the runtime, design or monitoring requests also stops further submissions. On the current package page, Stop interrupts the two read-only preflight stages. If the final check fails or is stopped, the plugin can press Cancel in its own SAP confirmation only while the package, dialog, flow, profile and buttons still match. If any of these changes, check the SAP dialog manually. No cancellation is issued after submission.

Run `node tests/multi-iflow-manager/parallel-queue.mjs --slow-start` with MIM_BROWSER set to chrome, msedge or chromium to hold the first three starts through two 15-second broker heartbeat intervals. The manager keeps both reusable pages available during this wait. Stop must release both pages while the original starts are still pending. The test checks the progress value and per-row statuses before allowing SAP to finish. Heartbeats use internal extension messages only.

Hover over a completed workspace deployment's **Last result** cell to see the breakdown of **Prepare**. The manager measures four consecutive intervals using its own clock. Page access covers activation, navigation, connection and package lock wait on a temporary page. For a reused page, it shows only the remaining wait after this item enters the queue slot. Find row includes waiting for the SAP table and a unique matching version. Open controls includes the local page's initial preflight when applicable. Final check includes fresh design and runtime reads, plugin activation and release. Browser scheduling, transport and SAP work overlap, so the numbers cannot isolate server execution time. Refresh or starting a new operation clears old timings. No measurements leave the browser.

The offline package benchmark runs three batches with three flows each. It checks order, submission count, cleanup and errors and prints temporary tab counts and elapsed time. It expects a single inactive page from the overview and zero new tabs with `--current` from an open package. The fixture reports the new deployment as started immediately. Use this test to compare client overhead only.

The plugin npm test command automatically runs eleven additional checks after the main suite. `selection.mjs` verifies 24 checkbox targets and ordered reviews at three viewport sizes on 257 rows with variable wrapping. `ordered-benchmark.mjs` deploys five flows alternating between two packages, including a first deployment. It checks page reuse, ordering, stop during startup, rejected confirmation and lost readback. The latter two must prevent all dependent submissions. The simulation includes no SAP build time. `ordered-local.mjs` checks two interleaved four-item orders and a busy local page, including navigation counts, order, focus and cleanup. `parallel-queue.mjs` holds ten flows across two packages in STARTING and checks the admission limit, stop, review order, failure, changed identity and duplicate submissions. `log-inventory.mjs` checks 257 flows, request counts, a refused list, an unknown runtime and an entirely skipped selection. It counts table cell content mutations to catch redundant updates when the last result changes. `deploy-timing.mjs` compares three independent package submissions and disables the plugin during navigation. `deploy-dialog.mjs` checks immediate, delayed, lingering and removed dialogs, stale records and a lost readback. `public-queue.mjs` verifies OData concurrency, refill, CSRF reuse, request pacing, cancellation, ordered failure and HTTP 429. `package-refill.mjs` holds three starts while the next three packages load. It checks that one released slot admits only one deployment, Stop prevents queued writes and a changed version is rejected even on a prepared page. `stop-before-write.mjs` holds preflight requests open and checks that Stop prevents writes. It checks both local preflight stages, Chinese and English cancellation, a 403, runtime drift, ambiguous or changed controls, overlays, navigation and monitoring rate limits. `package-ready.mjs` measures five deployments in which an existing SAP menu becomes visible and an existing confirmation button enables without node changes. It guards against waiting for the full polling interval and checks the four preparation intervals against the displayed total.

### Repeatable read-only session benchmark

For one sample, run `npm run test:multi-iflow-manager:live` against the configured local e2e browser (CPI_URL and E2E_CDP_PORT). Leave the matching installed Manager build open on exactly one monitoring Overview for that tenant with 1–10 visible started test rows selected. The command verifies the version and selection before clicking Read log levels. It does not log in, install, select or send a change to SAP. Local Trace recovery records may be reconciled by the manager. Only aggregate measurements are printed. The same check runs on synthetic data in the offline tests.

Use the already authorized Playwright page with the unpacked extension and MF open. Select 1–10 visible STARTED test flows with no hidden selections. Reuse the page for every check in that session. The helper does not open a debugger connection or read login material. An entirely new connection may require browser approval again. Never pass browser cookies or service keys to the test.

```js
import { checkSession } from "./tests/multi-iflow-manager/session-check.mjs";
const result = await checkSession(page, { samples: 5 });
```

The helper checks the full busy/idle transition and each selected row. It returns only counts and timings. `batchMs` is the manager's rounded queue time, `uiMs` spans click to idle in the page, and `roundTripMs` also includes automation transport. Compare like measurements. Log reads use fresh SAP data and update the last-result column. No write is submitted. For package deployments, Prepare ends at the verified SAP submit control, Deploy ends at detection of the new timestamp and Start ends at observed STARTED. These are client observations that include network and scheduling time.

### Trace and restore verification

**Restore levels** shows the saved target for each selection. A missing or obsolete record is marked **No saved level**. Such an item is counted as failed and does not send a restore request. After confirmation the manager acquires the tenant lock, reads the selected records together and rejects any changed target. The monitor page also checks that its target matches the reviewed level. A definite HTTP refusal of a direct Trace request rolls back the newly created local baseline. A lost response or unconfirmed change retains it for recovery. Verify any unconfirmed result in SAP before retrying.

While TRACE is active, the log column shows the saved target or **No saved level**. A successful Trace verification or a fresh read of TRACE with a matching record confirms the baseline for that deployment. When a later **Read log levels** finds that exact original level, the manager retires the confirmed local record and shows **Back to original level**. This read does not submit a log change. An unsuccessful read, a different level or an unconfirmed submission with no observed TRACE cannot trigger cleanup. If the user chooses **Restore levels** after SAP has already returned to the target, the result says **Already … · no change**. There is no countdown, periodic polling or automatic renewal. A Trace that expires and restarts between two observations cannot be distinguished from continuous Trace.

Concurrent workspace checks can share the same pending package request. Completed or rejected requests are discarded. Each iFlow still has individual before/after runtime and log checks. The direct detail response observed on the live tenant used a localized time without milliseconds. Only the full deployment timestamp is used for the version identity check. The offline monitor benchmark exercises twelve flows with alternating INFO and ERROR levels, a 503 during overlapping checks and recovery of the successful subset. It makes no connections to a real tenant.

## Using the manager

If SAP News and Announcements opens behind the manager and blocks typing, choose **Dismiss SAP news** to close the announcement and return to search. This action does not change the news preference. Other SAP dialogs must be handled separately.

The review lists all selected IDs, including rows marked **Hidden by filters**. Check the total package count, runtime status, target version and any **Blocked** warnings. A version arrow shows the current runtime version followed by the proposed design version. **Redeploy** means the version already matches. For **Undeploy**, the UI Kit `cpihConfirm` review focuses **Cancel** and identifies the runtime version to be removed. Known ineligible items count as failed without issuing a write. After correcting a lock or saving a version, refresh before retrying. For deployed targets, hover over the runtime status or check the Deploy or Undeploy review for the deployment timestamp. The manager preserves SAP precision and leaves zone-less values as returned. Compare them in the same view. SAP Monitor may display local time.

1. In CPI Helper open Plugins or Manage plugins, activate Multi iFlow Manager and review the standard community plugin warning. On an already open editor, reload if the toolbar has not refreshed. Choose **MF** on the toolbar.
2. Verify the full host. **Refresh** loads a new inventory, reading runtime data in parallel with the catalog and up to five packages at a time. Click a row or use its checkbox. **Reset filters** shows the full list without dropping selections. Rows are reused within one inventory. Lists above 60 rows use the actual heights of wrapping rows so a long scroll preserves the checkbox position. Search matches name, ID, package and status. The header checkbox changes the filtered rows. **Selected only** shows selected members within the current filters. The footer counts hidden selections. If you have both visible and hidden selections, **Deselect hidden** keeps only the visible selections in their original order. This leaves saved groups unchanged.
3. Choose **Save as group** to store the selection. Choosing a saved group resets the search, package and status filters and selects its members. The first selected row is brought into view. Choosing a group and running a batch leave **Selected only** as you set it. By default, other iFlows remain visible so you can add members directly. Choose **Replace members** to save changes. Excluding missing members changes the selection until you save it. Rename and Delete affect only the local group.
4. **Read log levels** checks selected started iFlows on demand. Known non-running flows show **Skipped** with the status from the inventory. Refresh the inventory first if deployment status may have changed. An unknown runtime or denied request still counts as a failure. Only changed table cells are updated. The time under each level is the last monitor read. Read again after Trace expires. **Enable Trace** records the previous level before changing it. **Restore levels** works only for a matching deployment with a local baseline. An existing TRACE does not create a baseline. The extension cannot track changes made by other users between reads.
5. Confirm the exact host, runtime, package IDs, iFlow IDs and applicable versions. The default queue overlaps independent deployments. For dependent flows, select **Deploy in the listed order**. A failed, skipped or unconfirmed item stops later submissions in that mode. Use **Cancel** or Esc in the inline review to return without submitting. **Stop queue** skips pending items and waits for active operations. **Issues only** filters the latest batch to failed, unconfirmed and stopped items. Read-only skips are excluded. It does not change the selection. Closing the browser does not cancel work already submitted to SAP. For **Unconfirmed**, check the monitor before retrying. The plugin does not roll back completed operations.
6. Stored locally per browser profile and origin are group names, member IDs and restoration records (iFlow ID, package ID, deployment version, deployment timestamp and level). They are shared by users of the same profile and origin. No session token or interface content is persisted. Normal plugin activation uses CPI Helper's existing sync setting.

## Live BTP acceptance checklist

Use authorized, disposable iFlows in at least two packages on a non-production Cloud Foundry tenant. Prepare an account with limited permissions and capture the initial runtime versions and levels separately. Use test data suitable for Trace. The checklist is reusable for each environment. Record results separately for the public OData and SAP package deployment paths. Keep the manager open and confirm no helper tab takes focus.

- [ ] In installed Chrome and Edge load the unpacked extension, verify no extension load errors, check the standard activation warning, both toolbars, light and dark mode, small windows, keyboard focus and deactivation. Recheck existing plugins and the default toolbar.
- [ ] Verify session-based access to the Integration Content service root, OData JSON, CSRF handling and continuation links. Compare visible packages, IDs, versions, drafts, status and missing deployments against Design and Manage Integration Content. Verify a partial read never reports unknown runtime as undeployed.
- [ ] Select across packages and filters. Save overlapping groups, rename and replace members, reload, open another tab, delete one group, check missing members and a second tenant. Check local storage without sharing any identifiers externally.
- [ ] Read levels for a mixture of started and inactive flows. Check individual results and the skipped count. Search for a subset, deselect hidden rows, reset filters and verify the exact scope. Confirm that read failures clear the previous level.
- [ ] Confirm hidden selections appear in the review. Cancel once and verify no change. Test one deployment first. Verify HTTP 202, task ID, build result and actual runtime version and status. Repeat on a mixed-success batch. Test Stop queue, changed designs and a second tab.
- [ ] Verify undeployment affects only runtime content. Confirm disappearance in the monitor, verify design artifacts remain and redeploy the original versions.
- [ ] Check the English Manage Integration Content route, inactive tab cleanup, actual ID label, Log Level accessibility markup and SAP confirmation behavior. Compare two different baseline levels, already-active Trace and read-only access. Confirm every change independently after reload and test automatic Trace expiry. Restore after reopening. Test a changed deployment, external level change and missing baseline. Treat any markup mismatch as an integration gap.
- [ ] Exercise 401/403, denied CSRF, session redirects, connection loss, failed builds, missing task status and throttling where safely reproducible. Confirm no false success, secret logging or unrequested retries. Verify requests stay on the approved tenant and that the extension adds no external data flow.
- [ ] Restore initial state, remove test groups, disable the plugin and run the existing read-only smoke checks per tests/e2e/README.md. Record browser builds, runtime, anonymized results and redacted screenshots. Before upstream submission, confirm author contact metadata, link an issue, provide the required screenshots, data flow statement and security checklist.
