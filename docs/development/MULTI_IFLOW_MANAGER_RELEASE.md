# Multi iFlow Manager 0.3.39 · upstream review notes

### 0.3.39 · 输入与合装验证

原 Edge 加载本地合装源码。Manager 搜索 266 → 1 → 266，选中数 0 → 1 → 1。选词时不重绘表格，组名输入的确认键不会误提交。未发起作业。 四浏览器模拟环境分别复测独立包及合装包，覆盖输入法组合事件与键码 229。下方早期版本的实测保留原适用范围。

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

## 2026-12-18 · Deployment Diff 联合复查

Manager 0.3.33 与 Diff 0.5.7 在真实 Edge 合装扩展中复测。独立实验 F 1.0.5 原先无部署、无日志级别，设计 10 份 src 核验通过。Computer Use 确认仅部署该流，准备 10.39 秒，提交 1.91 秒，启动 6.31 秒，共 18.61 秒。独立回读身份、版本和 STARTED，界面读取 INFO 用时 0.46 秒。Deployment Diff 首次和两次 Recheck 均为 0 source changes 与 0 to review，复查耗时 1414、1357 毫秒。另行验证返回的 ZIP、JAR 的 CRC 与清单标识，ZIP 10/10 一致，JAR 9/10 逐字节一致，仅 parameters.prop 一条 29 字符注释不同，非注释行一致。原始视图保留该项及清单修改。仅撤销本次部署，3.30 秒，独立查询 404，设计 1.0.5 及 10 项源码未变。见 edge-joint-057.json。

## 2026-12-18 · 原 Edge 联合部署复查

Manager 0.3.33 与 Diff 0.5.6 合装。只选择实验 F，1.0.5，操作前未部署，单项返回 SAP Not Found 404，无运行日志级别。Computer Use 核对弹窗只含一项后部署，准备 11.74 s，提交 2.13 s，启动 6.26 s，总计 20.14 s。独立回读身份及 STARTED 1.0.5，通过插件读取 INFO 用时 0.48 s。未发消息，未改设计或配置。

在同一会话打开 Deployment Diff，手选包和 F。24 项中 Runtime only 11、Design only 2、Modified 2、Unchanged 9，Limited preview 1。首次和三次 Recheck 均为 0 Source、0 Review，点击至摘要分别为 1416、1382、1403 ms，中位 1403 ms。独立解压 JAR 和 ZIP，校验 CRC、身份和版本。设计 src/ 下 10 份文件中流程、参数定义、2 XSD、Mapping、XSLT 和 3 Groovy 在运行包内逐字节相同，parameters.prop 非注释有效行相同。此处只验零变更，不推断各类编辑后的正确性。

Manager 确认只撤销这一份运行部署，3.42 s。单项再次返回 SAP Not Found 404。再次下载设计 ZIP，1.0.5、身份、CRC 及 10 份 src/ 文件逐字节复核通过。原列表已恢复。脱敏数据见 edge-joint-f.json。合装 Manager 在 Chrome、Edge、Chromium 各 64 项及后置专项通过，Firefox 专项通过。

## 2026-12-18 · Manager 0.3.33 停止队列与刷新恢复

原 Edge 合装版，Computer Use 操作原生界面与确认框，Playwright 在同一页精确选择和计时。仅选实验 F，设计 1.0.5，单项运行查询 404，无日志级别。点击确认后 307 ms 已观察到临时标签，立即点 Stop queue。到停止结果可见 117 ms，单样本包含浏览器点击等待。1 stopped，0 succeeded、0 failed、0 unconfirmed。临时标签已关闭。立即和稍后复查仍为 404。另一次部署在启动期安排停止，最终 20.60 s 到 STARTED，准备 12.53 s、提交至检测 1.55 s、启动核实 6.52 s。未独立保留停止按钮点击时刻，该项只确认部署结果，不作为精确停止时序的通过凭据。

