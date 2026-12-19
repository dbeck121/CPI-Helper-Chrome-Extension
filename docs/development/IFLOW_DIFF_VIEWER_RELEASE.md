# iFlow Diff Viewer 0.5.11 · 上游审查准备

### 0.5.11 · 输入与合装验证

原 Edge 加载本地合装源码。Diff 正确预选当前包与实验流。SAP 页头未部署，比较提示无可见云部署，保留可见性说明。第一次 Esc 清空搜索并保留提示，第二次关闭。 四浏览器模拟环境分别复测独立包及合装包，覆盖输入法组合事件与键码 229。下方早期版本的实测保留原适用范围。

### 0.5.10 · SAP 公告与键盘操作

打开插件时如果看到 SAP News and Announcements，请先关闭公告，再点击工具栏入口。插件会保留公告偏好，等待时不会发起业务请求。原 Edge 的独立包与合装版均已确认焦点进入面板。实验流未部署的界面结果与 SAP 页头一致。配置写入与恢复见 0.5.9。见 edge-single-0510.json。

独立构建请在仓库根目录运行 `npm ci`、`npm test` 和 `npm run build:iflow-diff-viewer`，运行包输出至 `dist/`。联合验收另见候选目录中的 `CPI_HELPER_QUALITY_ACCEPTANCE.md`。

## 2026-12-18 · Diff 0.5.9 配置变更与恢复

部署前先展开 Externalized parameters。第一组是 Configure 与运行模型的可比差异，第二组是其余默认值差异。另列无法比较的项。遮罩、结构值和缺失值不能证明配置相同。空字符串与空格有区别。下方 Source 和 Review 按文件计数，文件计数为零时仍须检查参数。参数区按需渲染，每页 100 行。parameterPanel 复用已读取的三方数据，不增加请求。

原 Edge 本地解压合装版，实验 D 的设计和运行版本均为 1.0.4。SAP Configure 只保存一个 ProcessDirect 地址，未重新部署。按默认值、Configure、运行值的顺序，初始 A/B/B，临时 A/C/B，恢复 A/B/B。三次 Source 均为 0，Review 文件依次为 0、1、0，配置与运行值不一致项依次为 0、1、0。两次保存均有原 Mapping 警告。刷新后分别用 SAP 原生配置窗和 Diff 确认。包路由手选 D，进入编辑器路由后自动选中。未发送消息。

Manager 0.3.35 从 Not listed 部署 D，经过 STARTING 到 STARTED 耗时 21.24 秒。读 INFO 用时 0.55 秒，未修改日志。恢复配置后核对部署时间、版本和 INFO，确认仅 1 个包中 1 个运行实例，Undeploy 用时 3.29 秒，1 成功、0 失败、0 未确认。重开见 266 份设计，D 仍为 1.0.4、Not listed、0 选中，Diff 提示无可见部署。

随后四入口各一个。Layout 在 D 查看态识别 7 个形状和 4 条线，禁用写入。Dependency 首轮 19.8 秒读取 262/266、263 条部分关联，4 项失败，详情显示 HTTP 500。一次 Retry failed 用时 868 ms，累计 20.7 秒读全 266 份、269 条关联。依次关闭 Layout 和 Dependency，入口从 4 到 3 到 2，恢复原有 Manager 和 Diff。edge-diff-059.json 仅含脱敏的 Computer Use 界面观测。未独立抓包，不能据此判断 500 的根因。

模拟验证另见 tests/iflow-diff-viewer/deployment.mjs 的 configureOnly。此例 0 个 Review 文件，8 个参数含 2 个配置差异、1 个其他默认差异、5 个不可比，复查后旧提示消失。四浏览器源码和独立解包各 132 + 132 + 132 + 130 = 526 项通过。更新文案后首次解包被旧构建保护拒绝，重建后全量重跑通过。Edge 模拟从选择到结果 107 ms，13k 行到末处变更 65 ms。四树 npm test 七阶段和联合回归通过。受限账户和 Neo 仍待同等验证。

## 2026-12-18 · Diff 0.5.8 多入站配置与联合验收

在 Deployment Diff 选择包和已部署流程后等待自动对照，点 Recheck 重新读取。选择 Configuration 查看组件、适配器、内容修改器和参数，切回 Raw files 复核文件原文。独立入站按唯一 ID 对齐，配置一致仅说明提取出的字段相符。XML 次序和未提取的字段仍需审查。

