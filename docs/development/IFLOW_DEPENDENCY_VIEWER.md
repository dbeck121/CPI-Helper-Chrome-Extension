# iFlow Dependency Viewer

## 快速上手 · 0.4.13

使用中文等输入法搜索时，选好候选词后才更新结果。Esc 先交给输入法处理，完成输入后再按 Esc 清空搜索。

Chrome、Edge 和 Firefox 共用 `CPI-Helper-iFlow-Dependency-Viewer-0.4.13.zip`。解压独立运行包，在 Chrome 或 Edge 加载含 manifest.json 的目录，在 Firefox 临时加载该文件。已装合装版时直接在 **Manage plugins** 启用本插件，避免同时运行两个 CPI Helper 副本。

1. 点浮动工具栏的 **⇄**，选择 **Scan tenant**。目录出现后按名称、技术 ID 或包名搜索并选中起点。面板打开时不会自动扫描。
2. 改动服务前，用 **Upstream** 和 **All levels** 查看可能受影响的调用方。在 **Resources** 查地址、队列或脚本集合。JMS 同队列仅表示潜在关联，动态地址和歧义目标需另行确认。
3. 先看覆盖率。取消后保留当前面板，用 **Resume** 继续未完成项，用 **Retry failed** 补读临时失败项。关闭面板会丢弃结果。覆盖不完整时，空列表不能证明没有依赖。

以下实测按日期和当时版本保留。安装时请使用上方列出的包。

### 0.4.13 · 输入与合装验证

原 Edge 加载本地合装源码。Dependency 首轮 19.0 秒读到 252/266，14 条失败，251 条已知关系。定向补读 2.4 秒，最终 266/266、0 错误、269 条关系。界面总计 21.5 秒，分段值分别舍入。按实验流筛选和 Esc 返回列表通过。 四浏览器模拟环境分别复测独立包及合装包，覆盖输入法组合事件与键码 229。下方早期版本的实测保留原适用范围。

### 2026-12-19 · Dependency 0.4.12 部分失败复核

原 Edge 合装版另一次 Scan tenant 在 19.9 秒内读到 259/266 份设计，暂有 259 条关联。打开 Inspect read errors，面板显示 7 项 SAP read failed (HTTP 500)。手动点击一次 Retry failed，1.7 秒后恢复 7 项，最终 266/266、269 条关联、0 个读取错误。面板累计 21.6 秒，不含人工停留时间。覆盖不完整时不能把当前关联数当作最终影响范围。未独立抓包，无法判断服务端根因，也不能把早先其他批次的读取错误都归为 500。见 edge-preview-0417.json 的 dependencyRepeat。

### 0.4.12 · SAP 公告与键盘操作

打开插件时如果看到 SAP News and Announcements，请先关闭公告，再点击工具栏入口。插件会保留公告偏好，等待时不会发起业务请求。原 Edge 的独立包与合装版均已确认焦点进入面板。合装初读 263 份，独立初读 258 份，分别重试失败项后均为 266 份、269 条关联。见 edge-single-0510.json。

独立构建请在仓库根目录运行 `npm ci`、`npm test` 和 `npm run build:iflow-dependency-viewer`，运行包输出至 `dist/`。联合验收另见候选目录中的 `CPI_HELPER_QUALITY_ACCEPTANCE.md`。

### 2026-12-18 · Dependency 0.4.11 补读后返回原列表

在 Inspect read errors 中点击流名称查看详情。补读后用 ← Back 返回先前的对象和筛选。若搜索仅匹配已修复的条目，页面显示搜索外仍有多少项。点击 Clear result search 清除结果搜索并聚焦输入框，保留左侧目录筛选。错误全部解决后不再应用已隐藏的错误筛选。Rescan 会重读目录并重置返回路径。

原 Edge 本地解压版，Computer Use 在实验 I 的查看页扫描。首轮 18.5 秒读到 252/266 份，244 条部分关联、14 条 HTTP 500。进入首条错误设计详情，单条补读 352 ms 后读到 253 份，247 条部分关联。点返回后确认原实验 I 和 Review，逐行在内存中比对其余 13 个目标和顺序均相同。批量补读 2.8 秒，最终 266 份、269 条关联、0 个错误。插件累计计时 21.6 秒，不含人工操作间隔。仅记录界面结果，未独立抓包，HTTP 500 的服务端原因未知。Edge 辅助功能接口报告焦点在地址栏，未输入标识。原开关已恢复，未写 SAP。见 edge-dep-0411.json。

本地在旧版 Edge 模拟中复现补读后 ← Back 消失。原因是图重建时重置了浏览记录。现在将最多 100 条记录绑定到本次目录，保留目录对象和资源键，避免持有旧图的资源引用。Chrome、Edge、Chromium、Firefox 源码及解包每组分别通过 86、86、86、84 项，共 342 项。覆盖筛选结果为空、清除搜索、焦点、两次单条请求的技术 ID 及次数、重扫后重置路径。检查 msedge-review-filtered.png。Edge 模拟 130 份设计含界面扫描单次 222 ms。输入和清除搜索仅为隔离浏览器验证。

### 2026-12-18 · Dependency 0.4.10 从错误列表单条补读

Inspect read errors 展开后，在临时失败的对应行点 Retry this design，只补读这一份。原来必须先切换到该设计才能重试。现在操作目标与分析对象分别传递，保留当前 iFlow、分析页、有效筛选和搜索。顶部 Retry failed 仍可一次补读剩余临时错误。权限不足、身份不明、未读项不提供这项操作。遇到限流或会话失效，列表与顶部同时撤下重试入口。仅刷新设计读取结果，运行状态沿用首次扫描，完整刷新请选择 Rescan。