新部署读取 INFO。启用 Trace 1.54 s，核实 TRACE 后刷新整个 CPI 页面。重新进入 Manager 选择同一实验，再读仍为 TRACE，界面显示 Restore to INFO。确认只恢复此项后 1.51 s 完成，再次 Read log levels 为 INFO。以上均为面板单次计时。未触发消息。最后仅撤销该次运行部署，观察 STOPPING 后 404。八份实验运行查询均为 404，F 的 8 份原始源文件逐字节一致。已返回包列表。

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

## 当前候选与操作提示 · 2026-12-17

**Multi iFlow Manager 0.3.33** · 未确认的 Trace 可能延迟生效。Restore 若仍读到原级别，保留原记录并显示 Unconfirmed。请在 Monitor 复核，待出现 TRACE 再恢复。已确认且自然过期的 Trace 仍可正常清理。inventory 通过显式标记区分运行集合和名为 Runtime 的包。原 Edge 实验流两次部署 31.57 / 29.43 秒，复查 STARTED，INFO → TRACE → INFO，运行时撤销 2.98 / 3.21 秒，最终单项 404。草稿拦截通过。真实多包并发、跨权限和延迟落地待验。

下列旧版记录保留各自的验证范围。

The 0.3.32 Edge trial verified first deployment, INFO, temporary Trace, restore and runtime removal on an isolated flow. The final CSS contrast adjustment was checked on packaged synthetic tenants. The deployment warning reached 11.41:1 in the packaged dark theme test. The local preflight reports six outstanding items including the inactive listener and manifest. The new OData namespace literal identifies XML and makes no network request. The worker and workflows still need maintainer review. No upstream submission or author attestation.

Local draft for discussion. No issue, PR, release or store submission has been sent. The prototype predates upstream discussion. The [contribution rules](../readme/contributing.md) require maintainer feedback before submitting a new plugin.

## Feature request draft

**Title**

Multi iFlow Manager for cross-package deployment and Trace

**Problem**

Testing a change across several packages takes repeated navigation. An operator can miss an iFlow, accidentally deploy an older selection, or forget a flow's previous logging level.

**Proposed solution**

An opt-in toolbar action shows design versions, runtime versions and per-item results. Operators can save groups, review the tenant and all targets including hidden selections, then deploy, undeploy runtime instances, enable Trace or restore the original levels. Independent deployments share three client-side slots. Operators can enforce selection order for dependencies. Verification distinguishes accepted, started, rejected and uncertain operations. A lost response never triggers an automatic write retry. Stop cancels queued and preparing items. Temporary pages require a final internal release from the manager. Already released operations are still checked.

**Alternatives considered**

Use public OData when the tenant exposes the required design and runtime capabilities. The tested Integration Suite China browser session lacks the public design entity set. In that shell, the prototype uses the standard package row and the SAP confirmation dialog. It reuses an eligible current package page. For other packages it opens temporary inactive pages in the same window. A service key would require separate provisioning and would change the identity making the request.

**Decision requested**

Please review the use of a Manifest V3 background component to route approved work to temporary pages. One connection listener must be registered at worker startup. Tab and settings listeners are installed for active jobs only. It checks activation before opening a page, pairs the initiating port with a specific tab and origin, and releases it on completion, disconnect or deactivation. It makes no network calls. The current PR checker reports the background change. The prototype adds no permissions, host patterns, web-accessible resources, new dependencies or main-world scripts.

The former shared manifest triggered an Edge warning. Worker-only installation failed on Firefox 155. The proposed build generates a Chromium ZIP for Chrome and Edge and an event-page ZIP for Firefox. Both reference the same source. The build uses the existing JSZip library and includes the declared license file. The CI jobs check the artifacts and store routing before publication. Please review the workflow change alongside the manifest. No checker or override behavior was changed.

**Data flow**

