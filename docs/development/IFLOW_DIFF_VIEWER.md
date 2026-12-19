# iFlow Diff Viewer 0.5.11 · 使用与验收

## 快速上手 · 0.5.11

使用中文等输入法搜索时，选好候选词后才更新结果。Esc 先交给输入法处理，完成输入后再按 Esc 清空搜索。

Chrome、Edge 和 Firefox 共用 `CPI-Helper-iFlow-Diff-Viewer-0.5.11.zip`。解压独立运行包，在 Chrome 或 Edge 加载含 manifest.json 的目录，在 Firefox 临时加载该文件。已装合装版时直接在 **Manage plugins** 启用本插件，避免同时运行两个 CPI Helper 副本。

1. 在当前 iFlow 点工具栏 **Δ** 打开 **Deployment Diff**，也可以手动选包和流程。左侧是已部署内容，右侧是最后保存的设计。未保存的编辑不参与比较。
2. 先看 **Source** 和 **Review**，再看 **Externalized parameters**。同号版本仍可能有实际差异。用 **Raw files** 核对原文，无法配对或遮罩的值不能按相同处理。
3. 遇到重新保存、重新部署或配置更新时点 **Recheck**。无法读取运行工件时，先在 SAP Monitor 核实部署和访问权限。历史修订有记录也可能没有可读正文。

以下实测按日期和当时版本保留。安装时请使用上方列出的包。

### 0.5.10 · 手动核对 Deployment Diff

在已保存的 iFlow 中打开 Diff，先看 Source 和 Review，再展开 Externalized parameters。要复核设计默认值，在 Design 的工件行选 Actions → Download → Default Values Only。默认选中的 Merged Configured and Default Values 可能已经包含 Configure 覆盖，适合另存对照。Monitor 中下载同一工件的运行版本。若清单版本相同但设计页显示 Draft，仍需检查文件。更改过配置或保存后点 Recheck。

原 Edge 合装版编辑器入口实测两组，首次和 Recheck 均为 12、13 项，分别有 0、1 项源码差异。与独立下载的六份归档比对一致。一组 14 项参数中两项默认值差异，一项不可比。不要把遮罩或无法比较的值当成相等，也不要向外发送原始文件。

### 0.5.10 · SAP 公告与键盘操作

打开插件时如果看到 SAP News and Announcements，请先关闭公告，再点击工具栏入口。插件会保留公告偏好，等待时不会发起业务请求。原 Edge 的独立包与合装版均已确认焦点进入面板。实验流未部署的界面结果与 SAP 页头一致。配置写入与恢复见 0.5.9。见 edge-single-0510.json。

2026-12-18 · 另一次 0.3.35 真实写入见 edge-manager-035.json。实验 F 1.0.5 从 Not listed 经 STARTING 至 STARTED 用时 27.08 秒（准备 10.74、部署 5.89、启动 10.45）。读 INFO、开启 TRACE、恢复 INFO 各用 0.66、1.44、1.07 秒。Diff 0.5.8 独立选择 F，已部署和已保存均为 1.0.5，源码变化和待审查各 0 项。重开 Manager 核对部署时间、版本及 INFO 后，仅撤销该运行实例，用时 5.65 秒。重开清单仍有 266 份设计，F 保留 1.0.5、Not listed、未选中。各操作均成功 1 项。证据为 Computer Use 读取的原 Edge 界面，未独立抓包或核验归档。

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

## 2026-12-18 · Diff 0.5.7 保存字段与定时器配置

配置对照按两侧唯一的 BPMN 起始事件和顺序流识别已知保存字段。仅当父 ID 唯一、子类型唯一、生成 ID 符合已知格式且无引用时配对。任一侧不确定时保留两侧实际 ID。调度值、表达式、名称、原始 XML 和文件计数保留。 选择 Configuration → Component 查看调度和条件。点击 Raw files 核对全部生成 ID。显示保存模式提示时仍须核查原文。

**操作与实现**　比较不同流程时，文件列表最上方的 Flow models 直接对照唯一一对不同路径的 .iflw。搜索可按正文或原路径定位。切换 Raw files 继续左右核对，点击下方具体文件可查看单边。列表计数仅取原路径，快捷项复用同一对比结果。多模型不猜测关联。Deployment Diff 分类保持原逻辑。

**模拟回归**　独立 ZIP 解包加载，Chrome、Edge、Chromium 各 126 项，Firefox 124 项，共 502 项通过。覆盖完整目录搜索、筛选切换、手动选择、零新增请求和多模型。四工作树官方 npm test 七阶段及合装四浏览器联合用例通过。

详见 [跨包与部署实测](IFLOW_DEPLOYMENT_ACCEPTANCE.md)。