原 Edge 重新加载合装工作区，在实验 D 查看页启动扫描。一次界面实测 19.4 秒读取 256/266，254 条部分关联，10 项 HTTP 500。在错误列表补读另一份设计，657 ms 后读到 257 份、255 条关联，逐行核对其余九行不变。再点击批量补读，用时 2.1 秒，合计 22.1 秒取得 266 份、269 条关联，0 个读取错误。保留 D，恢复 Manager、Diff 启用及其他开关关闭。本次未改 SAP，edge-dep-0410.json 为界面记录。HTTP 500 服务端根因未知，未独立抓包。

本地在 tests/iflow-dependency-viewer/check.mjs 复现旧版两个错误行均无操作入口。新增回归验证请求的技术 ID 和次数，单条恢复、HTTP 403、取消、HTTP 429、目录复核限流和重建依赖图。Chrome、Edge、Chromium、Firefox 源码及解包分别 85、85、85、83 项，每组共 338 项通过。Edge 模拟 130 份设计含界面扫描单次 238 ms。检查 msedge-review-retry.png 的错误行、筛选框和操作区。权限切换、取消和限流为模拟测试。

### 2026-12-18 · Dependency 0.4.9 错误汇总与补读

选择 Inspect read errors 查看本次全扫描的错误分类和数量。Retry failed 仅补读临时失败。登录失效或目录复核触发限流时停止后续读取，解决原因后用 Rescan 更新整份清单。未完整读取时，关联数只代表已找到的关系。

原 Edge 加载合装扩展，四入口各一个。首次 19.8 秒读到 251/266、254 条关联。错误汇总显示 15 × HTTP 500。点击一次 Retry failed，2.8 秒补齐 15 份，累计 22.6 秒读全 266 份、269 条关联。恢复 Manager 和 Diff 开启，其余关闭。本次无 SAP 写入。edge-dep-049.json 记录界面读数，未抓包，HTTP 500 根因待查。

模拟 404 与 500 并存后复核包目录返回 429。旧版停止请求却仍提示重试。listingCheck 现同步撤下提示、清除回调并更新详情。保持失败记录和检查入口，额外请求为零。explorer 每轮仅构建一次错误列表和计数，翻页与搜索复用。Chrome、Edge、Chromium、Firefox 源码与解包各 83、83、83、81 项，每组 330 项通过。Edge 模拟 130 份设计含 UI 扫描 241 ms。未在真实租户人为制造限流。

### 2026-12-18 · Dependency 0.4.8 覆盖范围与重定向

读取不全时，Link count unknown 表示无法计数，links found so far 只统计已发现的部分。临时失败用 Retry failed 仅补读失败项。会话跳转时检查登录后重新全扫。

原 Edge 解压合装版，首次修复后 257/266，手动补读 9 项达 266/266。复查截图发现零关联措辞有误，调整后重载复测，Computer Use 点击 Scan tenant。19.7 秒读到 259/266，7 次 HTTP 500，显示已发现 253 条。重试 7 项用时 1.2 秒，265/266，已发现 268 条。最后重试 1 项用时 865 ms，266/266、269 条，累计 21.7 秒。目录请求保持 34 次。实验 I 显示 2 条缺失地址与 1 条歧义，符合独立设计 XML。500 的服务端原因未确定。见 edge-dep-048.json 和 edge-dep-048-final.json。

隔离浏览器中，0.4.7 遇到跳转仍发出 8 次读取。0.4.8 对 opaqueredirect 停止派发，首批最多 5 次，不读取跳转地址。目录和设计 302、手动重试 307、恢复扫描与部分计数均通过。Chrome、Edge、Chromium、Firefox 源码及独立包各 82、82、82、80 项，每组 326 项。未在真实租户注入跳转。
## 2026-12-18 · 真实多入站与失败补读

原 Edge，0.4.7 合装版。Computer Use 点击 Scan tenant，首轮 19.2 秒，258/266、261 条关联，8 个 HTTP 500。手动 Retry failed 后仅新增 8 次工作区读取，7 成功、1 个 500，1.6 秒。再点一次仅补读 1 项，303 ms。最后 266/266、269 条关联，界面累计 21.1 秒，不含等待用户操作的时间。未判定 SAP 500 的服务端原因，保留部分覆盖提示与手动重试。

选中实验 I 打开 Review。独立解析 I 与 F 的已保存设计 XML，I 有三条入站，其中两条未填写地址，一条与 F 相同。界面显示两条 Missing address 和一条 Ambiguous target。匹配仅说明设计层歧义，两份流均未部署。已关闭面板并恢复开关。详见 edge-dep-058.json。

## 2026-12-18 · 与 Diff 0.5.8 联合复核

四款同时启用，每个入口各一，逐一打开各一个弹窗，Esc 后均无残留。关闭 Dependency，设置面板关闭后其余三个入口正常。已恢复 Manager 和 Diff 启用、其余关闭。见 edge-joint-058.json。

候选目录为 `dist/local-candidates/manager-0.3.33_diff-0.5.8_dependency-0.4.7_layout-0.4.8`。Diff 通用包 SHA-256 为 6981155ee5119a2d1cf048fcafe34ae91bf4abf5ce104cbc4471c9619abc8697。合装 Chromium 为 6ba090b639feeb701867044f55eb72988e682ea3d5cadcc23355ea1609265804，Firefox 为 495513e4c0d7bbfff398985e3f5e6fc157f4ab5d664710f9f591d2c0392818f0。旧版记录只适用于对应构建。真实验收使用原 Edge 的解压开发目录。Neo、受限账号和其他 SAP 编辑器构建未验收。任意历史正文仍受原有限制。作者本人确认和上游审核待办。