原 Edge 解压合装版，实验 I 三路入站。SAP 保存可能改变 process 与 collaboration 直接子元素的顺序。对同一对设计，0.5.7 将 Component 和 Adapter 误判为 Modified。0.5.8 只对同一父级、相邻同类且身份唯一的起点、起点顺序线、入站消息线按 ID 对齐配置块。保留每块的属性、端点、值和内部次序。网关顺序、歧义项、原始文件和 Focused XML 仍可审查。

用 Local ZIPs 比较从 SAP 取回并在内存重新封装的设计。三入站基线分别对纵向、横向、紧凑、分层和恢复后的五份设计，四组配置均一致，五次都保留 3/13 份原始文件变化。独立 DOM 比对仅去掉 BPMNDiagram 并允许上述两个父级的直接子节点重排，五组均吻合。仅在一个内存副本修改一处地址，只有 Adapter 显示变化。该注入没有写回 SAP。详见 edge-diff-order-058.json 和同名截图。

实验 F 原为 1.0.5，无部署、无运行日志级别。Computer Use 确认 Manager 仅部署该实验流，准备 12.76 秒、提交 1.94 秒、启动 6.32 秒，界面总计 21.01 秒（分段独立取整）。独立读到 STARTING、STARTED 及对应版本，读取 INFO 用时 0.42 秒。Deployment Diff 自动比较和三次 Recheck 均显示 0 source changes、0 to review。三次独立核对响应归档 CRC 和身份，ZIP 的 10/10 份源码一致，JAR 的 9/10 份字节一致，参数文件排除注释和空行后相符。部署时间戳未变。仅撤销该次运行部署，3.31 秒，独立查询 404，设计仍为 1.0.5，10 份源码逐字节一致。

四款同时启用，每个入口各一，逐一打开各一个弹窗，Esc 后均无残留。关闭 Dependency，设置面板关闭后其余三个入口正常。已恢复 Manager 和 Diff 启用、其余关闭。见 edge-joint-058.json。

模拟回归覆盖 Chrome、Edge、Chromium、Firefox。Diff 源码与独立包各 131 + 131 + 131 + 129 = 522 项通过，新增入站重排、单地址、改接目标、重复 ID 和网关顺序检查。四树官方 npm test 七阶段通过，37/37 仅指其中的 PR 检查。合装 Manager 前一轮在更新 README 时触发四次旧包拦截，Chrome 核心 64 项通过后在后续检查中被拦截，另三次启动时被拦截。按最新源码重建后联合测试四浏览器均通过，守卫不变。Layout 独立与合装共八次通过，另两次 Edge 冷启通过。

计时从点击 Recheck 前到结果摘要出现。原 Edge 的三次实测为 1385、1386、1383 ms，中位 1385 ms，包含网络和渲染等待。样本仅一个小型实验流，不能据此推断加速倍数。模拟 Edge 合装版的 203 形状、243 连线布局，从点击到同步核对反馈中位 5 ms（7 次），不含绘制和保存。

候选目录为 `dist/local-candidates/manager-0.3.33_diff-0.5.8_dependency-0.4.7_layout-0.4.8`。Diff 通用包 SHA-256 为 6981155ee5119a2d1cf048fcafe34ae91bf4abf5ce104cbc4471c9619abc8697。合装 Chromium 为 6ba090b639feeb701867044f55eb72988e682ea3d5cadcc23355ea1609265804，Firefox 为 495513e4c0d7bbfff398985e3f5e6fc157f4ab5d664710f9f591d2c0392818f0。旧版记录只适用于对应构建。真实验收使用原 Edge 的解压开发目录。Neo、受限账号和其他 SAP 编辑器构建未验收。任意历史正文仍受原有限制。作者本人确认和上游审核待办。

## 2026-12-18 · Deployment Diff 联合复查

Manager 0.3.33 与 Diff 0.5.7 在真实 Edge 合装扩展中复测。独立实验 F 1.0.5 原先无部署、无日志级别，设计 10 份 src 核验通过。Computer Use 确认仅部署该流，准备 10.39 秒，提交 1.91 秒，启动 6.31 秒，共 18.61 秒。独立回读身份、版本和 STARTED，界面读取 INFO 用时 0.46 秒。Deployment Diff 首次和两次 Recheck 均为 0 source changes 与 0 to review，复查耗时 1414、1357 毫秒。另行验证返回的 ZIP、JAR 的 CRC 与清单标识，ZIP 10/10 一致，JAR 9/10 逐字节一致，仅 parameters.prop 一条 29 字符注释不同，非注释行一致。原始视图保留该项及清单修改。仅撤销本次部署，3.30 秒，独立查询 404，设计 1.0.5 及 10 项源码未变。见 edge-joint-057.json。