**审查顺序**　先看 Source 和 Review。要定位缺少的源码，在 File status 选 Deleted。Runtime only 表示只在运行侧找到该路径，还需看分类。Packaging 包括同字节副本和可识别的包装。Review 内运行独有项仍需核对。Design only 单列设计元数据。切换状态时不兼容的分类会自动清空。若提示部署变化，等 Monitor 显示 STARTED 后点 Recheck。

详见 [0.5.5 删除与重部署实测](IFLOW_DEPLOYMENT_ACCEPTANCE.md)。

**审查提示**　Review 汇总需要判断的差异。File status 中的 Limited preview 单独列出无法完整渲染的文件，可直接从其他分类切入。运行侧的编译 Mapping JAR 可能在此列出。请展开 Source 里的原始映射查看实际字段变化。实验与校验值见 [真实验收](IFLOW_DEPLOYMENT_ACCEPTANCE.md)。

## 2026-12-18 · Diff 0.5.4 配置独立保存实测

原 Edge 合装插件，使用新增的独立实验副本。设计与部署均为 1.0.4，部署前运行 404，Manager 部署 22.61 秒并确认 STARTED。仅以原生 Configure 修改 ProcessDirect 发送方 Address，不发消息。通过独立设计下载、配置模型和 Monitor 返回的唯一运行工件内部 ID 交叉核对。默认值 A、配置 B、运行 B 时为 0 Source、0 Review 和 configured override。保存为配置 C，未重新部署，面板显示 A/C/B，0 Source、1 Review。直接用设计 ID 不能核对运行模型，需用 Monitor 对应的内部 ID。字母仅代表互不相同的实验值。

**修复**　比较读取配置后，在第二次 Monitor 查询期间从另一标签将配置恢复为 B。旧版仍显示 C，独立模型已为 B。旧版浏览器延迟工具在解除时还报告 route 已处理，故不以旧延迟作为准确时长。根因是保存配置不一定改变被检查的设计版本或部署标识。现在首次可读时在最终身份核对之后另读一次 Configure，逐键核对遮罩标记及面板使用的默认值与配置值，忽略返回顺序。值变化、身份异常或复查失败时清空结果。初次不可读仍显示参数不完整。遮罩和结构值只有显示级别的比较，不证明隐藏正文未变化。SAP 多次读取不是原子快照，最终回读后仍可能出现新保存。

**复验**　重载原 Edge 扩展，重复 A/C/B 并在比较中恢复 B。仅延迟第二次 Monitor 请求 13690 ms，不改响应。Computer Use 点击 Recheck 与原生保存，Playwright 控制时序、核实模型。界面显示 Configuration changed during comparison，旧摘要 0 项。解除延迟后再次比较至摘要可见 1376 ms，A/B/B，0 Source、0 Review。关闭测试标签并撤销实验运行部署，耗时 3.53 秒。五个隔离设计运行单项均为 404，四个数字版本复查为 1.0.4，地址与设计正文符合预期。无遗留请求拦截。

**回归**　增加 configureSaved 和 configureLost 两个失败分支，Chrome、Edge、Chromium 分别 115 项，Firefox 113 项，合计 458 项通过。Diff 和两个合装工作区官方七阶段通过。合装四浏览器入口与隔离复跑通过。此前 27 例在新增配置复读之前完成，未重复全量扫描。尚未完成当前版本的全部 Mapping、XSLT 和设计模型并发保存实测。

## 2026-12-17 · 原 Edge 追加验证

**Diff 0.5.4**　原 Edge 同号竞态通过。实验 B 比较前运行及保存版本均为 1.0.4。只在比较标签页的 JAR 请求出现后延迟下一次 Monitor 清单 GET，未替换请求内容或响应。在 Manager 重新部署，独立运行查询确认同号 STARTED、部署时间从 15:12:40.610 变为 15:14:16.372。延迟 18,678 毫秒后放行，页面显示 Design or deployment changed，摘要数为 0。解除延迟后从点击 Recheck 到新摘要可见 855 毫秒，显示新部署时间。撤销运行部署后再次检查，无运行记录、摘要为 0。此为浏览器控制时序的真实 SAP 操作。另在本地用流关闭失败复现 401 丢失，改为独立清理，保护 HTTP、登录页、令牌及超限诊断。JAR 外层 XML 限 24 MiB，解码归档限 16 MiB。

## 历史候选与操作提示 · 2026-12-17