## 2026-12-18 · Dependency 0.4.7 重试后保留分析位置

**操作与实现**　浏览关联后点击 Retry failed、Retry this design 或 Resume，沿用同一目录中的对象身份，保留当前页签、搜索、方向和筛选。重建图后恢复浏览位置，不沿用旧结果。最后一项恢复后解除失效的错误和未读筛选。续读时主动另选起点优先。Rescan 重新获取清单。原先重试只记住 ID 和包名，用户需要重新进入 Impact 并重选方向与过滤条件。

**原 Edge 实测**　Computer Use 重载本地合装扩展，打开插件并触发读取。首轮 256/265，9 次 HTTP 500，257 条关联，19.2 秒。选定 Impact、下游、其他包，填入当前项名称。手动重试后 Configure 响应由 265 到 274，9 项全恢复，1.7 秒，面板累计 20.9 秒。Playwright 核对选中页签、标题、查询及两个选项均保持一致。Computer Use 复核下拉框。最终 265/265，269 条关联。关闭并停用后返回原列表，Manager 和 Diff 各一个入口。无 SAP 写入。

**错误边界**　之前 0.4.6 同一会话首轮 8 次 HTTP 500，手动重读 8 项后还有 1 项失败，单独再读后恢复，累计 20.6 秒。两轮首扫 500 均无 Retry-After，分散出现，失败响应首字节中位数为 176 和 184 ms，成功为 259 和 276 ms。错误流已取消，未取得正文，不能判定服务端根因或推断并发上限。未自动重试。计时不含人工等待和最终绘制，单次观测不主张网络提速。脱敏记录见 edge-dependency-retry.json。

**本地和模拟验收**　四工作树 npm test 七阶段通过，合装四浏览器通过。Dependency 源码和解包版各跑一轮，Chrome、Edge、Chromium 各 79，Firefox 77，每轮 314 项通过。保留 Firefox 字体和 markdownit 三条上游诊断。真实受限角色未验证。其他插件功能未修改，写入操作的证据来自先前对应版本。

**当时的候选目录**　dist/local-candidates/manager-0.3.33_diff-0.5.6_dependency-0.4.7_layout-0.4.4。Dependency 独立包 SHA-256 为 33d147447df5b8d38bce4b3fc0b674fe68237dd9898064a6f16727faf6503376。合装 Chromium 为 f3a2419a4c3e077210f96350a16debf90767083ac1fc1776168fe1976018f0f0，Firefox 为 5e68fed5c6659718d27510cbc9035ab222002650b44134ab7666fb6c708e113d。下文各目录和哈希仅适用于对应历史版本。

## 2026-12-18 · Dependency 0.4.6 窄屏依赖图

**问题与操作**　650 px 模拟窗口中，上游和下游原先被截断。固定三列需要 804 px。现在图形区域达到 598 px 即可完整显示三列，最小卡宽 154 px。保留字号，缩小间隔，按列更新位置并重绘连线，卡片与焦点保持不变。宽度不足可用箭头逐列查看，Center 返回当前项，List 查看完整关系。未改变扫描方式、依赖推断或权限。

**真实 Edge**　Computer Use 重载合装源码并通过 Plugins 启用，点 Scan tenant 得到 257/265、8 项读取错误、262 条关系，19.3 秒。点 Retry failed 恢复 8 项，新增 8 个工作区响应，1.4 秒，累计显示 20.6 秒，最终 265/265，269 条关系。全程 8 条错误级诊断，未确认服务端原因。临时调整插件窗口宽度核对真实三列图，图形区域依次为 598、508、268、598、1138 px。598 px 时无水平溢出，窄于此值能平移，恢复后卡宽 196 px。三张原卡片均保持挂载，卡片高度无溢出，两条连线始终存在。调整期间工作区响应数保持 307。已还原窗口、关闭并停用，回到原列表。见 edge-dependency-map.json。未修改 SAP 资源，关系推断不证明运行投递。

**浏览器模拟**　源码和 ZIP 解包各跑一轮，Chrome、Edge、Chromium 每轮各 77 项，Firefox 每轮 75 项。每轮 306 项通过，保留 Firefox 三条上游诊断。新增 650 px 三列宽度、连线范围和 410 px 平移复核。四树官方七阶段和合装四浏览器通过。Manager 专项和 Diff 真实部署复核使用前一合装版，本次仅更新 Dependency。

**当时的候选目录**　dist/local-candidates/manager-0.3.33_diff-0.5.6_dependency-0.4.6_layout-0.4.4。Dependency ZIP SHA-256 为 ffe2232c30873913d78a80b9e9abe41cc1aa076bc214442a1fc0b5bcaffe701f。合装 Chromium 为 d3555db76e3359ca53670db1092aead04d5b0c8d8185dd92a882ff324c7eab5d，Firefox 为 9b530ce80568f444a5fb6ffb422e5a9c4eb3bcde8803d65aa76ffeb66f93081e。后文候选路径和哈希仅适用于对应历史构建。

## 2026-12-19 · 连续续读和失败恢复

可多次取消再继续。Resume 只补未完成项。若有临时错误，选择 Inspect read errors，再用 Retry this design 单独核对一项或 Retry failed 批量处理剩余项。两者沿用原部署清单。需要最新状态时用 Rescan。

原 Edge 合装 0.4.12 两次中断后分别显示还剩 245 和 233 份。续读后 260/266，6 项 HTTP 500。先单独恢复 1 份，再批量补齐 5 份，累计 22.4 秒。266 份设计各成功一次，269 条静态关联。计时不含暂停和最后绘图。脱敏请求编号见联合验收附件。