## 2026-12-18 · Diff 0.5.7 保存字段与定时器配置

本轮候选目录为 `dist/local-candidates/manager-0.3.33_diff-0.5.7_dependency-0.4.7_layout-0.4.5`。Diff ZIP 共 116 个文件，SHA-256 为 b595c49d655ee0fb032bcab49f0af9ea40a9e95072051d5939b32aeafff85bb8。合装 Chromium 为 4088d8ae3de6535b8a9442b369f52191f6dd46bf3a4521c172382bfe9fe22ac5，Firefox 为 a7823491f02ef0c71e952421c6569c9516cc567ba1f2010faead49def1057d49。下方旧包与结论按当时版本保留。

配置对照按两侧唯一的 BPMN 起始事件和顺序流识别已知保存字段。仅当父 ID 唯一、子类型唯一、生成 ID 符合已知格式且无引用时配对。任一侧不确定时保留两侧实际 ID。调度值、表达式、名称、原始 XML 和文件计数保留。

登录原 Edge，重载本地解压合装扩展。Computer Use 操作 Δ、Local ZIPs 和 Compare，Playwright 在内存传入实验 A 的三份真实设计归档并读取界面。对照保存前与紧凑布局保存后、保存前与原几何恢复后。两组均有 14 个文件、3 个 Modified。旧版两组均把 4 行标成配置变更，逐项核对 scheduleKey、componentVersion、cmdVariantUri 和 activityType 等号右侧完全相同，只有定时器 ID 变化。新版两组 Component 均为 Unchanged，左右各 161 行，差异为 0。原始模型仍标为修改。预热一次，交替各三次，从点击 Compare 到切换并完成 Component 行核对分别为 437、450、440、421、377、433 ms，中位数 435 ms，含界面和自动化读取，不含文件选择和下载。单独给内存副本的一处 scheduleKey 加测试标记，仅一行值变化，保存模式提示消失。该注入未写入 SAP。实验 A 仍为未部署草稿。未读取任意历史版本正文，本次不计为新的部署验收。脱敏证据见候选目录 edge-diff-save-057.json。

模拟租户中的真实扩展，Chrome、Edge、Chromium 各 126 项，Firefox 124 项，源码和独立包各 502 项通过。覆盖单侧引用、同级多个定时器、父标识缺失或重复、调度及表达式变化。首次单侧引用测试发现右侧仍被规范化，改为配对校验后原断言通过。Firefox 保留已核对的上游诊断。主树、Diff 和 Layout 的 npm test 七阶段及四浏览器合装通过。

## 2026-12-18 · 原 Edge 联合部署复查

Manager 0.3.33 与 Diff 0.5.6 合装。只选择实验 F，1.0.5，操作前未部署，单项返回 SAP Not Found 404，无运行日志级别。Computer Use 核对弹窗只含一项后部署，准备 11.74 s，提交 2.13 s，启动 6.26 s，总计 20.14 s。独立回读身份及 STARTED 1.0.5，通过插件读取 INFO 用时 0.48 s。未发消息，未改设计或配置。

在同一会话打开 Deployment Diff，手选包和 F。24 项中 Runtime only 11、Design only 2、Modified 2、Unchanged 9，Limited preview 1。首次和三次 Recheck 均为 0 Source、0 Review，点击至摘要分别为 1416、1382、1403 ms，中位 1403 ms。独立解压 JAR 和 ZIP，校验 CRC、身份和版本。设计 src/ 下 10 份文件中流程、参数定义、2 XSD、Mapping、XSLT 和 3 Groovy 在运行包内逐字节相同，parameters.prop 非注释有效行相同。此处只验零变更，不推断各类编辑后的正确性。

Manager 确认只撤销这一份运行部署，3.42 s。单项再次返回 SAP Not Found 404。再次下载设计 ZIP，1.0.5、身份、CRC 及 10 份 src/ 文件逐字节复核通过。原列表已恢复。脱敏数据见 edge-joint-f.json。合装 Manager 在 Chrome、Edge、Chromium 各 64 项及后置专项通过，Firefox 专项通过。

## 2026-12-18 · Diff 0.5.6 跨包模型实测