**iFlow Diff Viewer 0.5.4** · XML 仅按 XML S 识别格式空白，保留 NBSP、CDATA 相邻空白与未知坐标变化。参数摘要统一遮罩 pwd 类键。移除和停止状态提示先核对 Monitor，启动中才建议等待。原 Edge 1.0.4 对 1.0.4 复查 776 毫秒，0 source changes、0 to review、configured override。撤销部署后清空旧结果。旧提示下真实观察到 DELETED / STOPPING，修正后只见无运行记录，新过渡提示由合成测试覆盖。实测修复 Draft 跨秒误报。SAP 两份导出中仅 metainfo.prop 第二行 UTC 时间注释变化也会触发 changed during comparison。sameDraftEntry 仅放行该行时间戳，保留首注释、换行和全部键值校验。修复前合成复现，修复后原 Edge 27 个 STARTED 精确选择全部返回结果，4 例跨秒，耗时中位数 1130 ms。独立校验 ZIP、JAR 的 CRC 和主清单 ID，5 例 iflw 字节不同，其中 2 例显示源变化。独立解析 XML 后，样本 2 的四个条件仅 id 改变，表达式文本一致。样本 19 仅有 18 个 waypoint 和 11 个 Bounds 差异。样本 3 有 value 变化，样本 8 有组件与属性变化。样本 27 原先误报 Source。两边各 118 个标准 dc:Point，两条边的拐点从 3→4 和 4→2，独立核对条件文本和去除几何及条件 ID 后的 XML。仅在分类时折叠已知类型的纯坐标中间点。保留端点、原始和聚焦对照，重新实测归入画布变化。尚未逐项核验全部语义。同号重部署已实测，完整资源变更与并发保存仍需真实验证。

下列旧版记录保留各自的验证范围。

0.5.3 在原 Edge 从当前编辑器和全局 Δ 读取 1.0.0 对 1.0.0。实验脚本两处 A→B 准确显示 1 项 Source，恢复后为 0。设计或运行身份有歧义则停。只折叠已知图形属性中的数值坐标变化，缺失属性仍可审查。三方参数展开才渲染，差异优先，每次 100 行。历史记录仍不能证明历史正文可读。 在当前搜索框按 Esc 先清词。读取 Draft 时复核二次导出。遇到保存或部署变化，等操作结束后重新比较。先核对三方参数，再看原始文件。

2026-12-13 · Zefeng Yuan · `feature/iflow-diff-viewer`

## 0.5.3 审查要点

按 Δ 进入 Deployment Diff。左侧是已启动的运行工件，右侧是已保存的设计。分类筛选先看 Source 与 Review，再检查 Configuration。查看参数摘要时，只要任一侧标识为敏感类型，三列同时遮罩。原始归档和代码可能仍有敏感值，分享前请脱敏。表头与资源路径在滚动时保留。中文输入法确认不会自动选中。遇到 ZIP 目录、路径或内容校验失败时请重新导出或重新读取。

只省略已识别图形父节点下的数字坐标。业务扩展中的 Bounds 属性保留。保存生成的 ID 仍需满足既有类型和无引用条件。相同版本号仍按实际字节比较，历史记录仅代表元数据。当前候选四浏览器各 108、108、108、106 项合成测试。上一版 Edge 合装版用两个包中的三条已启动流实际完成比较，另验证无可见部署。详见[验收记录](IFLOW_DEPLOYMENT_ACCEPTANCE.md)。

运行归档可以是单一平铺 Base64，或 SAP 的单个 content 加空 tags 结构。多个正文、混合正文、未知子节点都会停止比较。若出现错误，请先核对 Monitor 中的可见性，勿以版本相同代替内容校验。

## 怎样比较

若从源码构建，可直接使用构建生成的解压目录。在 Edge 或 Chrome 扩展页加载该目录。避免在同一个 SAP 标签页同时启用两份 CPI Helper。刷新已登录的 Integration Suite 页面，在 Plugins 中启用 **iFlow Diff Viewer**，再点浮动工具栏上的 **Δ**。默认关闭。

| 想看什么 | 怎么操作 | 结果范围 |
| --- | --- | --- |
| 部署前检查（默认） | 编辑器点 Δ 自动读取。全局入口按 Package 和 iFlow 选择，输入名称或技术 ID 后唯一命中可按 Enter | 左侧已部署 JAR，右侧已保存设计 ZIP。Added 表示下次部署会带入的文件，Deleted 表示只在运行归档中存在。需结合分类判断。未保存的编辑器内容不参与 |
| 复核部署与参数 | Recheck 重新读取，Show sources 更换对象或模式，Refresh 刷新包清单。展开 Externalized parameters | 显示设计默认、Configure 返回值和运行模型报告值。相等不代表显式配置。缺失、结构化或敏感命名的参数不推算有效值 |
| 同一 iFlow 的已保存版本 | 点 Show sources 后选择 Version history，再选包和 iFlow。表中指定 Baseline 和 Target，点 Compare | 默认选最近两个可用版本。只在两份设计的 ID 和版本均通过校验后展示文件差异 |
| 沿历史查找变更 | 搜版本、技术修订号、作者、时间或备注。Previous pair 和 Newer pair 移动到相邻版本对，Latest two 返回最新两版 | 每页 50 条，搜索覆盖完整清单。按技术修订排序，版本标签允许倒退。Refresh 重新核实选择，原修订缺失时要重新选 |
| 只开放历史清单的环境 | 点 Compare records。在正文请求失败时可显式选择 Review records | 仅按方向列出所选范围内的保存时间、作者和备注，可检索。此操作无法确认任何代码或配置差异 |
| 不同 iFlow | Different iFlows 分别选包、流程和版本 | 服务目录缺少设计实体时，选两条当前保存的流程可用 SAP 工作区的完整导出比较，限缺省参数值。按路径对比。两边各有一个不同路径的 .iflw 时，Flow models 可并排审查模型，不改文件状态 |
| 当前工作区结构 | Current models 选两条当前流程 | 组件标识、名称、类型和变体，连线端点及基本属性，外部化参数名称、类型和默认值。没有脚本、映射、完整 Adapter 配置或运行时配置 |
| 已留存的导出 | Local ZIPs 可拖入多份归档，或在不同流程模式单侧选择本地文件 | 仅在内存中处理，每个 ZIP 应为单个 iFlow。建议两边均只导出缺省值。切勿通过还原来获取旧版本 |