## 2026-12-18 · Dependency 0.4.5 中断续读实测

原 Edge 登录会话加载合装源码，Computer Use 启动扫描、继续和重试，Playwright 在相同标签取消并统计。设计读取期间点 Cancel，134 成功、4 项 HTTP 500、5 个请求没有响应状态。点 Resume · 127 后只派发 127 次 Configure，没有重读已完成的 138 项。目录和运行清单相关请求计数仍为 35。此时 253/265，258 条关系。点 Retry failed · 12，恢复 11 项。再次只重试余下 1 项，最终 265/265，269 条关联，无未读项。全程 283 次设计请求，265 次 200、13 次 500、5 次中断未获状态。关闭面板并恢复原停用状态，回到包列表，Manager、Diff 各 1 个入口。没有业务写入。

面板累计计时排除人工等待和最后的绘图，取消前 10.8 s，续读 8.3 s，重试 2.4 s 及 643 ms，合计显示 22.2 s。相对取消后从头扫 265 份，续读阶段少发 138 次设计请求，减少 52.1%。原目录、部署状态及已解析设计取自首轮，与后来读到的设计不构成同一时刻的快照。要看最新状态请点 Rescan。

**并发取舍**　同一会话对照，原五路首扫 18.9 s 有 21 次 500。同包完全错开后 19.3 s 仍有 15 次。三路首扫 28.2 s 有 7 次。两路续读 209 份用时 31.1 s，五路续读 127 份用时 8.3 s。各轮样本与服务器负荷不同，无法据此推定服务端根因或固定速度提升。首扫和续读保持五路，手动重试最多两路。无自动重试。

**操作手册**　目录与运行清单读取完成后，在读取设计时选 Cancel。Resume 旁显示未读数量，只读取尚未完成的设计。原有访问拒绝和临时失败都会保留。恢复完成后，可用 Retry failed 或 Retry this design 单独重试临时失败。关闭窗口会丢弃此次结果。目录中断、运行清单不可用或会话失效时请处理提示后 Rescan。累计耗时不含暂停等待。

**实现与回归**　scan 按 design 和 failed 判定未读项。run 仅在同一面板保留已解析结果，并重新构造关系图。批量响应后在 80 ms 节流窗口末尾补刷进度，结束时清除定时器。tests/iflow-dependency-viewer/check.mjs 复现混合成功、403、500、取消恢复、429 停发与中断重试。Chrome、Edge、Chromium 各 77，Firefox 75，共 306 项通过。Firefox 保留 3 条上游基线诊断。Chrome 测试进程中的合成百万 JMS 配对索引、遍历、影响及跨包末页共 5.5 ms，未包含网络、构造数据及 DOM。

## 2026-12-18 · 跨包 JMS 双向核对

原 Edge 的合装源码。通过 SAP 原生编辑器在两个隔离包各新建一份仅设计实验，保存为 1.0.1。G 从 End Event 连接 JMS Receiver，H 从 JMS Sender 连接 Start Event。两份均未部署。独立读取两份 ZIP，核对清单技术身份、不同包、messageFlow 两端、QueueName_outbound 与 QueueName_inbound 和相同的实验队列名。未创建队列，未进行消息投递。

Computer Use 启用 Dependency 0.4.4，点击 Scan tenant。单次初扫 19.1 秒，257 / 265 份设计，8 项读取错误。仅点 Retry failed 复读 8 项，1.7 秒全恢复，265 / 265，269 条设计关联。部署清单沿用首轮。两次耗时均为面板计时，不含人工等待。未核对这次 8 项的具体 HTTP 状态。

Map 显示 G 入 0 出 1、H 入 1 出 0，唯一 Possible consumer，队列名匹配。H 的上游与 G 的下游均为 Possible via JMS、1 hop。G 的下游筛选中 Possible via JMS 和 Other packages 命中，Static references 和 Started only 均未命中。以上只证明设计关联。已关闭面板并恢复原停用状态，其余插件入口保留。实验 A 至 H 均通过独立运行单项查询确认 404。保留设计、隔离包及版本历史。

## 2026-12-18 · 原 Edge 跨包抽样

**Dependency 0.4.4 · 跨包抽样**　原 Edge 本地合装版同时显示四个入口。Computer Use 打开插件和启动扫描，Playwright 配合筛选及独立回读。首扫 17.8 秒，251/259、262 条关系。检查失败项均为 HTTP 500，仅重试 8 项，1.9 秒后 259/259、268 条关系。未改权限、没有自动重试。首次错误的服务器根因未知。

在 Filter iFlows 选择 Cross-package links，显示 188/259。List 依次查看前 60 行中第 1、9、17、25、33、41、49、57 项，按显示的两端技术包名不同选样。另读目录中 8 个包，核对包、实体类型和技术 ID，下载 13 个不同设计 ZIP 并在内存核对 CRC、Bundle-SymbolicName 及唯一 iflw。逐边解析 messageFlow 和扩展属性。5 条 ProcessDirect 两端的 Receiver、Sender 与静态地址均匹配。6 条 Script Collection 的 scriptBundleId 和目标集合 ID 均匹配。合计 11/11，未推算全租户正确率。

Resources 选择全扫描范围，搜索 JMS 并仅计 JMS 类型，13 项中 8 项两端均有成员且各自为同一 iFlow，另 5 项只读到单侧。当前快照未提供跨流 JMS 正样本，未验证运行投递。最终关闭插件、清空本次内存核对缓存，恢复 Dependency 原停用状态。

## 2026-12-17 · 原 Edge 追加验证