原 Edge 解压合装扩展，使用 Computer Use 操作 Δ、Different iFlows、Show raw files 和 Swap。选取两个包内均为 1.0.1 的隔离实验 G 和 H。0.5.5 从 Flow models 转到原始 XML 后只显示接收侧。中间构建的 All changes 也会丢失一侧。最终版双向各下载两个设计归档，用独立 JSZip CRC 检查、MANIFEST 身份与版本和唯一 .iflw 正文核对。按屏幕横坐标验证 QueueName 命中顺序，正向为发送、接收，交换后为接收、发送。聚焦、模型、原文与全部变更均有左右两处匹配。Added 和 Deleted 分别只有接收和发送，清除筛选恢复配对。

点击 Compare 到配对入口可见为 875 和 903 ms，含自动化等待，各一次。正向筛选过程观测的相关响应保持 11，交换并重新比较后为 16。在同一页面重新打开 Current models，点击至面板 875 ms，Connections 修改，Components 和 Parameter defaults 未变，界面明确限制为工作区字段。关闭后回到原列表，Manager 和 Diff 各一个入口。未写入 SAP。匿名证据见候选目录 edge-diff-pair.json 和 edge-diff-pair.png。旧 diff-aggregate.json 和 edge-f 系列只记录之前的部署实验。

原 Edge 页面重载到打开前记录 24 条错误级诊断，比较阶段未新增。更早一次刷新有 27 条，其中 26 条来自 SAP，1 条指向 contentScript.bundle.js。扩展管理页重载前 96 条均为 unknown metadataVersion，四款插件声明均为 1.0.0，未清除历史日志。本次未重做 0.5.5 同号删除与部署竞争实验，其他角色、其他 SAP 构建与历史正文均未验收。

**操作与实现**　比较不同流程时，文件列表最上方的 Flow models 直接对照唯一一对不同路径的 .iflw。搜索可按正文或原路径定位。切换 Raw files 继续左右核对，点击下方具体文件可查看单边。列表计数仅取原路径，快捷项复用同一对比结果。多模型不猜测关联。Deployment Diff 分类保持原逻辑。

**模拟回归**　独立 ZIP 解包加载，Chrome、Edge、Chromium 各 119 项，Firefox 117 项，共 474 项通过。覆盖完整目录搜索、筛选切换、手动选择、零新增请求和多模型。四工作树官方 npm test 七阶段及合装四浏览器联合用例通过。

**本地候选**　dist/local-candidates/manager-0.3.33_diff-0.5.6_dependency-0.4.5_layout-0.4.4。Diff 独立 ZIP 含 116 文件，SHA-256 为 6bff3892041b3e6b798e7a168294a765d5a401684c14591f1948e9931af7cb93。合装 Chromium 为 3b270ef14c5e753cef6e85bd54a9cd18507f4738820e435ab7d547c4341b67d5，Firefox 为 6148524621ade1a41ac664e2f7b65c001a69651c65453c1091fdb18ed87eb198。下文各轮证据按原版本解读。

## 2026-12-18 · Diff 0.5.5 运行包、源码缺失和同号重部署

**真实 Edge**　使用原浏览器本地合装扩展，Computer Use 操作插件和 SAP 对话框，Playwright 在同一会话核对归档和控制读取时序。初始实验 F 已保存为 1.0.5，未部署，运行单项查询 404，无运行日志级别。单一内部 ProcessDirect，无定时器。只新增一个本轮专用、未引用的无副作用 Groovy 文件。保存同号基线，通过 Manager 部署到 STARTED，INFO。核验两侧清单身份、CRC 及 9 份源文件逐字节相同。未发送消息。