**任意两条历史修订的正文在已测租户仍不可读。** 同源登录可以读取版本管理。两个同源服务目录均未列出设计实体集，历史页会明确显示版本记录模式。四条真实 iFlow 的当前设计均已通过原生工作区下载及身份核对。没有要求用户配置密码、Service Key 或代理。实际可用范围取决于 SAP 同源服务及当前用户权限。

左侧为基准，右侧为目标。Swap 交换方向，Hide sources 展开审查空间。用状态筛选、搜索框、Previous 和 Next 定位变更块或包含搜索词的行。长文件可翻页。红色减号是旧值，绿色加号是新值。Review needed 可集中检查无法完整解析的资源。

- **Focused XML** 在解析成功的 XML 上排列属性、忽略部分缩进和 BPMN 画布坐标，保留节点顺序、文本、混合内容及备注。此视图相同仅表示经过上述处理后相同，不证明业务语义等价。
- **Raw files** 使用原文，标明 BOM、CR 与 CRLF。文件状态以原始字节为准。二进制和超限文件只给出字节比较结论，非 UTF-8 文本不做编码猜测。
- **Configuration** 按 Component、Adapter、Content Modifier 和 Parameter 分组。提取可确认的 BPMN ID、连接属性和扩展键值，以及 parameters.prop 或 parameters.properties 的参数行。参数续行和转义保持原文，不推算动态值。XML、XSLT、Mapping、Groovy 均可逐文件查看。没有推导 Groovy 执行结果或映射语义。
- 0.4.5 服务目录请求失败时显示 File access unknown，禁用文件比较，保留 Review records。Refresh 成功后重核选择。目录有效但没有设计集时仍可 Compare records。实测脚本区分 discovery 和 records，两种结果都不会当成历史正文通过。无长度头时逐块累计，超过 16 MiB 取消。模拟启停配额等待提前到首次停用前，正式插件无此等待。
- 0.4.4 拒绝数组形式的技术修订号或保存状态、带首尾空格或控制字符的版本号。收到过大响应头或 HTML 登录页时尽早取消正文。删除激活设置与关闭开关都会终止读取。模拟连续启停时曾触发 Chromium 同步写入分钟限额，第二次测试在新的配额窗口执行。正式插件没有增加等待或同步写入。
- 修改来源、关闭或禁用插件会清理审查结果。版本选择不含未保存的编辑器变更。历史版本号重复时，使用 Rev 技术修订号选择记录。只有最新已保存修订带可解析的保存时间且与工作区标识相符，才允许原生当前导出或当前模型比较。重复标签始终禁止按版本号下载。记录每次加载 50 项，搜索覆盖整个选中区间。缺少修订身份时不推测正文。草稿、非 versioned 状态和 active 别名无法作为已保存的版本。失败后可 Reload 重试，Refresh 重新读取清单。代码视图支持 F7 和 Shift+F7 在变化或搜索命中间移动。

## 部署比较的证据边界