**Dependency 0.4.4**　原 Edge 首扫 17.8 秒，251/259、251 条关系。只重试失败的 8 条，1.6 秒后 259/259、268 条关系。按技术 ID 排序抽取三类各 3 条，另取 12 份设计 ZIP，在内存校验 CRC、主清单与唯一流程定义。解析 messageFlow 的方向及字段，5 个端点直接匹配，7 个占位符另查 Configure 值。核对 3 个脚本引用的 scriptBundleId。List 的来源、目标、地址和箭头 9/9 一致。3 条 ProcessDirect 同包，3 条 JMS 均是同流队列且标记可能投递，3 条为 Script Collection。未覆盖全部关联、跨流 JMS 或实际投递。复原插件原停用状态。

## 历史候选与操作提示 · 2026-12-17

**iFlow Dependency Viewer 0.4.4** · readDesign 在检查参数名之前收集敏感类型的当前值和默认值，含 pwd 的键也受保护。流取消失败保留原 HTTP 状态。遇 Partial scan 请先查看 Read errors，再点 Retry failed。原 Edge 首扫 246/259、248 条关联、18.8 秒。重试 13 项时 12 个 HTTP 200、1 个 500，2.1 秒。再重试 1 项返回 200，622 毫秒，259/259、268 条关联。未验证全部关联的业务真值和服务端故障根因。

下列旧版记录保留各自的验证范围。

**Local release candidate 0.4.7** · Zefeng Yuan · GPL-3.0 · CPI Helper 4.0.0, upstream base `2778ea9`

## Reading results in 0.4.7

Use the arrow buttons beside **Center** to pan by one column when the map is wider than the panel. The selection stays fixed. Use **List** for the full set of matches. Unknown coverage and unread designs need a review before any impact assessment. Duplicate package identifiers stop the scan. An incomplete design identity disables its editor link. No reads are retried unless requested. A 504 can be retried like other temporary failures.

The earlier 0.4.3 package passed 74 checks per Chromium-family browser and 72 on Firefox. On the signed-in Edge tenant, two partial scans reached 259/259 designs and 268 links after manual retries of 9 and 7 HTTP 500 responses. Following a Script Collection and going Back restored the original flow, filter and row. Press Escape to clear a search before closing. Incomplete results cannot establish zero impact. Retry failed preserves the previous deployment inventory. Use Rescan for current deployment status. Ambiguous design aliases are excluded from navigation.

## Find the impact of a change

1. Enable **iFlow Dependency Viewer** under Plugins. Open **⇄** on the global toolbar. Loading CPI or opening the viewer performs no scan.
2. Select **Scan tenant**. Once the catalog loads, search by iFlow name, ID, or package. Select a starting point or press Enter. The default is the open editor when available. Leaving the dialog cancels work and discards results. **Cancel** retains a partial result in this dialog. If the catalog and deployment list are available, choose **Resume** to read only unfinished designs. The number on the button excludes completed requests and errors. Use **Retry failed** for temporary errors after resuming, or **Rescan** for a fresh catalog and deployment inventory. The displayed total excludes time spent waiting for your input.
3. On **Map**, follow arrows from caller to destination. Choose **Upstream** and **All levels** to inspect potential callers before changing a service. Click a node to focus it. The catalog reveals the destination automatically. Duplicate IDs have no editor link. Use **Back** to retrace your steps, **Center** to return to the selected node, or **Open iFlow** to use the standard editor navigation.
4. In **Impact**, choose **Upstream callers** to see who depends on this flow, or **Downstream destinations** to see which iFlows it reaches. **Show path** follows the direction of the call. **Possible via JMS** means every known path needs a queue. Counts exclude the selection and count each iFlow once. Changing direction clears the text and category filters. **Back** restores them along with the number of results already shown and the scroll position. Script Collections have callers only.
5. On **List**, narrow by connection type or choose **Cross-package only**. Selecting the cycle badge shows internal links of the selected strongly connected component. A component can include more than one loop. Use the left filter to distinguish **Static cycle** (a closed ProcessDirect route) from **Cycle only via JMS** (every known return path needs a queue). Expand the path above the list for one shortest static loop or, when none exists, one possible loop. It uses all scanned links, independent of list filters. Neither label proves execution. The tab count reflects the traversal. The range above the list counts filtered links. Use **Previous**, **Next** or enter a page number. Opening a linked iFlow and selecting **Back** restores the original page.
6. Choose **Script Collections** in the left filter. Search by name, ID or package and press Enter. **Resources** shows direct users. **Impact** includes indirect callers. Counts only include the designs read. A duplicate collection ID prevents attribution. In that case Map, List and Resources omit counts for the selection. Following a collection or a caller switches to its catalog. Back restores the previous search and filter without making another request. The scan search waits for text composition to finish before acting on Enter. On **Resources**, select **Entire scan** to search for a particular address, queue or script collection ID. Select a collection to inspect all its users. For more than ten members in a group, search its full membership by name, package or technical ID.
7. On **Review**, switch between selected and entire scan to investigate unavailable designs, dynamic values, unmatched addresses or ambiguous targets. Expand **Inspect resource users** to see ambiguous candidates. Select **Inspect read errors** on a partial scan to see only failed reads across the catalog. Rescan after changes. Check the version and runtime status before any release decision.

A scan reflects the configurations and runtime list visible to the current user across several reads. It cannot provide an atomic tenant snapshot or prove runtime execution. A missing link can result from limited access. **Not listed** means the visible runtime list has no match. **Unknown** means the list or identity could not be verified. If runtime access fails, the graph remains useful but the started-only filter cannot be evaluated.