| 操作 | 编辑器中实际结果 |
| --- | --- |
| 同号基线打开 Deployment Diff | 0 Source、0 Review、0 Deleted。26 项中 12 Runtime only、2 Design only、2 Modified、10 Unchanged。运行 Mapping JAR 可见且标为 Packaging 和 Limited preview |
| 只移除刚创建的临时脚本，再次同号保存 | 1 Source、0 Review。Deleted 只含目标 Groovy 的原始源路径，左列代码逐行与测试输入一致，右侧空。12 项 Runtime only 仍可查看。原 3 个脚本保留 |
| 恢复原设计后部署，在第二标签 Recheck 的下载之后延迟运行清单 GET，首标签通过 Manager 同号重部署 | SAP 返回 STARTING 时无旧摘要。再次控制时序直到独立查询确认新时间戳及 STARTED，再放行读取，双方都为 STARTED 1.0.5，提示 Design or deployment changed during comparison，旧摘要 0 项。仅延迟清单读取，未改写内容，已移除监听。按 GET 次数定位的首次尝试混入其他轮询，未计入通过证据 |
| 解除延迟并重新检查 | 前台同页 3 次从点击到摘要 1464、1497、1402 ms，中位 1464 ms，均为 0 Source、0 Review。样本小，不作为全租户性能承诺 |
| 状态恢复 | 最终下载运行 JAR 和设计 ZIP，原 8 份源码均与操作前逐字节一致，设计路径集合一致，INFO。仅撤销 F 的运行部署，经历 STOPPING 后核实实验 A 至 H 单项查询全为 404。保留两条同号保存记录及部署历史。关闭第二标签，回到原包列表 |

**合装**　实验 F 真实编辑器四入口各 1。未部署时 Diff 提示检查 Monitor 访问，无摘要。Layout 在查看模式预览 7 形状、4 连线，禁止应用。Dependency 打开扫描入口后恢复原停用状态，另三个入口各 1。本次没有重新执行全租户扫描。

**实现与复测**　旧实现把运行侧独有路径都标作 Deleted，零源码差异也曾出现 10 个删除。现在按路径保留原始左右内容，分开显示运行独有、设计元数据和真正缺失的可识别源码。无同名源映射或缺少 ZIP 文件头的映射 JAR 进入 Review。文件头只作为路径分类的辅助证据，不证明内层归档有效。未知项始终可见。参数导出时间戳规则收紧，异常月份不再放行。四浏览器模拟 Chrome、Edge、Chromium 各 117，Firefox 115，共 466 项。Firefox 上游诊断仍保留。四树 npm test 七阶段均通过。Manager 合装前三个浏览器各 64 项及后置专项通过，Firefox 专项通过。首次并行运行时 README 已更新而包未重建，完整性断言拦截后重建并全量复跑。合装四浏览器交互回归通过。受限账号、其他 SAP 构建、历史正文和官方审核未验收。

**交付核对**　Diff 独立 ZIP 连续构建一致，116 文件，SHA-256 为 `74b4998dd0a3932d59d2a949804278533a77cae2e4d54be7c3d896cc5903dcbc`。合装 Chromium 为 `e53634e0a0f866845c48cb49489e09445daabd6a131030c46f4b60c76e2f65d0`，Firefox 为 `52ea18e7b453b8e75bb564feedd107850bc2663036ac89953cfd494295dfc065`。目录为 `dist/local-candidates/manager-0.3.33_diff-0.5.5_dependency-0.4.4_layout-0.4.4`。下文历史结果按对应版本解读。

## 2026-12-18 · 原 Edge 的内容、排版与并发保存实测

在隔离包新增实验 F。初始运行查询 404，无原日志级别。通过 SAP 设计界面导入纯本地 ProcessDirect 流，无出站、定时器或外部调用。用 Computer Use 操作原 Edge 的插件、编辑器和确认框，Playwright 在相同会话选择内存测试文件、核对界面、控制时序并独立验证 ZIP 与 JAR 身份和 CRC。未发送消息。

| 操作与独立核对 | 合装插件真实结果 |
| --- | --- |
| 部署 1.0.4，核对初始流程、映射、脚本和两个 XSD | STARTED，初始 0 Source、0 Review |
| 通过 SAP 资源面板覆盖测试 Groovy、XSLT 与消息映射，添加一份 Groovy。修改流程内三个配置，先保存 Draft 再同号保存 1.0.4 | 两次均为 5 Source、0 Review。两份脚本分别修改和新增，XSLT 文本 A → B，映射源由备用字段改为主字段。流程作为一个文件计数，Component、Adapter、Content Modifier 分别核对名称、ProcessDirect 通道名和常量正文新旧值 |
| 第二标签点击 Recheck，只延迟第二次工作区清单 GET。期间 SAP 保存新正文，独立下载确认新标记，再放行原请求 | 等待 2771 ms，提示设计或部署已改变，旧摘要 0 项。无响应替换。已解除延迟并关闭额外标签 |
| 保存为 1.0.5，运行仍为 1.0.4 | 重查到摘要 2396 ms，单次。仍有 5 Source。部署前确认 INFO，重部署后 STARTED、INFO，时间戳更新。独立解压的 8 份流程、脚本、映射、样式表及模式文件逐字节一致，0 Source、0 Review |
| 原生保存旁点击横向一键布局，再手工保存 | Draft 流程 XML 字符数 15555 → 15124，图形段之前完全一致。仅流程文件归入 Save / layout，0 Source、0 Review。撤销布局后手工同号保存 1.0.5，重新下载的完整流程 XML 与排版前完全一致 |