- 使用 SAP 原生工作区与 Monitor 权限。当前范围为 Cloud Integration 的 IFLMAP、DEPLOYED 和 STARTED。没有可见记录时，无法单凭空列表断定未部署或无权查看。运行中间态、包不符、多个候选、身份字段缺失都会停止。没有对其他运行位置做等价性假设。
- loadDeployment 每轮先并发读取工件和运行清单，再并发读取四份材料，完成解包比较后重新读取两份清单。工作区按包、工件、实体、技术名、标签和 modifiedAt 核对。Monitor 还需 artifact.package.id、运行 ID、租户范围、部署时间和状态稳定。任一变化就丢弃结果。它不是 SAP 原子快照，复查之后的变化需要 Recheck。草稿状态显式显示 Draft，允许清单中保留数字版号，同时再导出一次并核对完整解包内容。唯一例外是源 parameters.prop 开头的 SAP 时间注释，已配置时每次导出可能变化。其他字节不稳时拒绝比较。
- EXCL_CONF 返回保存的设计默认值。IntegrationComponentsListCommand 提供运行标识，DownloadContentCommand 返回单个 Base64 JAR。两侧均核对 OSGi 主清单身份、路径、CRC 和唯一源码 .iflw。运行模型使用 View Deployed Artifact 的 /api/1.0/iflows/{runtimeId}，设计配置使用工作区 iPkgConfigure。顶层模型 version 不能当工件版本。配置读取单侧失败会标明 incomplete，存在明确身份冲突则整次失败。模型值只是采样值，配置单独更新而无时间戳变化时不能保证一致。没有解析机密、外部引用或消息上下文。
- 设计 ZIP 和 JAR 各限 16 MiB，JAR 外层 XML 限 24 MiB，解包后各限 32 MiB，最多 1,500 个目录项。原始差异按路径和精确字节计算，保留二进制变化、原路径和显示上限提示。聚焦 XML 辅助排版，Configuration 按组展示可提取属性，Raw files 可核对原文。参数表中的敏感命名遮蔽无法为源文件脱敏，切勿直接对外分享。
- Source 为可配对的源码文件变化，不推断操作者或业务影响。Configuration 只标记设计默认、Configure 和运行模型可互证的简单参数覆盖。Review 包含未知路径、无法确认含义的文件及其他参数内容差异。Save / layout 辨识可确认的画布排版、特定编辑器 ID 或单行时间注释，仍保留原文。Metadata 涵盖主清单与工作区文件。Packaging 仅标注已知包装路径、映射编译包和同一 JAR 中与源码逐字节相等的运行副本。运行副本绝不替代源码。配置组排除运行副本。运行侧 externalconfig.prop 与 parameters.prop 字节完全相同时按包装副本标识，其他情况待审。聚焦视图只在具有唯一 ID 的图形、边组成的 BPMNPlane 中按 ID 排列，保留流程步骤和路径点顺序。未被引用且符合已验证格式的时间标识只影响归类，原文件仍可查。零 Source 不能单独证明无变更，需要核对 Review、配置和其他分类。
- 内部 Web UI 接口来自一次真实 Cloud Integration 环境。参考 [SAP KBA 3448857](https://userapps.support.sap.com/sap/support/knowledge/en/3448857)。接口变动、权限不足或响应异常时保留失败信息。无新增主机权限、服务端、AI、外部凭据或本地设计缓存。部署比较仅发同源 GET，旧版记录路径仍单独使用只读 REPORT。

## SAP 历史正文的证据边界

2026-12-13 在 SAP Business Accelerator Hub 逐项核对了 [下载 ZIP](https://api.sap.com/api/IntegrationContent/path/get_IntegrationDesigntimeArtifacts_Id___Id___Version___Version_____value)、[读取工件详情](https://api.sap.com/api/IntegrationContent/path/get_IntegrationDesigntimeArtifacts_Id___Id___Version___Version___)、[下载资源](https://api.sap.com/api/IntegrationContent/path/get_IntegrationDesigntimeArtifacts_Id___Id___Version___Version____Resources_Name___Name___ResourceType___Type_____value) 和[包内读取工件](https://api.sap.com/api/IntegrationContent/path/get_IntegrationPackages___Id____IntegrationDesigntimeArtifacts_Id___ArtifactId___Version___ArtifactVersion___)。四处都写明版本参数用于读取当前版本。ZIP 参数原文为 “You can enter either active or the version name (e.g. 1.0.5) for retrieving the current version.” 官方文档没有承诺通过该参数读取任意历史快照，也未给出按 technicalVersion 导出的方法。

即使目录包含设计集，插件也只能尝试按版本号读取。历史正文成功用例使用了**额外具备旧版读取能力的模拟服务**，用来验证文件对比、选择和拒绝错版的逻辑。未在真实环境发现这样的服务。只返回当前版本的模拟服务会对旧版返回 404 或带当前文件的 200，两种情况都须拒绝展示差异。增加 API 权限或配置 Service Key 不能据此推定支持任意旧版。

归档只提供工件 ID 和版本标签，无法单凭它证明技术修订号。从 0.4.3 起，对所有远程文件和当前模型比较都在读取后复核 REPORT。只要有 SAP 来源，两个来源共用一次短期 CSRF 读取，每个工件只复查一次。工件和实体标识、技术修订、保存时间、当前状态都一致才共用一次下载。当前模型允许 Bundle-SymbolicName 后跟 OSGi 指令，仍严格匹配工件 ID 和版本。纯本地比较无需联网。历史标签重复、技术修订或保存时间改变、当前状态改变、复查失败或取消都会阻止显示结果。复查缩小并发改版造成的误判范围，无法代替 SAP 对历史快照的直接标识。

## 实现依据与限制

- [插件入口](../../plugins/iflowDiffViewer.js) 使用独立闭包、官方 globalToolbar、cpihModal 和 [作用域样式](../../plugins/iflowDiffViewer.css)。Manifest 仅添加插件 JS 和 CSS。沿用现有 JSZip、Ace DiffProvider 和浏览器的 DOMParser。无新依赖、后台进程、跨域授权或业务写入。
- 包及工件沿用 [Command Palette](../../scripts/commandPalette.js)，复用 cpihTenantBase。历史采用 [Version History](../../plugins/versionHistory.js) 的空请求体 PUT 加 `versionhistory=true&webdav=REPORT`，按 technicalVersion 排序。CSRF 读取参照 [common/tools.js](../../common/tools.js)。永不请求 UPDATE。工作区接口来自现有 CPI Helper 与 SAP UI，可能随 UI 更新而变化。
- 当前模型沿用 [CPI Explorer](../../plugins/cpiExplorer.js) 的普通设计 GET，路径为 `/api/1.0/workspace/{workspace}/artifacts/{artifact}/entities/{entity}/iflows/{technicalId}`。校验 propertyViewModel.manifestContent 的 Bundle-SymbolicName 和 Bundle-Version。不使用编辑器的顶层 version。任一标识不符、关键集合不完整或无权限则停止。
- 完整导出使用 [SAP Project Piper 的实现](https://github.com/SAP/jenkins-library/blob/master/cmd/integrationArtifactDownload.go) 对应的同源 `GET /api/v1/IntegrationDesigntimeArtifacts(Id='…',Version='…')/$value`。单引号按 OData 转义，拒绝跳转、HTML 登录页、非成功响应和无效归档。租户 ZIP 的清单主段必须提供唯一的 Bundle-SymbolicName 与 Bundle-Version，且匹配所选流程和标签。缺少非空 .iflw 的远程包也会被拒绝。只有本地文件允许信息缺失并提示核对。两侧并行，完全相同的租户来源只读取一次。
- 每侧 ZIP 最高 16 MiB、展开总量 32 MiB、1,500 条目。校验目录、路径歧义、重复、大小及 CRC。单文件超过 2 MiB 或 80,000 行时只按字节比较。XML 超过 1 MiB、带 DTD、过深、过复杂或格式错误时提示。先剥离相同前后缀，再对中段对齐。中段合计超过 24,000 行、超长行或精确对齐失败时按行号排列，界面说明插入可能引起错位。每次最多渲染 180 行。
- 选择流程时与历史读取并行检查同源 OData 服务目录。先读取 `/api/v1/`，若明确缺少设计实体或目录 404，再检查 [官方工具栏](../../scripts/globalToolbar.js) 使用的 `{cpihTenantBase()}/odata/api/v1/`。每项超时 4 秒，读取 JSON 的 d.EntitySets 或 AtomPub collection 名。不跟随返回的外部链接。401、403、429、目录异常均停止设计发现并提示。两个目录均 404 才尝试主服务的带键读取。没有实体集时历史页只看记录。
- Different iFlows 在明确缺少设计实体时可用原生 SAP IFlowHandler 的 `GET {cpihTenantBase()}/api/1.0/workspace/{workspace}/artifacts/{id}/entities/{entityID}?attachment=true&downloadOption=EXCL_CONF`。只用于工件清单、最新已保存修订和 ZIP 身份都相符的当前文件。当前接口不支持指定旧版。重复标签禁止按标签下载。此模式只比较导出默认参数。运行覆盖值请看 Deployment Diff。
- 其他同源请求超时 45 秒。来源在弹窗内共享清单，错误不会被永久缓存，切换后过期响应不更新 UI。无业务数据写入扩展存储或发送到外部服务。导出文件可能含业务信息，请按本地数据规范保管。当前工作区模型不读取配置页面的合并值。

## 可重复验证

在本功能工作树执行以下 PowerShell 命令。测试使用安装好的浏览器和项目依赖，ZIP 包含运行文件、许可证、README 和安全说明。--packaged 从当前插件版本选择目录，启动前验证 manifest、插件 JS 和 CSS 与工作树一致。解包后逐个校验 CRC 和源文件字节。

```powershell
npm test
if ($LASTEXITCODE) { throw "Official tests failed" }
npm run build:iflow-diff-viewer
if ($LASTEXITCODE) { throw "Build failed" }
foreach ($browser in 'chrome','msedge','chromium','firefox') {
  $env:DIFF_BROWSER = $browser
  npm run test:iflow-diff-viewer -- --packaged
  if ($LASTEXITCODE) { throw "$browser failed" }
}
```

[Playwright 用例](../../tests/iflow-diff-viewer/check.mjs)在 0.5.10 的 Chrome、Edge 和 Chromium 上各通过 133 项。Firefox 使用 Node 22+ 和 Playwright Firefox 的临时配置与 BiDi 安装，跳过依赖 Chromium 内部扩展页面的禁用测试，通过 131 项。四浏览器合计 530 项。可另将 `DIFF_PUBLIC_SAMPLE` 指向 [公开样例仓库](https://github.com/SunitG72/SAP_CPI_iFlows) 的 `individual_iFlows/_1_Cricbuzz_Data_Aggregator.zip`，上一版样例文件 SHA-256 为 `53D2EF32F58FD0ECC2EFF09C30BC60D392146D94057D0F6675300BA729D1448A`。这项附加测试只在内存中的副本添加一行参数，断言恰有一个文件发生变化，其他组件组均未变。样例不打入扩展，测试不联网下载样例。

### 2026-12-13 结果

0.5.0 的发布判定和真实场景见[部署比较专项验收](IFLOW_DEPLOYMENT_ACCEPTANCE.md)。以下保留早期记录。

| 验证层 | 本次证据 |
| --- | --- |
| 本地 | 官方 npm test 七段通过，格式检查及 git diff --check 通过。[构建](../../tests/iflow-diff-viewer/package.mjs)校验 114 个文件。上游插件源码、Manifest、全局名称冲突、压缩代码与插件新增行检查未报错，另检查依赖不变、插件仅新增两项注册、两份变更说明存在，有三条数据流提醒均指向 OMG XML 命名空间常量，无对应网络请求 |
| 真实扩展 + 模拟租户 | 0.4.5 未启用可选公开样例，Chrome、Edge、Chromium 各 80/80，Firefox 78/78，检查了编辑器自动选流、相邻对和跨页历史、旧响应晚到、版本号复用、记录范围和方向、激活和 Chromium 系浏览器禁用、同流和跨包比较、混合来源、当前模型、权限和登录错误、限流、断网、异常内容、取消及恢复、版本漂移、重复路径、CRC、深色及紧凑视口。新增两条同源目录、三个版本六种有向选择、重复标签、错版 200、清单歧义、缺模型、原生导出及晚到目录。另模拟只提供当前版本的服务、下载过程中版本号重用、修订变化、时间变化、复查拒绝及取消。未发现非预期网络请求、脚本错误或遗留标签页。预期 HTTP 故障会产生浏览器资源加载日志 |
| 本地性能 | 各浏览器各一次，两份约 13,000 行本地合成文件，从点击 Compare 前到末行变化可见，Chrome 66 ms、Edge 72 ms、Chromium 69 ms、Firefox 136 ms。模拟 500 条修订从点 Previous pair 前到选中断言通过依次为 131、134、126、141 ms。含 Playwright 等待，各一次，不含 SAP 网络耗时，不能推算线上耗时或稳定提升比例 |
| 登录 Edge，只读接口 | 清单返回 30 个包，样例包 4 个 iFlow。旧页初次原生历史对话框报错，同会话新页面重试成功，REPORT 200 返回两条 versioned 记录。两份当前设计的清单标识和版本都匹配，分别看到 13 与 15 个形状、各 7 条连线、17 与 14 条参数记录。真实旧版标签 1.0.12 的技术修订是 1，当前标签 1.0.1 的技术修订是 2。工作区原生仅默认值导出在浏览器内存中验证成功，未保留设计内容 |
| 登录 Edge，历史与当前导出 | 样例包 4 条流程的 REPORT 及当前导出均为 200。共 10 条保存记录，分布 4、2、2、2。其中一个流程技术修订 2、3、4 共用当前版本号，保存时间不同。四份 ZIP 的工件 ID 和版本均匹配，各含 1 份 .iflw、2 份属性文件，Groovy 数量分别 0、1、3、9。另一次请求在原生下载中使用 WebDAV Label 指定旧版，HTTP 200 但清单仍为当前版，已排除此路径 |
| 登录 Edge，历史正文阻塞 | 两个同源服务目录实际均仅 25 个实体集，没有 IntegrationDesigntimeArtifacts。第二个服务的 $metadata 有 135 个实体集且包含设计集，但两版带键读取都返回 404，提示找不到实体集或函数。主服务也返回 404。独立 API 主机个人会话认证失败。原生历史只有记录、还原与关闭，未调用还原。未使用密钥。参考 [SAP 版本说明](https://github.com/SAP-docs/btp-integration-suite/blob/main/docs/ISuite_Integrations_APIs/versioning-of-artifacts-cb536a3.md) 和 [设计 API 说明](https://github.com/SAP-docs/btp-integration-suite/blob/main/docs/ISuite_Integrations_APIs/integration-content-d1679a8.md)。未找到仅凭给当前用户增加角色即可启用该路由的依据 |
| 登录 Edge，另外两种读取方式 | 原生 REPORT 200 仅含六个记录字段，未提供 Link、Content-Location 或历史文件地址。按 SAP 原生批量下载动作对一条样例读取，返回 201，内存中检查共 9 个条目、1 个 .iflw、1 份匹配当前版本的清单、0 个嵌套归档。没有历史快照。该下载动作只用于调查，插件没有新增 POST |
| 登录 Edge，整包导出 | 依据 SAP 原生 onExportPackage，先执行导出检查，再只读 GET 工作区的 `?export=true`，均返回 200。90,960 字节，8 个顶层条目。通过 ZIP 文件头识别 4 个无扩展名的内嵌归档，各自解开后共 4 个 .iflw 和 4 份清单，工件 ID 和版本全部匹配当前工作区。样例有 10 条保存记录，未发现额外旧版模型或历史下载链接。参见 [SAP 整包导出说明](https://github.com/SAP-docs/btp-integration-suite/blob/main/docs/ISuite_Integrations_APIs/exporting-integration-packages-95c0299.md)。仅在浏览器内存中检查，未将整包导出接入插件 |
| 0.4.5 当时未完成 | 原 Edge 仍安装第一款插件开发版。以上真实证据来自 SAP 页面与直接只读请求，没有在该会话中安装并点击本版 Δ 完成端到端对比。未实测真实受限账号、可读取历史 ZIP 的其他租户或生产大包。未提交或发布 |

Firefox 的临时配置与原版 2778ea9 对照，原版可复现公告 markdownit 和图标字体两类共三条诊断。0.4.5 Firefox 模拟坏 XML 产生 66 条符合特定位置和内容的解析消息，插件将对应文件标为待审查。没有把这些消息算作零控制台输出。原有核心和第三方库未改动。

本地预览 ZIP 的 SHA-256 为 `FA5B03249FC21588BFA5AD37B54FA05C8FFB2C06D63B7582D2760A633BFEC036`。使用固定时间戳和排序，连续两次构建结果逐字节一致。

截图位于本地 `test-results/iflow-diff-viewer/`，均为测试数据。不得在交付物中附带真实接口内容、登录信息或租户地址。

## 继续调查的条件

需要核实一个实际返回非当前修订设计的 SAP 原生只读请求，或获取 SAP 对此能力的正式说明。以用户原有会话读取两个已经存在且均非当前的修订，用修订标识以及已知的脚本或配置改动分别核对。重复版本号的样本还需确认如何区分各次保存。不能把 HTTP 成功、列出版本、下载当前包或运行时副本作为该项通过的依据。已整理[给 SAP 的技术问题草稿](IFLOW_DIFF_VIEWER_RELEASE.md#sap-history)，未对外发送。

## 真实 BTP 验收入口

在已有唯一匹配编辑器的授权测试浏览器启用本版。开发测试时设置 CPI_IFLOW_URL 和 E2E_CDP_PORT 并运行 `npm run test:iflow-diff-viewer:live`。默认核实已安装版本、技术 ID、左右标签、STARTED 和文件数。DIFF_LIVE=clean 另外要求零 Source 和 Review，lab 仅用于同号 Seed B → A、XSLT A → B 及两个专用文件的四项已知对照。history 仅用于将来能读到非当前设计正文的环境，需三次保存，两条旧记录不能冒充正文。测试连接选项不属于产品要求。

### 旧版能力专项

- [ ] 加载本版开发目录，单独启用插件。在包列表和编辑器检查 Δ、默认选择、关闭、重开、禁用，核对扩展错误和控制台。
- [ ] 用两条已保存的不同流程在 Current models 下核对 ID、版本、组件、端点和默认值，对比 SAP 原生设计页面。确认界面明确提示范围。
- [ ] 在当前环境用 Different iFlows 核对当前文件和缺省参数。另在允许完整设计读取的租户核对两个历史版本、当前与历史、跨包不同流程。与对应原始 ZIP 的清单和文件逐项核对。对缺失设计实体集的环境，另核实 Compare records 的提示、顺序、检索以及零正文请求，留存的导出仅作辅助。不得执行还原、部署或保存来制造差异。
- [ ] 选真实样本检查脚本、映射、外部化参数、布局变化和二进制资源。核对 Raw files 与 Focused XML，确认无法解析的文件没有被省略。
- [ ] 用受限测试账号检查无权访问时不绕过权限，关闭后不保留结果。检查断网、限流或重新登录后可恢复，确认没有向第三方发送设计内容。

## 上游发布前

请参阅[发布审查材料](IFLOW_DIFF_VIEWER_RELEASE.md)。目前仅为本地开发预览，真实历史正文和上游维护者讨论均未完成。