Use **Design not read** to isolate failed or skipped designs. These show an explanation instead of an empty impact report. **Retry this design** sends one read for the selected temporary failure. **Retry failed** covers all retryable designs. Neither action repeats a denial or refreshes the runtime list. Unsaved editor changes are outside the scan.

When Configure returns HTTP 404, choose **Inspect read errors** and **Check package listing**. This sends one GET to the original package artifact list. It compares the technical ID, artifact and entity IDs and saved version without replacing the graph. A missing row indicates visibility only. Unchanged IDs and version leave the cause of the 404 open. Navigating away, rescanning or closing cancels the check. A 401, 429 or HTML sign-in page stops further checks and retries until a new scan.

## Evidence and limits

| Source | Rule | Limit |
| --- | --- | --- |
| ProcessDirect | Receiver sends to Sender using the same address and runtime location. Exact, case-sensitive equality, including leading slash. | More than one target iFlow prevents a direct link. No URL guessing. |
| JMS | Match outbound and inbound queue names in the same runtime location. Dashed arrows show possible consumers. | Queue selectors, message order, redelivery and actual delivery are outside the model. |
| Externalized values | Resolve explicit `{{key}}` against a unique provided value. A channel with an already resolved value and an equal referenced parameter is labelled “matching parameter”. | No substitution from defaults alone. Protected defaults and aliases resolving to a protected value are excluded, including aliases in composite addresses. Missing, nested, sensitive or unsupported values go to Review. A value match alone does not establish parameter provenance. |
| Script Collection | Match a nonempty step `scriptBundleId.value` to an unambiguous collection technical ID. Collapse repeated use by the same flow. | Local scripts, source-code calls, mappings and runtime-computed references receive no inferred links. |
| Deployment | Match runtime type and technical ID. Compare design and deployed versions independently. | A failed or invalid deployment list yields Unknown. No status is inferred from design metadata. |

The supported static address subset contains letters, digits, dot, underscore, slash, plus and hyphen. Other syntax requires review. This tool does not trace HTTP calls, read messages, open historical versions or modify tenant resources.

## Integration contract

- `plugins/iflowDependencyViewer.js` registers a single default-off IIFE. Its sibling CSS scopes all rules to the dialog. Only the two content files are added to the manifest. The extension version, background configuration, permissions, controllers and other plugins are unchanged.
- `cpihTenantBase()` supplies the workspace prefix. GET `/api/1.0/workspace/`, then `{workspaceId}/artifacts/` below that root. Read each IFlow at `{artifactId}/entities/{entityID}/iflows/{tooltip}?action=iPkgConfigure&isConfigureRead=true&type=Flow&filterByRuntimeProfileType=` beneath the package artifact list. Workspace IDs are distinct from the technical names used by `cpihArtifactPath`. The workspace and Configure routes are SAP web application interfaces observed on Cloud Foundry. Revalidate after SAP changes. They have no assumed public API stability guarantee.
- Read `iFlowModelTO.propertyViewModel` and `iFlowModelTO.listOfExternalizedPropertiesModel`. Check the OSGi symbolic name before the first semicolon and verify the specified saved version. Match the channels by `adapterType.value` and `direction.value`. The supported fields under `allAttributes` are `address`, `QueueName_inbound`, `QueueName_outbound` and the step reference above.
- GET `/api/v1/IntegrationRuntimeArtifacts` as JSON. Read `d.results`, follow only same-origin continuations for that collection and guard repeated pages. Accept `INTEGRATION_FLOW` and `SCRIPT_COLLECTION`. The status read runs alongside the catalog.
- Each scan uses up to five parallel workspace reads per phase and a separate runtime request chain. Each response is limited to 24 MiB and a 30-second network timeout. HTTP 401, HTTP 429 and HTML sign-in pages stop new workspace jobs. Cancellation preserves identity checks for the partial catalog. Other failures remain visible while readable records are retained. There is no automatic retry. On a scan that has not been stopped, **Retry failed** reads only failed designs with temporary connection issues, timeouts, HTTP 408, 500, 502, 503 or 504. Two workers retry at most one read per selected failure per click. Other errors stay visible. The graph is rebuilt from old successes and newly validated designs. The deployment list remains from the original scan. Use **Rescan** to refresh every input.
- No new storage keys for results. Standard CPI Helper activation settings apply. The plugin reads through the current same-origin session. It requests no passwords or service keys, uses no third-party service, and does not print SAP response bodies. Treat displayed addresses and IDs as internal data.
- `indexDesigns` groups exact resource keys using Maps. Each matched resource acts as an intermediate vertex. A queue with M producers and N listeners stores M + N endpoint references and represents M × N possible pairs. There is no pair-count cutoff. Counts of links may include self-links or several resources shared by the same two flows. `markCycles` uses iterative Kosaraju. Only mixed components require another pass with queues excluded. `cyclePath` visits each relevant resource once on expansion. Retry clears both sets of component labels. Page jumps use binary search on cumulative counts. `neighborhood` walks upstream and downstream independently. For **Impact**, a breadth-first traversal in the chosen direction builds static paths. A second walk including JMS runs only if a queue is reachable and adds destinations or callers lacking any static path. Routes share prefixes or suffixes. Downstream paths are reversed on expansion to show the original call order. The selected node never counts itself. Paths render only on expansion, 12 steps per batch. Impact pages 30 iFlows at a time. After indexing, graph traversal is linear in visited nodes and resource memberships. A path through a resource counts as one hop. For each resource, the upstream traversal excludes producers already included by the downstream traversal. Map shows at most 60 nodes and 120 links. `linkRows` uses shared target lists and per-package counts. Each list page materializes up to 60 links, including when jumping straight to the last page. The user lists page by 10.

## Reproducible verification