The plugin sends requests only to the tenant open in the browser. It uses the existing user login. Groups and pre-Trace recovery records stay in extension local storage, keyed by the full origin. Users sharing a browser profile on the same origin can see the same local records. The plugin stores no credentials, tokens or message payloads. Enabling Trace can cause SAP to record sensitive content in the tenant.

## Evidence for reviewers

**0.3.31** adds runtime 404 validation and HTTP 408 uncertainty. The signed-in Edge test confirmed the version in the dialog, 259 visible designs in 28 packages, refresh, reopening and the manual Selected only filter. This was read-only. It does not establish deployment or Trace acceptance. See the current quality report for release hashes. The earlier results below describe previous snapshots. No author attestations are implied.

- Live Cloud Foundry, Edge, Chinese UI. In 0.3.18, three independent packages reached STARTING concurrently, then all three flows reached STARTED. Two returned to their original running version and log level. The third returned to its original undeployed state. In 0.3.19, Stop during package loading preserved the prior deployment. Stop after SAP reported STARTING continued verification to STARTED. In 0.3.20 a current-page redeployment reached STARTED. A separate stop while SAP showed its confirmation dismissed the dialog and preserved the deployment timestamp and log level. In 0.3.21 two ordered deployments completed despite the loss of the external UI automation connection. In 0.3.22 stopping during page load preserved both timestamps. Stopping during startup immediately marked the other row stopped, then verified the first flow and both log levels. In 0.3.23 two flows in separate packages reached STARTING concurrently and both finished STARTED with their original log levels. In 0.3.24 both ordered redeployments completed in 34.08 s and retained version, STARTED and INFO. With 0.3.25 the original Edge profile showed no background.scripts warning after reload and parallel deployment. Both samples reached STARTING together and finished STARTED in 26.50 s. Refresh confirmed new deployment timestamps, original versions and log levels. A tooltip breaks preparation time into four intervals. Public design deployment, multiple tenants, restricted accounts and real fourth-package refill remain open.
- With 0.3.30 the two ZIPs each contain 119 files. Chrome, Edge and Chromium each passed 57 main cases and 11 additional scripts after unpacking the Chromium build. The Firefox build passed installation and the narrower simulated tenant checks with no new diagnostics over the baseline. The official npm test passed. See [reproduction commands](MULTI_IFLOW_MANAGER.md) for unpacking and verification. Local builds are unsigned. No store submission has been made.
- Local synthetic screenshots in `test-results/mim` use the browser prefix followed by `-before.png`, `-activation.png`, `-toolbar.png`, `-light.png`, `-dark.png`, `-compact.png`, `-deploy-review.png`, `-scope.png`, `-scope-dark.png`, `-trace.png`, `-partial.png` and `-queue.png`. Review and attach only synthetic screenshots when authorized.

Runtime entries missing from a list are labelled Not listed. An individual read revealing a previously hidden deployment stops submission. Workflow and store inputs select only the exact browser builds for this version. Tests cover malformed local groups, selection order changes and sign-in pages before and after submission in a background tab. The 0.3.30 mock inventory stops on 401, 429 or HTML session pages and recovers on refresh. The public deployment queue stops pending submissions for both statuses. The installed build on the original Edge profile could not be verified for 0.3.30. An isolated index preflight with the repository rule functions reports five open items including the disabled-state background listener and manifest change. No override was used.

## Before any upstream PR

1. Obtain a real issue link and feedback on scope, background registration and browser packaging. Recheck the proposed diff with the upstream checker. The current background finding is open.
2. Include the plugin, registration, packaging changes, tests, public documentation and changelog. Keep project handoff files and tenant details private. Check both ZIPs with `npm run test:extension-packages`.
3. Re-run the selected packaging format on the target browsers. Verify extension diagnostics, real tenant outcomes and restoration. Record any unsupported platforms or remaining gaps.
4. Complete the [PR template](../../.github/pull_request_template.md) against dev. The author must personally verify the review, testing and license attestations. No overrides or approvals are assumed.