**发现及修复**　运行编译 JAR 无法预览文本时，旧筛选器与文件警告写 Review needed，摘要却为 0 to review。现按 Limited preview 单列显示限制，保留 Packaging、原始路径、二进制比较说明和所有未知差异。选择此筛选会清空互斥的分类。重载扩展后单独定位到 1 个编译 JAR。未知二进制仍按原分类保留。

**清场与限制**　仅撤销 F 运行部署。六份实验设计的运行单项均为 404，F 保留 1.0.5 和实验历史。未删除任何已有资源。Groovy 删除仍为合成回归，本轮未新增删除操作。并发验证覆盖实际观察窗口，无法推断 SAP 提供原子快照。

**本地**　保留 Diff 0.5.4 候选版本号，以摘要识别新包。Chrome、Edge、Chromium 各 115，Firefox 113，共 458 项通过。合装四浏览器及 Manager 合装专项通过。主树、Diff、Layout 的官方七阶段通过。以上浏览器回归使用合成租户，Firefox 保留既有诊断。独立 Diff 再构建相同，116 文件，SHA-256 为 `933491fbe983103fd96871dcfa190d8df8bfae73d5a04ac9785d28cf069d7f94`。合装 Chromium 为 `0bcb1e80d7b93d1352290893ed7258a37cdcf5753cebdbf14fca7ce50f119da1`，Firefox 为 `f2dde5133a07c7d63b1cc2e5e2857ecaccce98b54068d3d83b06a81de7aad78c`。上游审查仍待完成。

## 2026-12-18 · Diff 0.5.4 配置独立保存实测

原 Edge 合装插件，使用新增的独立实验副本。设计与部署均为 1.0.4，部署前运行 404，Manager 部署 22.61 秒并确认 STARTED。仅以原生 Configure 修改 ProcessDirect 发送方 Address，不发消息。通过独立设计下载、配置模型和 Monitor 返回的唯一运行工件内部 ID 交叉核对。默认值 A、配置 B、运行 B 时为 0 Source、0 Review 和 configured override。保存为配置 C，未重新部署，面板显示 A/C/B，0 Source、1 Review。直接用设计 ID 不能核对运行模型，需用 Monitor 对应的内部 ID。字母仅代表互不相同的实验值。

**修复**　比较读取配置后，在第二次 Monitor 查询期间从另一标签将配置恢复为 B。旧版仍显示 C，独立模型已为 B。旧版浏览器延迟工具在解除时还报告 route 已处理，故不以旧延迟作为准确时长。根因是保存配置不一定改变被检查的设计版本或部署标识。现在首次可读时在最终身份核对之后另读一次 Configure，逐键核对遮罩标记及面板使用的默认值与配置值，忽略返回顺序。值变化、身份异常或复查失败时清空结果。初次不可读仍显示参数不完整。遮罩和结构值只有显示级别的比较，不证明隐藏正文未变化。SAP 多次读取不是原子快照，最终回读后仍可能出现新保存。

**复验**　重载原 Edge 扩展，重复 A/C/B 并在比较中恢复 B。仅延迟第二次 Monitor 请求 13690 ms，不改响应。Computer Use 点击 Recheck 与原生保存，Playwright 控制时序、核实模型。界面显示 Configuration changed during comparison，旧摘要 0 项。解除延迟后再次比较至摘要可见 1376 ms，A/B/B，0 Source、0 Review。关闭测试标签并撤销实验运行部署，耗时 3.53 秒。五个隔离设计运行单项均为 404，四个数字版本复查为 1.0.4，地址与设计正文符合预期。无遗留请求拦截。

**回归**　增加 configureSaved 和 configureLost 两个失败分支，Chrome、Edge、Chromium 分别 115 项，Firefox 113 项，合计 458 项通过。Diff 和两个合装工作区官方七阶段通过。合装四浏览器入口与隔离复跑通过。此前 27 例在新增配置复读之前完成，未重复全量扫描。尚未完成当前版本的全部 Mapping、XSLT 和设计模型并发保存实测。