Use Node.js 22+, the repository lock file, installed Chrome and Edge, and Playwright's matching Chromium and Firefox. From the dependency worktree in PowerShell, run the following.

```powershell
npm ci
npx playwright install chromium firefox
npm test
npm run build:iflow-dependency-viewer
if ($LASTEXITCODE) { throw "Build failed" }
foreach ($channel in 'chrome','msedge','chromium','firefox') {
    $env:DEP_BROWSER = $channel
    npm run test:iflow-dependency-viewer -- --packaged
    if ($LASTEXITCODE) { throw "Failed on $channel" }
}
```

The --packaged flag selects the unpacked release for the current plugin version and checks the manifest, plugin script and CSS against the workspace before launching a browser. The build produces a full CPI Helper ZIP and an unpacked directory, verifies CRC and compares each file against the workspace. Offline tests install that build into temporary profiles, intercept synthetic tenant traffic and test the actual plugin switch and toolbar. They do not use a personal login. The test scripts use the repository PR checks, including active-code and global name checks. The upstream commit must be present for baseline comparison.

Screenshots are under `test-results/iflow-dependency-viewer`. Use the synthetic `before`, `activation`, `toolbar`, `welcome`, `scanning`, `map`, `impact`, `destinations`, `ambiguous`, `retry`, `read-errors`, `levels`, `cycle`, `cycle-static`, `cycle-path`, `verify-listing`, `queue`, `resources`, `review`, `partial`, `dark` and `compact-*` captures for review. Avoid sharing tenant screenshots.

### Opt-in tenant acceptance

`npm run test:iflow-dependency-viewer:live` uses the official e2e settings `CPI_URL` and `E2E_CDP_PORT` for a local Playwright-compatible, already authenticated test browser. It requires the candidate installed and enabled and exactly one matching monitoring Overview tab with the viewer closed. It does not install extensions, log in, change settings, navigate, open a second browser, or fall back to mock data. It opens the viewer, runs a full read, checks tabs, totals, both impact directions, cross-package filtering, the first and last link pages, cycle category totals and a sample path when available and closes the viewer. A mismatched plugin version or partial scan fails this check. When a temporary failure is available, manually compare **Retry failed** with **Rescan**, confirming that successful designs and the deployment list are read again only on a full rescan. Only aggregate counts and timing are printed. The common UI workflow is covered by the offline suite.

Follow up manually on the candidate build before upstream submission.

- [ ] Confirm the actual installed build and target environment. Check extension and developer consoles before and after the scan.
- [ ] Cross-check package and design counts against SAP. Verify the direction, address and package of a known cross-package pair and at least one ambiguous address.
- [ ] Check one resolved externalized value, an expression, a queue with multiple consumers and a shared script in both its users and collection views.
- [ ] Inspect both directions of a multi-hop path and a cycle if available. Compare runtime state and versions with Monitor. Validate jumps and unsaved editor protection without changing a design.
- [ ] Check cancellation, repeat scan, close, reopen and disable. Repeat with an approved restricted user. Recheck a tenant with more than one runtime location and a paged runtime list when available. Test classic Neo before claiming support.
- [ ] Verify no tenant writes, popups from the scan, third-party traffic, unexpected storage or new console errors. Never attach credentials, raw configuration, user names, identifiers or private tenant URLs.

## Earlier verification record · 0.4.1 · 2026-12-13

### Local and simulated

Windows, Node.js 24.20.0, npm 11.19.0. Two consecutive builds produced the same 3,058,006-byte ZIP. All 114 packaged files passed CRC and source byte comparison. SHA-256 `C2A6F6EEBDC82B0A7256E948EEA9EF4AA0B4E0F118A25A7DCC5DCEB099F7272B`. Prettier, `git diff --check`, the seven official `npm test` scripts, plugin source, data flow, manifest and global symbol checks passed against the local upstream baseline. No live PR checks were run.

| Packaged UI with synthetic tenant | Passed | 130 designs, scan click through completed UI |
| --- | ---: | ---: |
| Chrome | 69 | 111 ms |
| Edge | 69 | 129 ms |
| Chromium | 69 | 122 ms |
| Firefox | 67 | 286 ms |

274 UI checks in total. One recorded run per browser, one browser at a time alongside other suites. Timings are local samples with intercepted responses. No unexpected tab, tenant request or new console error was observed in the automated checks. The Chromium-family storage disable and key removal tests are not run in Firefox. A clean Firefox baseline also reports three diagnostics for the upstream What's New markdown renderer and icon font loading. The suite compares against that independent baseline.

Version 0.4.1 reveals a destination even if a filter or the first 60 rows hide it. Back restores the catalog, result batch and scroll position, including a resource user search when following one of its results. Duplicate IDs have no editor link. The browser checks cover both partial and cancelled scans. Version 0.3.5 introduced distinct static ProcessDirect and possible JMS cycle classification, bounded cycle-path expansion, package-list verification for a single 404, abort-safe list checks and binary-search page jumps. The graph test exercised a synthetic 12,000-node ring with preprocessing excluded. Four runs under concurrent suite load measured 40.1–51.0 ms for indexing and cycle detection, then 10.9–17.6 ms for bidirectional traversal and 2.4–2.9 ms for the 11,999 upstream impact paths. Finding one shortest static loop through the selected node took 2.8–4.9 ms. These are elapsed times under concurrent test load. Other cases include identical IDs across types, self-links, multiple consumers, separate runtime locations, duplicate targets, unsupported expressions, malformed or oversized responses, interrupted connections, status pagination, 401/403/404/429/500/502/503, cancellation, late response isolation, escaping, theme contrast and viewport resizing.

### Scale and correctness

Earlier versions skipped a resource when it exceeded 20,000 pairs or would push the total over 100,000. That could hide potential callers and cycles. Version 0.3.0 removed this cutoff. Version 0.3.1 introduced a fast path for one-to-one resources without allocating a separate set of participants for each one.

- An independently expanded 18-node test graph checks affected flows, cycles, per-node counts and exact link identities across 1,620 direction, depth, text and package filter combinations. The test fetches seven links at a time to exercise page boundaries.
- In every browser, 150 synthetic iFlows in two packages send to and listen on the same queue. The list includes 22,500 possible pairs, 11,250 cross-package pairs and 299 distinct one-hop links for the selected flow. Impact counts 149 other iFlows. Navigation to page 188, selection and Back preserve the 30 final cross-package rows. The separate smoke test also accesses the last unfiltered page.
- Across four Node processes, the synthetic 1,000-by-1,000 queue took 3.6–6.2 ms for indexing, cycles, traversal, impact, cross-package filtering and fetching the final 20 of 500,000 cross-package rows. This excludes fixture setup, network and DOM work.
- Separate warmed comparison of the same packaged 12,000-design ring traversal with three warm-up rounds and 21 rotating timed rounds per version yielded medians of 4.02 ms (0.2.2), 8.76 ms (0.3.0) and 4.64 ms (0.3.1). This isolates traversal after indexing. The median remains 0.62 ms above the old implementation that omitted large groups.

### Live API evidence only

An independent browser-side read-only check on an authenticated Edge Cloud Foundry session read 30 packages and 257 of 257 iFlow configurations. It took 17.438 seconds including catalog, configuration reads and independent matching with five concurrent jobs. No plugin rendering or status read is included in that time. The 48 OSGi names with directives matched after splitting at the first semicolon. One runtime location was present.

- Static configuration cross-check found 91 ProcessDirect pairs and 8 JMS producer/consumer pairs. 36 of those pairs crossed package boundaries. One ProcessDirect address had multiple targets. Eight channel values were outside the static subset.
- 534 step references across 175 iFlows matched the two catalog script collections. This is a count of steps, not deduplicated graph links.
- A separate runtime read returned 34 records on a single page, including 32 integration flows and one script collection. One message mapping was excluded. The response provided IDs, types, versions and statuses. The iFlow status set included STARTED and ERROR.

The authenticated browser kept its existing extension. No design, deployment, logging or authorization state was changed. The temporary diagnostics tab was closed. The live smoke command has not passed against an installed candidate on that tenant. The offline checks exercise the same UI workflow with synthetic data. The third worktree has no live CPI_URL configured. The previously inspected Edge Plugins dialog listed 27 plugins including Multi iFlow Manager, with no Dependency Viewer registration. No local extension was installed or replaced in that browser. Runtime continuation, controlled permission faults and multi-location separation have only synthetic verification.

### Follow-up on real upstream impact and transient reads

Two additional read-only Edge checks compared an independent browser-side implementation of the upstream path rules with transitive closure on the same extracted graph. Neither check ran the installed candidate UI. No model content, route names or addresses were exported.

| Sample | Designs read | Graph links | Upstream pairs checked | Differences |
| --- | ---: | ---: | ---: | ---: |
| Five concurrent reads | 251 / 257 | 266 | 280 | 0 |
| Four concurrent reads and one diagnostic retry on 5xx | 256 / 257 | 273 | 287 | 0 |

Six HTTP 500 failures occurred on the first follow-up. In the next scan two transient failures were retried, one recovered and one returned 404. The root cause is unknown. The observed data does not establish a safe maximum concurrency. The second graph had 11 nodes on cycles, with a maximum of 14 upstream iFlows for a flow and 170 for a collection. These are sample counts on incomplete data. No caller in the sample depended exclusively on JMS, so that distinction was tested with fixtures. Automated tests replay the failure transitions, cancellation, 429 and mixed access denial. The diagnostic retried immediately. The shipping viewer retries only on user action.

## Maintainer review

The project asks for an issue and maintainer feedback before building a new plugin. This is a local prototype without that discussion. No issue, PR or release has been sent. Obtain feedback on the workspace API dependency and scan cost first. Use the repository template and actual issue number, attach sanitized screenshots, complete personal review, and record a real installed-build test before requesting review. Submit only plugin files, required registrations, changelog, focused tooling, tests and relevant documentation to `dev`. Keep internal handoff records, local guidance and packaged artifacts out of the PR.

The local review archive includes a draft PR body, the offline candidate patch report using upstream rules and synthetic screenshot references. The 0.4.1 local check reported three outstanding requirements. A real issue link, testing by the author on a real tenant and personal line-by-line review remain open. No maintainer override was used.

### Proposed issue text

**Read-only iFlow dependency analysis across packages**

When changing a shared service it is difficult to discover its callers, queues and script users across packages. Would a default-off toolbar plugin using the workspace configuration reads and runtime listing be acceptable? It shows an interactive map, a searchable list with evidence, resource users and unresolved targets. It uses no new permissions, external services or libraries. Scanning is explicit, bounded and cancellable. The main trade-off is one configuration read per accessible design and the version sensitivity of the workspace interface.

### Proposed PR summary

Add an opt-in dependency viewer that links exact ProcessDirect addresses, marks JMS queues as possible delivery and resolves script bundle IDs. It separates dynamic, missing and ambiguous targets and distinguishes incomplete coverage. All reads and editor links stay on the selected CPI origin. No configuration is persisted. The manifest registers only scoped CSS and one isolated plugin script. See the verification record above and attach the real issue, screenshots and final tenant review evidence before submission.