## 2026-12-17 · 原 Edge 追加验证

**Diff 0.5.4**　原 Edge 同号竞态通过。实验 B 比较前运行及保存版本均为 1.0.4。只在比较标签页的 JAR 请求出现后延迟下一次 Monitor 清单 GET，未替换请求内容或响应。在 Manager 重新部署，独立运行查询确认同号 STARTED、部署时间从 15:12:40.610 变为 15:14:16.372。延迟 18,678 毫秒后放行，页面显示 Design or deployment changed，摘要数为 0。解除延迟后从点击 Recheck 到新摘要可见 855 毫秒，显示新部署时间。撤销运行部署后再次检查，无运行记录、摘要为 0。此为浏览器控制时序的真实 SAP 操作。另在本地用流关闭失败复现 401 丢失，改为独立清理，保护 HTTP、登录页、令牌及超限诊断。JAR 外层 XML 限 24 MiB，解码归档限 16 MiB。

## 当前候选与操作提示 · 2026-12-17

**iFlow Diff Viewer 0.5.4** · XML 仅按 XML S 识别格式空白，保留 NBSP、CDATA 相邻空白与未知坐标变化。参数摘要统一遮罩 pwd 类键。移除和停止状态提示先核对 Monitor，启动中才建议等待。原 Edge 1.0.4 对 1.0.4 复查 776 毫秒，0 source changes、0 to review、configured override。撤销部署后清空旧结果。旧提示下真实观察到 DELETED / STOPPING，修正后只见无运行记录，新过渡提示由合成测试覆盖。实测修复 Draft 跨秒误报。SAP 两份导出中仅 metainfo.prop 第二行 UTC 时间注释变化也会触发 changed during comparison。sameDraftEntry 仅放行该行时间戳，保留首注释、换行和全部键值校验。修复前合成复现，修复后原 Edge 27 个 STARTED 精确选择全部返回结果，4 例跨秒，耗时中位数 1130 ms。独立校验 ZIP、JAR 的 CRC 和主清单 ID，5 例 iflw 字节不同，其中 2 例显示源变化。独立解析 XML 后，样本 2 的四个条件仅 id 改变，表达式文本一致。样本 19 仅有 18 个 waypoint 和 11 个 Bounds 差异。样本 3 有 value 变化，样本 8 有组件与属性变化。样本 27 原先误报 Source。两边各 118 个标准 dc:Point，两条边的拐点从 3→4 和 4→2，独立核对条件文本和去除几何及条件 ID 后的 XML。仅在分类时折叠已知类型的纯坐标中间点。保留端点、原始和聚焦对照，重新实测归入画布变化。尚未逐项核验全部语义。同号重部署已实测，完整资源变更与并发保存仍需真实验证。

下列旧版记录保留各自的验证范围。

2026-12-13 · [使用与验收](IFLOW_DIFF_VIEWER.md)

## 当前结论

0.5.3 在原 Edge 从当前编辑器和全局 Δ 读取 1.0.0 对 1.0.0。实验脚本两处 A→B 准确显示 1 项 Source，恢复后为 0。设计或运行身份有歧义则停。只折叠已知图形属性中的数值坐标变化，缺失属性仍可审查。三方参数展开才渲染，差异优先，每次 100 行。历史记录仍不能证明历史正文可读。 四浏览器共 430 项，见 IFLOW_DEPLOYMENT_ACCEPTANCE.md。以下旧批次记录保留。

本地候选。未向上游发送任何材料。以 [部署比较验收](IFLOW_DEPLOYMENT_ACCEPTANCE.md) 为准。先开 issue 讨论原生运行 JAR 下载及维护边界，说明原型已存在。历史正文仍有独立限制。不得代签作者审阅和实测。

<a id="sap-history"></a>
## 给 SAP 的技术问题草稿（未发送）

**Read-only access to a saved, non-current Cloud Integration iFlow revision**

Does Cloud Integration provide a supported read-only operation for retrieving the complete design of a previously saved iFlow revision using the signed-in designer's browser session? The Version History view lists the technical revision and semantic version. Several technical revisions can share the same semantic version. The Integration Content API describes the Version parameter as retrieving the current version. In a test workspace, individual, bulk and package exports yielded current designs only.

We need to compare two non-current revisions without reverting, saving, deploying, or configuring client credentials. If supported, please identify the documented operation, how the technical revision is selected and confirmed in the response, the required user permissions, and any limits on access to embedded resources and parameter defaults.

## Proposed issue draft

**Review the deployed iFlow against its saved design before deploying**

A second save can keep the same semantic version while changing scripts and configuration. Today an operator can download two different archives from Design and Monitor, extract them, identify packaging files and check the sources manually. Can we provide this review in the global toolbar and current editor?

An existing read-only prototype compares the cloud runtime JAR on the left to the saved design ZIP on the right. It checks deployment identity and timestamps twice, retains raw changes and separates parameter snapshots. It uses the current session and same-origin SAP web UI endpoints. It also supports two designs and local exports. Version records do not establish historical content. Would maintainers accept the dependency on internal Monitor commands and the restriction to a started cloud runtime? What compatibility checks would you require?

## PR preparation

Keep the official template intact. Use the actual issue number only after discussion. The following information is available for a future submission.

| Template field | Evidence or action |
| --- | --- |
| Type and base | New plugin, target `dev`. Check the current base before submission. Do not include other plugins or private development notes. |
| What and why | Review a deployed iFlow against the saved design, including equal labels. Keep raw files, configuration, parameter provenance and uncertainty visible. Include the agreed scope and actual issue link. |
| How to reproduce | N/A for the new plugin. For testing, enable in Plugins, open an iFlow editor, click Δ and inspect the deployed and saved columns, Groovy and Configuration. Verify limited hosts show records only. |
| Data flow | Only the open CPI origin receives requests. User action opens the viewer. Deployment Diff uses GET for inventory, JAR, design and two parameter snapshots. Other modes use GET for workspace catalogs, session CSRF, service documents, current models and selected design archives. The existing empty-body PUT uses webdav=REPORT to read history and recheck revision identity after downloads and current model reads. No UPDATE. Tokens remain transient. No upload of local ZIPs, persistence of designs, telemetry or third-party calls. |
| Compatibility | Real extension loaded from the verified preview. 104 checks each in Chrome, Edge and Chromium, 102 in Firefox with a temporary profile. These UI checks used a simulated tenant. The separate live Edge lab used SAP’s native UI and independent reads of design, deployment and parameter models. The combined installation in Edge also compared three started flows and reported a fourth flow with no visible deployment. The original Firefox build also logs announcement and font diagnostics. Actual user-session observations cover history, current models, four verified current design exports, duplicate version labels and a missing design entity set in both service documents. A keyed GET failed even where the metadata advertised it. Native mass download also returned only the current design in one test. No full live historical comparison yet. |
| Manifest and security | Plugin JS and CSS registration only. No core logic, injected page script, additional dependency, permission, host or background change. Three data-flow warnings point to OMG namespace constants in XML parsing. No request uses those URIs. |
| Review remaining | Attach approved images, record real tenant type and tested browsers, complete the human review and GPL checks, and run the actual upstream PR workflow. Do not check these boxes on someone else's behalf. |

## 截图索引

本地目录 `test-results/iflow-diff-viewer/`，下列文件均来自模拟界面。对外提交前逐张检查并补齐维护者要求的明暗主题和真实环境脱敏证据。

| 页面 | 文件 |
| --- | --- |
| 启用前、警告、工具栏 | `msedge-before.png`、`msedge-activation.png`、`msedge-toolbar.png` |
| 部署前对照与参数 | `msedge-deployment.png`、`msedge-parameters.png` |
| 版本管理与受限环境 | `msedge-sources.png`、`msedge-history.png`、`msedge-records.png` |
| 文件、配置与当前模型 | `msedge-groovy.png`、`msedge-configuration.png`、`msedge-current.png` |
| 紧凑深色对照 | `msedge-dark.png` |

原版贡献规范位于 `docs/readme/contributing.md`，模板位于 `.github/pull_request_template.md`。检查器源文件、模板和 CI 配置均未修改。


## 本地模板预检

独立审查包内 PR-DRAFT.md 使用本地模拟截图，PR-PREFLIGHT.md 记录规则结果。0.5.3 的归档草稿以待测文字标注 Cloud Foundry 和浏览器，仍有四项未满足，分别为真实 issue 链接、作者本人的真实测试、逐行审阅、GPL 兼容来源确认。0.5.10 以工作树 IFLOW_DIFF_VIEWER_PR_DRAFT.md 生成审查包草稿，仅替换截图说明。真实环境字段标明自动化范围，作者亲测与签署仍留空。未向上游提交，实际投递前须填写实测范围并复核图片。
