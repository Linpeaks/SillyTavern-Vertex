# Vertex / Gemini 调查与变更总日志

本日志是本工作区有关本次调查的唯一汇总记录。后续每轮对话追加条目，保留历史结论及其证据等级；出现新证据时追加更正，不把旧推断改写成已证实事实。

## 记录规则

- 每轮记录：用户目标与补充、授权范围、调查结论、实际修改文件及原因、执行的验证和结果、未验证项、Git 状态、下一步。
- 业务修改先给出具体方案，取得用户确认后实施。记录文档、隔离复现和本地 Git 管理已由本轮用户要求授权。
- 实现按独立问题分别提交；同一提交包含相关日志。不得把网络、模型参数、工具解析、预设调整混成一个修复。
- 不记录凭据、服务账户私钥、Authorization、真实提示词、聊天正文或工具参数正文。账号与项目标识在记录中省略。
- 本地提交用于追溯；没有要求时不推送任何远端。原始 data、config.yaml、预设及插件保持独立，不用强制添加方式纳入 Git。
- 修复后以 git revert 精确撤销对应实现提交，保留后续历史；不使用 reset --hard 或 clean 清理用户文件。

## 001 · 2026-10-18（Asia/Shanghai）· 初始调查

状态：调查完成，业务修改待用户确认。当前未修复生产代码，未调用 Google 模型生成。

### 用户输入及边界

1. 用户提供原生 Vertex streamGenerateContent 在 node-fetch 抛出 system / ECONNRESET / socket hang up 的堆栈。旧仓库曾加 HTTP/2 PING（15 秒，后改 30 秒）并改善过问题；后续多次修改出现空回复等问题，已删除旧仓库并重新克隆官方代码。
2. 要求谨慎调查、分析、规划、详细解释后确认修改；统一记录每次对话的结果及原因，并用 Git 管理。
3. 本轮补充：网络使用 TUN；预设为防截断，把正文放在工具调用里；尚无可见文字时失效。未提供稳定的断开秒数。
4. 本轮不重建旧仓库，不推断旧补丁实现，不修改业务代码、配置、用户数据、预设或插件，不启动/重启 SillyTavern，不进行付费生成。

### 基线

| 项目 | 实测结果 |
| --- | --- |
| 工作区 | D:\AIsoftware\SillyTavern |
| 应用版本 | package.json: 1.19.0 |
| 原始分支 / HEAD | release / 06bde939fb1e9c4c8d8641d810f0a916b5bce127 |
| 原始工作区 | git status --porcelain=v1 无输出，已跟踪内容干净 |
| origin | 官方 SillyTavern/SillyTavern GitHub 仓库 |
| 远端核对 | git ls-remote: release 为同一 SHA；staging 为 ad29cbda62e92f145e44d7a10398a38af22ca986 |
| staging 对照 | 本地 origin/staging 与远端 SHA 一致；所检两个后端文件仍未把 Argon 接入思考判断/转换，不能靠盲目切 staging 解决 |
| 调查分支 | codex/vertex-gemini-investigation |
| 本轮命令使用的 Node | v26.1.0；不等同于已核实真实运行的酒馆进程环境 |
| 安装依赖 | node-fetch 3.3.2、proxy-agent 6.5.0 |
| 正式 Jest 运行器 | tests/node_modules/jest/bin/jest.js 不存在；没有安装依赖或宣称全套测试通过 |
| AGENTS | 初始未发现适用父级/仓库 AGENTS.md；本轮新增根目录记录规则 |

只读取必要设置字段，未输出密钥或聊天内容：

- source=vertexai，model=gemini-4-argon，auth=full，region=global。
- stream_openai=true，reasoning_effort=high，show_thoughts=true，max_tokens=65535。
- function_calling=true，tool_reasoning_mode=disabled，custom_prompt_post_processing=merge_tools。
- reverse_proxy 为空；config.yaml 的 requestProxy.enabled=false、enableKeepAlive=false。
- 本次命令进程没有检出相关 HTTP_PROXY / HTTPS_PROXY / ALL_PROXY 环境变量。不能据此推断酒馆真实进程环境或排除 TUN。
- config.yaml 的 gemini.apiVersion=v1beta 只用于 AI Studio 分支；当前原生 Vertex 的 URL 在代码中写为 /v1。
- config.yaml 和 data/default-user/settings.json 均由 .gitignore 忽略。
- CIM 进程查询被当前环境拒绝，因此未取得酒馆进程命令行。没有为此更改系统权限或进程。

### A. ECONNRESET：证据、推断与未知

**已证实的当前代码路径**

浏览器设置 → /api/backends/chat-completions/generate → sendMakerSuiteRequest → node-fetch → Node https.request（HTTP/1.1）→ 当前网络路径/TUN → Google；响应再通过 forwardFetchResponse 管道转发。

- src/endpoints/backends/chat-completions.js:454、673、733、740、787：认证后创建 AbortController，建立 Google 请求，流式时转发，外层捕获通信异常。
- node_modules/node-fetch/src/index.js:64-65、94、107-109：底层使用 http/https.request；请求 error 被包装成用户提供的 FetchError。
- 当前这条生成路径没有 HTTP/2 session、PING 定时器或自动重提交循环。
- src/server-main.js:100-101 与 src/request-proxy.js:19-55：全局 HTTP Agent 与显式代理按配置建立。enableKeepAlive 是连接复用相关设置，不是在活跃生成中定期发 HTTP/2 PING 的等价开关。
- src/util.js:791 的 makeHttp2Request 虽然已存在，但未被当前生成路径调用。它缓存完整响应、缺少取消与完整清理，且 :path 只取 pathname 会丢 query，不适合直接拿来替代 SSE 请求。

**堆栈含义**

用户堆栈在 ClientRequest / TLSSocket.socketOnEnd 和 fetch await 处，强烈指向收到完整 HTTP 响应头前连接提前关闭。Node 官方文档将这一阶段的提前关闭列为 socket hang up / ECONNRESET。它没有携带 HTTP 状态码，不能等同于 400 参数错误、429 配额错误或“模型返回空候选”。

这是对这份堆栈的阶段判断；不能据此断言某个网络设备发送了 RST。用户看到无文字也不能单独证明无 SSE、无 thoughts 或无 functionCall。

**当前较合理的假设**

TUN / 出口节点 / 中间设备 / Google 边缘链路在较长静默阶段断开连接。旧实现加 PING 后有改善，是支持该假设的用户经验，尚非本轮实测因果证据。模型长思考与长工具参数生成都可能拉长等待。

工具正文默认不必逐字返回。当前请求构造没有启用 streamFunctionCallArguments，而 Google 的工具参数分片需要明确开启。因此“流式请求”并不保证工具参数生成期间持续有正文可见。

**仍然未知**

- 请求提交至出错的真实毫秒数；是否集中于某个固定时长。
- 出错请求是否收到响应头、多少上游字节、是否先返回过思考块/工具相关块。
- TUN 节点空闲策略、Google 服务端执行超时/负载、具体断开方。
- 15 秒与 30 秒哪一种更适合此链路；无法仅凭当前堆栈认定 30 秒过长或 15 秒过频。
- 旧实现空回复的确切原因；旧代码不在本工作区，不能进行归因。
- 协议 PING 只能维持/探测 HTTP/2 连接，不保证重置服务端单请求执行时限或每层代理的应用读取时限。

官方依据：[Node HTTP 生命周期](https://nodejs.org/api/http.html#httprequestoptions-callback)、[Node HTTP/2 PING](https://nodejs.org/api/http2.html#http2sessionpingpayload-callback)。另通过 Context7 查询 /nodejs/node 的 HTTP/2 文档交叉核对。

### B. Gemini 4 思考等级：已定位两处独立遗漏

完整原生链路：

1. public/index.html:2164 提供 Auto / Minimum / Low / Medium / High / Maximum。
2. public/scripts/openai.js:7179 将选择存进 oai_settings.reasoning_effort；设置映射位于 :395。
3. :2545 getReasoningEffort 对 Vertex 直接返回原选项；:2820-2821 将 include_reasoning 和 reasoning_effort 写入请求。
4. src/endpoints/backends/chat-completions.js:526 的 isThinkingConfigModel 仅接受指定 2.5 与 3 系列；Argon 不匹配，因此 :603-621 整段 thinkingConfig 构造不执行。
5. src/prompt-converters.js:1182-1325 的 calculateGoogleBudgetTokens 同样没有 Argon 分支，对其所有等级返回 null。仅修复第 4 步仍不够。
6. 因整段配置被跳过，includeThoughts 也没有按“显示思考”设置传给 Argon；这与模型是否进行内部思考是两件事。

隔离执行当前真实函数确认：Argon 的六个等级 × thoughts 开关，共 12 个组合均未生成 thinkingConfig；前端选项本身能原样通过。在原生代码路径下，“界面 High”不等于 Google 收到 High。

Google 当前文档规定 Argon 使用 LOW / MEDIUM / HIGH，默认 MEDIUM；thinkingBudget 和 MINIMAL 不适用。因此合理推断：未被扩展另行改写的当前原生请求使用服务端默认等级。尚未抓取用户真实生成请求，也未实测模型实际计算量。

建议映射（待批准）：

| 酒馆选项 | Argon thinkingLevel |
| --- | --- |
| Auto | 不显式发送等级，让服务端决定，当前官方默认 MEDIUM |
| Minimum | LOW |
| Low | LOW |
| Medium | MEDIUM |
| High | HIGH |
| Maximum | HIGH |

不得直接套用 Gemini 3 Pro 分支，因为该分支会把 Medium 转为 Low；不得改成按 max_tokens 百分比计算 Argon thinkingBudget。显示思考开关只控制是否请求展示思考摘要，不代表禁用内部思考。思考等级也不是固定 token 数或固定耗时。

官方依据：[Google Cloud Argon 开发指南](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/guides/gemini-4-argon?hl=en)、[Gemini 思考参数](https://ai.google.dev/gemini-api/docs/generate-content/thinking)。

### C. 工具正文及“空回”边界

本轮必须保留用户现有“正文位于工具调用参数”的工作方式。

1. **纯工具回复合法。** 非流式分支 :771-780 在没有文字但存在 functionCall 时不会判为空回；隔离执行通过。流式文字提取返回空字符串也属正常，public/scripts/openai.js:3185 另交 ToolManager.parseToolCalls 处理。
2. **完整工具返回有现成路径。** public/scripts/tool-calling.js:534-552 接收 Google functionCall 和 thoughtSignature；实测完整调用的 args.body 与签名被保留。
3. **不能随手打开参数分片。** Google 支持 streamFunctionCallArguments 后返回 partialArgs / willContinue，但当前 ToolManager 每遇到一个 functionCall 就新增调用，没有对应的参数重组机制。两个合成分片被解析成两个调用，args 未重建。因此该功能不纳入此次最小保活修复。
4. **保活不得依赖文字非空。** 以实际收到上游响应数据和请求是否仍活跃为依据，覆盖长思考、长工具参数等待，以及收到部分内容后的再次静默。
5. **forwardFetchResponse 的 await 不代表流已结束。** src/util.js:732-779 只调用 pipe 并注册事件，Promise 随即返回。隔离测试证实返回时上游和下游都尚未结束。若 HTTP/2 补丁在这之后的 finally 销毁 session，可能导致截断/空回复。这是当前可证明的集成风险，不是旧补丁错误的鉴定。
6. **错误必须保持为错误。** 流中途断开时不能正常 end 后当作完成；不能把合法工具回复错判成空回后自动补发。请求取消也要覆盖等待期和已开始转发期。
7. **传输 PING 不是 SSE 内容。** 不向回复插入伪文字、伪候选或伪工具调用来保活；不改变工具正文、签名或现有执行语义。

官方依据：[Google Cloud 工具调用与参数流式](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/tools/function-calling)、[FunctionCallingConfig](https://docs.cloud.google.com/gemini-enterprise-agent-platform/reference/rest/Shared.Types/FunctionCallingConfig)。

### D. 邻近兼容性问题：登记，暂不扩大本次修改

以下不是 ECONNRESET 的已证实原因：

- Argon 未纳入 noSamplingModel，仍传 temperature/topP/topK/candidateCount。官方迁移指南建议移除对应不适用参数；参数问题通常应看 HTTP 错误，不能拿来解释当前无状态码的 socket 关闭。
- convertGooglePrompt 的 noPrefillModel 未包含 Argon；合成 assistant 尾消息仍变成 model 尾消息，存在触发 API 校验错误的风险。调整尾消息语义可能影响用户工具预设，需独立处理。
- :577 的普通文本签名注入仅识别 Gemini 2.5/3，Argon 的普通文本历史签名会丢失。但 :556 的已有工具调用签名不受该判断限制，本轮确认能保留，不能笼统说“Argon 工具签名全丢了”。
- 流式文字提取 :3237 / :3246 只取筛选后的第一个 part，可能漏掉同一块的其他文字；本轮只静态登记，没有复现用户因此空回。
- 当前原生 Vertex /v1 没有新长输出 continuation 接续实现；当前用户 max_tokens=65535，未要求扩展超长输出，也不因此修改 API 版本或加入接续请求。
- 插件能通过 CHAT_COMPLETION_SETTINGS_READY 修改请求（public/scripts/openai.js:3146）。未审计全部第三方插件，也未证明上述原生路径等于用户浏览器最终线路。

### E. 本轮验证及限制

| 验证 | 方法与结果 | 证明范围 |
| --- | --- | --- |
| Git 基线与官方分支 | status、log、ls-remote、staging 的定点 git grep | 当前源代码基线，非所有插件状态 |
| 请求构造 | 从源码提取真实函数进入 Node VM，替换认证/网络，48 组：4 模型 × 6 等级 × 2 thoughts；每组单次模拟提交 | Argon 配置缺失，旧模型对照正常；非真实浏览器/Google 服务 |
| 前端等级 | 真实 getReasoningEffort，4 模型 × 6 等级，共 24 次断言 | 原生 Vertex 映射原样传递 |
| 工具非流式返回 | 合成完整 functionCall，真实端点函数 | 没有普通文字也能接受，不判空 |
| 工具流式解析 | 真实 parseToolCalls 与私有合并方法，工具支持判断隔离为 true | 完整 args/签名保留；非插件展示体验 |
| 参数分片负例 | 两个同一调用的合成 partialArgs | 被当作两个调用，不应直接启用 |
| 转发生命周期 | 真实 forwardFetchResponse + PassThrough | await 返回早于流结束；后续数据仍可到达 |
| 历史边界 | 真实 convertGooglePrompt + 合成消息 | Argon 文本签名遗漏/尾 model；已有工具签名保留 |
| ECONNRESET 局部复现 | 本地 HTTP 服务在响应前关闭 socket；已安装 node-fetch 调用一次 | 得到 system / ECONNRESET / socket hang up，验证错误类别，未复现真实 TUN 故障 |
| Google 非生成探测 | 只建立 HTTP/2 session，默认正常证书校验，发 1 个协议 PING；不发送 HTTP 生成请求/凭据 | ALPN=h2，authorized=true，PING ACK 约 175ms，总约 745ms；只证明此刻可连接/确认 |
| 代码范围核对 | 生产目录、依赖清单相对原始 SHA 的 git diff 无输出 | 本轮未修改业务代码 |

测试脚本不 import 整个应用、不会启动酒馆，也不读取聊天/密钥。基线脚本的断言刻意验证当前缺陷，未来修复后其中部分断言应失败；它是调查复现，不应误作修复后回归测试。

未完成：长时间生成实测、真实 TUN 断开定位、15/30 秒 A/B、真实服务端思考等级/耗时比较、浏览器工具正文显示与预设插件完整端到端、Windows 真实酒馆进程环境、完整 Jest 套件。本轮真实模型生成次数为 0。

### F. 待确认的最小实施方案

**阶段 1：只修复 Argon 思考配置，独立提交。**

- 修改 src/prompt-converters.js 的 Argon 专用等级映射，以及 src/endpoints/backends/chat-completions.js 的已知模型支持判断。
- 明确匹配本次模型 ID；不泛化到所有未知 Gemini 4/未来模型。
- 使用上表映射，保留 includeThoughts 语义；不发送 Argon thinkingBudget，不动 Gemini 2.5/3 的现有映射。
- 新增真正面向修复的请求体与转换回归：六等级、thoughts 开关、Vertex/AI Studio 共享构造边界、旧模型对照、完整工具调用保持。
- 不更改用户预设、已保存的 High 或 max_tokens。实际 High 生效后耗时可能变化，必须与网络改动分开观察。

**阶段 2：原生 Vertex HTTP/2 保活与生命周期，另一个提交。**

- 建议新建职责单一的 src/vertex-http2.js，由当前 Vertex 原生 Google 分支小范围调用。提供可关闭的配置开关，默认策略在确认后落地；回退开关只影响后续手动请求。
- 仅适配原生 Vertex；AI Studio、OpenRouter、自定义反向代理继续走既有路径。不得替换全局 fetch 或全局 Agent。
- 提议静默间隔 30000ms。请求仍活跃且一段时间没有上游响应数据时发标准 PING；持续有上游数据时不额外发。不能看到第一个字符/HTTP 响应头就永久停止保活。
- 同时最多一个待确认 PING，记录 ACK / 失败；不因一次迟到的 ACK 自动重发生成。PING 频率不是整体生成超时。
- TLS 主机名与证书校验保持启用。URL 的 pathname 与 search 必须完整保留，尤其 alt=sse。
- TUN 沿现有操作系统网络路径。若未来启用显式 HTTP/HTTPS 代理，要支持 CONNECT、认证和 bypass 语义；不能因 http2.connect 不使用 globalAgent 而静默直连。其他未支持代理类型必须在发请求前明确选择旧路径或报告不支持，不能绕过。
- 每个生成请求独立持有 session/stream；清理以真实上游流结束、异常、用户取消、浏览器断连为界。取消覆盖握手前、等待响应头、已输出/工具等待期；所有路径清理定时器、监听与 socket。
- 明确传递非 2xx 状态、响应前断开、流中断、GOAWAY、RST_STREAM。流中断不能伪装正常完成，合法纯工具结果不能判空。
- 成功路径透传原始 SSE 字节，保留背压和 functionCall/签名；不新增工具分片协议，不插入伪回复。
- 生成提交至多一次；任何提交后的网络异常均不重试、不换协议补发。协议选择必须发生在生成请求发送前。
- 诊断仅记录请求关联 ID、模型、有效思考等级、传输模式、代理类型、连接/响应头/首数据/末数据耗时、字节数、PING/ACK、终止原因。不得打印密钥或正文。

**阶段 2 的验收矩阵（未来执行，本轮未跑）：**

1. 响应头前静默超过两次 PING 周期后成功。
2. 首块后再次长静默，再返回完整工具正文。
3. 只有 functionCall、没有 text，也正确完成且签名保留。
4. 正常文字/思考/工具混合，拆分 SSE 边界、长工具参数、大数据背压。
5. 400/401/403/429/500 等 HTTP 错误不变成空回复；沿用必要的前端鉴权状态处理。
6. 响应头前 socket 断开、流中断、RST_STREAM、GOAWAY、PING 不确认。
7. 各阶段取消/浏览器关闭；无额外生成提交，无悬挂 timer/session/监听。
8. HTTPS 证书错误必须失败；显式 HTTP/HTTPS CONNECT、代理鉴权失败、bypass 路径。
9. 普通 HTTPS 与 HTTP/2 选择边界正确；反向代理/其他提供商没有行为回归。
10. 同时多个请求相互独立；多轮结束后连接/定时器数量回到基线。

先用本地可控服务与测试证书完成故障注入，避免对真实 API 连续付费试错。通过后，优先利用用户下一次正常长工具正文聊天的脱敏诊断验证 TUN 实际链路；如果要由助手另行发起真实生成，先明确次数、输出限制和授权。不会为了“验证”自动重发旧请求。

**暂不实施**：阶段 D 的兼容性扩展、工具分片重组、自动续写/自动重试、全局超时改造、Node 升降级、网络代理/系统设置变更。

### G. 本轮实际修改和 Git 记录

本轮实际仅新增：

- VERTEX_GEMINI_INVESTIGATION_LOG.md：本统一日志，含证据、用户补充、测试、方案与可复现代码。
- AGENTS.md：要求后续回合继续维护本日志、按问题提交、遵守当前待确认边界。

创建本地分支 codex/vertex-gemini-investigation。本条所在文档提交可用以下命令定位：

~~~powershell
git log --oneline -- VERTEX_GEMINI_INVESTIGATION_LOG.md AGENTS.md
git diff 06bde939fb1e9c4c8d8641d810f0a916b5bce127 -- src public tests package.json package-lock.json default
~~~

第二条命令在本轮交付时无输出。不推送 origin，不把 data/config.yaml 加入 Git。Git 引用写入起初被沙箱文件权限阻止，随后通过工具权限提升完成本地分支创建；这不是自动审批拒绝，也没有要求用户重复批准已授权的 Git 管理。

下一步等待用户批准阶段 1 + 阶段 2（分开实现、测试、提交）。当前尚未开始业务修复。

## 002A · 2026-10-19（Asia/Shanghai）· 授权实施与思考等级修复

- 用户要求：结合新的“测试消息成功、实际指令失败”日志，完成 ECONNRESET 与思考等级优化，谨慎、干净、简洁。本轮明确授权此前两阶段业务修复，不再等待重复确认。
- 新附件只提取技术元数据，没有把真实提示词、工具正文、凭据或项目标识复制进仓库。成功请求（附件 48-107 行）为非流式，STOP，输入 32 token、输出 13 token、总计 45，模型 Argon；失败请求（110-1085 行）为带 systemInstruction 和 function_declarations 的流式请求，tool choice=AUTO，在 fetch 处 ECONNRESET。两者 generationConfig 均无 thinkingConfig。日志证实运行服务也是 Node v26.1.0。
- 结论：短请求成功支持当时鉴权/模型可访问，不能外推长流式稳定；失败没有可用的精确耗时/收包信息。模型参数遗漏由真实日志再次证实，网络断开方仍未确定。
- 工作区起点 dc2d6b1f5；已有用户未跟踪目录 _claude/，保持原样且不暂存。只按明确文件清单提交。
- 实际修改：src/prompt-converters.js 增加精确 gemini-4-argon 映射；chat-completions.js 将该 ID 纳入 thinkingConfig；Auto/未知等级省略等级，min/low=LOW、medium=MEDIUM、high/max=HIGH。保留 includeThoughts 与其他模型行为，不修改已保存预设。
- 测试：扩展 tests/prompt-converters.test.js；新增 tests/google-request.test.js，从生产源码提取整个 Google handler，以假认证/网络隔离执行，核对 Vertex 与 AI Studio 请求体、旧模型、未知模型、纯工具正文和签名。
- 验证命令：在 tests/ 运行 node --experimental-vm-modules node_modules/jest/bin/jest.js --config jest.config.json --runInBand --verbose=false prompt-converters.test.js google-request.test.js。2 套件、184 测试全部通过，其中请求体矩阵实际覆盖两种提供商、六等级和两种 thoughts 设置。不是付费 API 或真实浏览器验证。
- 测试环境：用现有 tests/package-lock.json 执行 npm ci --ignore-scripts，未修改依赖清单/锁文件。Jest 起初被沙箱 realpath 权限阻止（换临时目录仍失败），通过工具权限提升后通过；该失败属于运行环境，不属于业务断言失败。
- AGENTS.md 更新当前已授权范围，后续继续按问题记录和提交。
- 本阶段以独立思考修复提交保存。下一阶段实现 Vertex 专用 HTTP/2 传输、取消/清理与脱敏诊断；不自动重试、不启用工具参数分片、不还原旧仓库复杂补丁。

## 002B · 2026-10-19（Asia/Shanghai）· 原生 Vertex 保活、生命周期与最终验证

状态：本轮授权的思考等级与连接保活优化已实现并完成本地验证，分开提交；没有重启用户服务，也没有调用真实模型生成。002A 的独立思考修复提交为 `6defa99ca`。001 中的“待确认”是历史状态，以本轮授权和实施记录为准。

### 实施范围与取舍

- 新附件证实短非流式成功与长工具流式失败并存，且两种请求都缺失 thinkingConfig。因此分别修复确定的参数遗漏和长期静默时的传输薄弱点，不把短请求成功解释为长请求网络正常，也不宣称已经定位具体断开设备。
- 新增单一传输模块 `src/vertex-http2.js`，只接入原生 Vertex。每次生成独立持有一个 HTTP/2 session 和一个请求，不设置生成正文的固定读取超时；仅 CONNECT/TLS/HTTP/2 建连阶段设置 30 秒超时。
- 默认上游静默 30000ms 后发送标准 HTTP/2 PING，收到数据则重新计算静默时间；首块之后再次静默也覆盖，持续数据流不额外 PING。同时最多一个待 ACK 的 PING，错误仅记录，不作为重交生成的依据。PING 不写入 SSE 正文。
- 保留 TLS 主机名和证书验证、URL query（包括 alt=sse）、原始响应字节及背压。工具调用参数、thoughtSignature、LF/CRLF 均原样透传；未引入行尾重写、工具参数分片重组或“空回复补发”。
- 复用现有 ProxyAgent 的代理/bypass 决策；HTTP/HTTPS 显式代理用 CONNECT，代理认证只发给代理。SOCKS/PAC、自定义 Agent/连接策略、私网过滤器及不适用端点在提交生成前选择原 node-fetch，不静默绕过。关闭开关也选择原路径并记录提示。已发送后的 ALPN、TLS、代理、GOAWAY、RST 或流错误不会切换协议补发。
- 取消监听绑定当前浏览器响应，覆盖建连、等待响应头和已开始响应；保留其他 socket 监听。新增转发函数等待真实流结束，再做清理，避免旧 `forwardFetchResponse()` 返回早于流完成而导致的集成截断风险。
- 正常结束关闭 session；异常/取消销毁请求、连接和响应流，移除本模块定时器及 abort 监听。非正常上游中断传递为下游连接错误，不伪装成正常部分完成。成功 GOAWAY 允许已接受的请求完成，拒绝当前请求或错误 GOAWAY 则失败。
- 不调整当前 HIGH、65535、预设、工具执行方式、代理节点、Node 版本或 API 版本。思考修复后 HIGH 会实际生效，耗时可能增加；等级不是固定 token 数或完成时限，PING 也不能突破 Google 的服务端执行时限。

### 实际修改文件及原因

| 文件 | 修改与原因 |
| --- | --- |
| src/vertex-http2.js | 新增专用 HTTP/2 单次 POST、空闲 PING、代理选择/CONNECT、生命周期和脱敏诊断；新增等待流真正结束的转发函数 |
| src/endpoints/backends/chat-completions.js | 原生 Vertex 接入新模块；按请求绑定取消；等待实际转发结束后清理；保留回退路径；原生请求/响应日志只输出元数据 |
| default/config.yaml | 记录 gemini.vertexHttp2.enabled=true 与 pingIntervalMs=30000 默认项；实际用户 config.yaml 未修改，缺省值由代码提供 |
| tests/vertex-http2.test.js | 本机 TLS HTTP/2、CONNECT、故障注入、保活、背压、并发及清理验证；可选真实 65 秒等待测试 |
| tests/vertex-endpoint.test.js | 本机 HTTP 客户端 → Express → 从源码提取的完整生产 handler → 真实新传输模块 → 本机 TLS 服务；验证集成、取消、断流、请求参数与日志脱敏 |
| tests/fixtures/vertex-http2/cert.pem、key.pem、README.md | 公开的合成 localhost 测试证书与配套密钥，专为回环测试生成，不是用户凭据；测试显式信任此证书，生产校验保持启用 |
| tests/google-request.test.js | 适配生产 handler 新传输接口与响应 close 事件，保留思考等级和纯工具回归覆盖 |
| tests/prompt-converters.test.js | 仅增加说明性的 ESLint 指令，避免 Playwright 规则误识别 Jest test.each；本阶段未再改思考映射实现 |
| VERTEX_GEMINI_INVESTIGATION_LOG.md | 汇总本轮实现、测试、限度、Git 与启用/回退方式 |

仅使用 Node 内置 http2/tls/stream 及现有 proxy-agent/node-fetch，未新增生产依赖。测试使用现有 lock 安装 tests/node_modules，并临时安装仓库 ESLint 所需插件（--no-save --package-lock=false）；根目录与 tests 的 package.json/package-lock.json 均无变更。

### 验证结果与证据等级

| 验证 | 实测结果 | 能证明什么 / 不能证明什么 |
| --- | --- | --- |
| Argon 请求矩阵 | 002A：2 套件、184 项通过；Vertex/AI Studio 两种构造、六等级、thoughts 开关，以及旧模型、未知模型、纯工具回复 | 修复真实生产请求构造；不是 Google 内部计算量或真实浏览器插件验证 |
| 本机传输与端点测试 | 响应前静默、首块后静默、持续数据、120k Unicode 工具正文、1MB 背压、CRLF 字节保持、签名、HTTP 错误、TLS/ALPN、CONNECT/认证、取消、RST、GOAWAY、PING 未 ACK/失败、六请求并发、回退路径与日志脱敏通过 | 可控服务上的真实 socket/stream 生命周期；不是用户 TUN 故障因果复现 |
| 完整单元套件（启用慢测试） | 22 套件，486 项全部通过，约 71.72 秒 | 包括默认 30 秒间隔下真实 65 秒响应头前等待：单个 POST、两次 PING、两次 ACK、完整返回、session 清理 |
| 最终兼容性/日志调整后的完整常规回归 | 22 套件，485 项通过，1 项慢测试按默认设置跳过，约 7.90 秒 | 最后补充的自定义 TLS/DNS/连接 Agent 回退与诊断请求 ID/模型/等级关联也通过；没有声称最后这次再次执行慢测试 |
| ESLint | 对所有变更 JS 使用仓库实际配置，退出码 0 | 静态检查通过；Playwright 误识别 Jest test.each 仅在对应测试文件加有原因的局部规则说明 |
| 当前网络 Google 非生成探测 | 用新生产模块向 https://aiplatform.googleapis.com/ 发一次无凭据根路径 POST：HTTP 404，1561 bytes，连接约 480ms、响应头约 1219ms、末数据约 1221ms，eof/rstCode=0 | 当前网络可通过新模块完成 Google TLS/HTTP/2 请求；不是模型生成，不验证长 TUN 稳定性、付费鉴权或真实工具展示 |
| Git/范围核对 | diff --check 通过；用户配置、data、public、扩展、依赖清单与锁文件均未纳入更改；只暂存明确清单 | 保留用户原有未跟踪 _claude/；不将其正文或凭据加入日志/提交 |

本轮助手发起真实模型生成次数：**0**。未执行 Playwright 浏览器套件，未启动/重启酒馆，未声称真实预设长正文已经端到端通过。

主要复现命令（PowerShell，测试在 tests/ 目录运行）：

~~~powershell
# 常规完整单元测试
node --experimental-vm-modules node_modules/jest/bin/jest.js --config jest.config.json --runInBand --verbose=false --silent

# 可选：含真实 65 秒等待的完整套件；不会调用 Google
$env:VERTEX_LONG_IDLE_TEST='1'
node --experimental-vm-modules node_modules/jest/bin/jest.js --config jest.config.json --runInBand --verbose=false
Remove-Item Env:VERTEX_LONG_IDLE_TEST
~~~

仓库根目录静态检查：

~~~powershell
node tests/node_modules/eslint/bin/eslint.js --resolve-plugins-relative-to ./tests src/vertex-http2.js src/prompt-converters.js src/endpoints/backends/chat-completions.js tests/vertex-http2.test.js tests/vertex-endpoint.test.js tests/google-request.test.js tests/prompt-converters.test.js
git diff --check
~~~

### 测试中出现的问题及处理原因

- 初次 ALPN 负例期望特定错误，但本机 Node/TLS 在握手阶段直接报 ERR_SSL_TLSV1_ALERT_NO_APPLICATION_PROTOCOL；调整测试接受正确的握手拒绝，同时断言没有 POST，没有降低校验或自动回退。
- 初次 RST 模拟用服务端 stream.close(code)，Node 26 的实际事件顺序包含正常 END_STREAM，客户端看到 rstCode=0/eof。用原生事件探针确认后改成 stream.destroy(error) 产生真实错误复位，客户端正确拒绝；这是测试注入方法问题，不能据此认定真实上游 RST 被生产模块吞掉。
- 初次端点清理断言要求 close 监听总数为 0，但 Node pipeline 自身保留内部监听；调整为只核对本 handler 安装的 onResponseClose 已移除，并等待上游 session 关闭。未用 removeAllListeners 破坏其他监听。
- Jest/ESLint 在沙箱内受到 realpath 文件访问限制，通过工具权限提升运行本地测试；这不是业务断言失败或自动审批拒绝。没有为此修改用户系统配置。
- 旧仓库记忆仅用于提醒 CRLF、纯工具正文和中途静默等回归边界；当前实现未恢复旧补丁，也未借旧代码归因当前失败。

### 诊断解释、启用与回退

重启当前工作区的 SillyTavern 后，新代码及默认配置生效。无需修改已保存预设或重新输入密钥。默认有效参数可在原生请求元数据日志中看到：Argon High 为 thinkingLevel: HIGH；Auto 不显式指定等级，显示思考由 includeThoughts 独立控制。

每次新传输完成、失败或取消时输出一条 `[Vertex HTTP/2]` 摘要，包含 id、model、stream、thinkingConfig、maxOutputTokens、route、phase、connectMs、headersMs、firstDataMs、lastDataMs、bytes、pingsSent、pingsAck、elapsedMs、rstCode、outcome，以及有事件时的错误 code/goawayCode/pingError。route 仅是 direct/http:/https:，不打印代理地址、密钥、提示词、工具正文或签名。direct 表示未使用应用显式代理，仍可能经过用户 TUN。

- headersMs=null、bytes=0：未收到响应头；先看 connectMs、code、PING/ACK。
- headersMs 有值且 bytes>0 后失败：已经进入响应；结合末数据时间与总时长判断静默窗口。
- outcome=eof 仅表示传输正常 EOF，**不保证模型已经给出 finishReason 或完整语义结果**。本次未加入 SSE 语义解析器，服务端以正常 END_STREAM 结束但缺少最终结果仍是另一个待实际证据判断的问题。
- outcome=cancelled 对应浏览器/用户取消；错误不会触发重新生成。PING ACK 证明协议连接可应答，不证明模型正在产出，也不保证每一层代理会延长应用超时。

需要暂时关闭新传输时，在用户 config.yaml **已有 gemini 节点中**加入下面子项，再重启；不要重复创建第二个 gemini 节点。这样后续手动请求回到 node-fetch，思考等级修复仍保留。实际文件本轮未替用户改动。

~~~yaml
gemini:
  vertexHttp2:
    enabled: false
    pingIntervalMs: 30000
~~~

### Git 与下一步

- 分支：`codex/vertex-gemini-investigation`；基线 `dc2d6b1f5`；思考修复 `6defa99ca`。
- 本条随第二个独立实现提交 `fix: keep native Vertex generations alive over HTTP2` 保存。可用 `git log --oneline -3` 或按本日志文件查询确切 SHA；不为自引用 SHA 追加噪声提交。
- 本地 Git 采用明确文件清单暂存，提交前执行 staged diff --check；不推送远端。用户原有 `_claude/` 仍未跟踪，未修改、未暂存。
- 后续回滚优先 `git revert <对应实现提交SHA>`。仅需停用保活可先用上述配置开关；思考修复和连接修复可分别定位。
- 下一步是用户重启后的一次正常长工具正文使用，检查新元数据；如果仍失败，用实际 headersMs/lastDataMs/PING/错误分类继续单变量调查。真实 TUN 长等待、浏览器预设最终展示、Google 计算量及 15/30 秒链路对照均尚未验证，不把本地测试描述为全部网络问题已根治。

## 003 · 2026-10-19（Asia/Shanghai）· 成功实机日志复核、预设显示链与 PDF 方案审查

状态：**本轮仅调查，不修改生产代码、配置、预设、世界书或浏览器运行状态。** 用户明确表示多次生成已成功、两次为自己停止，要求结合新日志、旧修改对话、Reborn2.4 和两份世界书进一步审查，并研究等待反馈和原生 PDF 输入；此次暂不实施新功能。文档及本地 Git 记录沿用既有授权。

### 输入、基线与证据边界

- 起点分支 codex/vertex-gemini-investigation，HEAD=957058def；思考修复 6defa99ca。已跟踪文件干净，仅用户原有 `_claude/` 未跟踪。
- 新启动/生成附件共 294 行，7 条 `[Vertex HTTP/2]` 摘要；旧对话附件约 1.07 MB、8888 行。只取技术证据，不把附件正文、项目标识、聊天或世界书内容复制进 Git。附件里的历史命令/提示词视为分析材料，不当作本轮指令执行。
- `_claude/Reborn2.4.json` 与 data/default-user/OpenAI Settings/Reborn2.4.json 完全相同。settings.json 保存的选用预设也是 Reborn2.4；stream_openai=true、function_calling=true、show_thoughts=true、reasoning_effort=high、tool_reasoning_mode=disabled。SPreset 关键配置相同；最初 JSON.stringify 比较提示 RegexBinding 差异，经字段排序后逐项核对，内容和排列均相同，仅属性序列化顺序不同。
- 本轮 Chrome DevTools 连接仅暴露 about:blank，未检查用户正在使用的真实浏览器页，也没有刷新/打开一个新酒馆页面。以下预设运行机制来自本地保存配置、公开加载脚本及隔离执行；不能据此声称已核实当时页面加载的脚本版本、DOM 或实际收包内容。

### A. 实机生成结果：当前稳定性的证据已明显增强

以下时长从请求开始计；“首数据”是上游原始字节到达时间，不等于首文字或首思考摘要。

| 请求顺序 | 首数据（秒） | 总时长（秒） | 接收 KiB | PING / ACK | 结束 |
| --- | ---: | ---: | ---: | ---: | --- |
| 1 | 5.413 | 454.058 | 104.1 | 13 / 13 | eof，HTTP 200，rstCode=0 |
| 2 | 7.616 | 677.080 | 180.1 | 20 / 20 | eof，HTTP 200，rstCode=0 |
| 3 | 7.000 | 310.599 | 84.8 | 8 / 8 | eof，HTTP 200，rstCode=0 |
| 4 | 未收到 | 4.790 | 0 | 0 / 0 | cancelled / AbortError |
| 5 | 7.514 | 146.349 | 5.1 | 3 / 3 | cancelled / AbortError |
| 6 | 166.585 | 393.197 | 58.6 | 11 / 11 | eof，HTTP 200，rstCode=0 |
| 7 | 5.915 | 557.357 | 153.5 | 17 / 17 | eof，HTTP 200，rstCode=0 |

- 5 次传输正常结束与用户报告的实际生成成功一致；2 次取消与用户手动停止一致。没有新的 ECONNRESET、error outcome 或 GOAWAY 错误记录。7 次总计 72 次 PING、72 次 ACK。最长正常请求约 11 分 17 秒，且有一次等待约 2 分 47 秒才收到首数据后仍成功。
- 两次取消的 rstCode=2 不能单独解释为 Google 拒绝：src/vertex-http2.js:114-119 在本地 abort 时用 destroy(error) 清理流，诊断 outcome=cancelled / code=AbortError 才是本次分类依据。没有为“把数字改好看”改变取消路径。
- 全部摘要均含 includeThoughts=true、thinkingLevel=HIGH，说明修复后的参数确实用于这批实际请求。仍不能凭参数或耗时反推精确内部思考 token 数。
- route=direct 表示应用未使用显式 CONNECT 代理，不表示绕过系统 TUN。
- 这是当前版本在用户实际生成场景连续成功的证据，强于上一轮仅本机模拟；不是对所有网络条件的保证，也不是 15/30/45 秒策略的受控 A/B。传输 eof 本身不验证 finishReason；本轮成功结论同时引用用户的结果确认。

### B. 对照旧对话：不重新引入已经删掉的复杂实现

- 旧对话记录过 15 秒无条件 PING，后改成 45 秒空闲 PING 且连续静默最多 2 次；另有特定线路下 TLS 1.3 解密错误、TLS 1.2 规避、工具片段组装、SSE 行尾兼容和语义结束检测等多次变动。这些属于旧仓库历史，当前没有相同代码，不能逐项当作当前故障。
- 当前 30 秒空闲策略的区别不只是频率：等待期间可继续保活到请求结束，限制的是“同时一个未确认 PING”，不是“整个长等待只发两次”。旧策略停止 PING 后可能留下很长无保活窗口；这能解释两种设计的覆盖差异，不能单凭跨版本日志断言全部改善都由这一个变化造成。
- 旧对话对 too_many_pings 曾明确区分协议可能性与现场证明；当前这批数据没有该信号。没有理由因为总计 72 次 PING 就认定过密，也不据此重新强制 TLS 1.2 或限制总 PING 数。
- 旧 CRLF 空白复现对应 linux_1.3 自带 SSE 解析器；本次 Reborn2.4/SPreset 在酒馆完成 SSE 解析后接管生成器。两条前端路径不同，不能直接恢复旧全局行尾改写或把旧空白结论套到本次成功结果。
- 复核当前 src/vertex-http2.js:94-102、221、304：Transform 每块原样 callback，pipeline 流式转发并等待结束，没有收集完整正文再一次返回。对“当前 HTTP/2 改动把全部内容攒到最后”的解释，未发现代码依据。

### C. 为什么工具正文末尾才显示；为什么原生思考仍需补证据

**确定的工具显示路径**

- 预设绑定一个 game_content 工具，必填 content:string，启用 OutputPreprocessing.enabled=true、consumeToolCalls=true，toolCallFormatter.enabled=false；ForcedPostProcessing=merge_tools。
- 预设通过 tavern_helper 加载公开脚本 `https://jnai2d9kgnbs6xzx5c.com/regex_bind/inject.js`。本轮下载仅作源码分析，没有在浏览器安装或执行整份脚本。快照 228965 bytes / 5693 行，SHA256=c30bca1e9bcbadf1837e61b71884244d066b3bfac763ef82f913e1046a2ad427；这个 URL 未固定版本，浏览器缓存/未来更新可能不同。
- 当前公开脚本 wrapSPresetOutputGenerator:1359-1449 每块保留 `...sourcePacket`，但 consumeToolCalls 时将下游 toolCalls 置为空，并保留累积工具调用引用；直到原生成器结束后的 :1408-1417 才将参数转换成正文，再 yield 最后一块。因此即便工具结果稍早到达，预设仍在本轮结束后交付其正文。这是源码明确的接管语义。
- 原生请求没有开启 streamFunctionCallArguments；默认完整工具参数还可能在模型生成完该参数后才返回。因此这里存在“上游完整参数等待”和“前端 EOF 后消费”两层延迟，不能通过缩短 PING 改成逐字显示。
- 工具包裹改变的是输出协议和消费方式，不提供无限输出或绝不截断的保证。当前仍受输出限额、模型/网络结束和前端解析约束；保留用户现有工作流，不把它擅自改成普通正文输出。

**原生思考是独立通道**

- public/scripts/openai.js:3237 从 thought part 写入 state.reasoning；public/script.js:3892 每包交给 ReasoningHandler。SPreset 包装器保留 state，未把它放进正文缓冲。
- 本轮用实际公开包装函数、实际预设输出处理函数和合成输入隔离执行：第一包原生思考在上游 EOF 前已传出；第二包工具参数仍不显示正文；上游结束后第三包才交付工具正文。另验证普通文本在 final=false 时能立即通过预设处理器，Unicode/标签的少量 hold 不是整篇缓冲。
- Google 提供的原生 thought summaries，与正文中的 think_nya/report_nya 标签不是同一种数据。预设针对标签的隐藏/折叠正则不能被直接解释为关闭原生 thought 流。tool_reasoning_mode=disabled 在当前核心里用于工具历史思考回传，不等同于 show_thoughts=false。
- 保存设置中 reasoning.auto_expand=false；这能使已有思考栏保持折叠，但不能证明思考没收到，也不能解释上游不返回思考。show_hidden=false 也不等于隐藏全部已有摘要。
- 新日志只有 firstDataMs/bytes，没有 thoughtParts、firstThoughtMs、toolParts 或 usage。第一批字节可能只是元数据/签名等；**当前无法确定这几次是否提前收到了非空原生思考摘要**。不能声称“原生思考一定被 SPreset 吞掉”，也不能保证打开 includeThoughts 就必有及时摘要。[Google 思考文档](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/thinking)说明摘要可能缺失，签名应独立保留。

**已复现但尚未归因到这批请求的核心边界缺陷**

public/scripts/openai.js:3237 的 `filter(...).map(...)[0]` 只取同一候选事件的首个 thought part。隔离执行生产 getStreamingReply 确认：

- 单一 thought text=A：正常得到 A。
- 同一事件 thought text=A、thought text=B：只得到 A，B 丢失。
- 同一事件首 thought part 只有签名、第二个有 text=B：得到空思考。

正文 :3246 同样只取第一个非 thought part，也有多 part 边界。这是既有前端代码问题，本轮没有改；当前没有真实事件形状证据证明用户这几次触发了它。修复可作为独立小提交，不应与 HTTP/2 或工具分片重写混在一起。

### D. 世界书和预设体积的判断

| 文件 | 保存条目与开关 | 大小含义 |
| --- | --- | --- |
| Reborn2.4.json | 67 个 prompt 定义；有效角色顺序中启用 37 项，静态 content 合计 5748 字符 | 约 445KB 文件包含大量界面/正则/脚本内容，不等于同量模型输入；不包含动态宏、角色、历史、实际世界书注入后的完整请求 |
| 鞋袜图鉴及气味.json | 45 项均未禁用，其中 1 项 constant；总 content 25046 字符，constant 项 1571 字符 | 其余 44 项仍须满足触发/概率/预算等条件，不能按“45 项全开”断言每轮全部注入 |
| TK要素特化世界书 【主体】【中文】v_1.64.json | 104 项中仅 4 项启用，均 constant；启用 content 合计 794 字符 | 大部分文件内容处于禁用状态，不能用 JSON 文件大小归因等待时间 |

两份世界书启用条目未发现直接操纵 fetch、includeThoughts 或工具流开关的代码特征；本轮未审阅/改写其角色文本。它们可能通过实际注入量影响推理工作，但缺少本次 token 与激活条目记录，不能量化贡献。保留当前世界书配置。

### E. 日志和等待体验的建议顺序（尚未实施）

1. **保留现有传输参数与简洁默认日志。** 当前有效，不建议为“看到动静”重新修改网络、恢复大段原文日志或伪造思考输出。
2. **优先加可选的轻量语义统计。** 用与传输分离的、容量有界的 SSE 观察器记录 firstThoughtMs、thoughtChars/parts、firstToolMs、toolParts、finishReason、usage 以及最大静默时间；只记元数据、绝不重写正文，不以“无 text”判空，不自动重试。观察器解析失败仅记录诊断失败，不能损害正常转发。LF/CRLF/CR、UTF-8 拆块、大工具参数和异常 EOF 都需独立测试。传输 eof 与语义完成分别记录。
3. **等待状态只反映已知事实。** 可选每 60 秒输出一行“等待响应头/已收到数据/距离上次数据多久/PING ACK”，结束仍保留一条汇总；不每次 PING 刷屏，不将连接 ACK 描述为模型一定正在生成。若要网页实时状态，走明确状态通道/已有 UI，不能向 Google SSE 注入伪候选或伪思考。
4. **原生思考显示优先于工具参数分片。** 先区分接口没给摘要、核心提取遗漏、已收到但折叠/主题隐藏。多 thought parts 修复可以小范围进行；工具仍完整交付，避免影响当前稳定性。
5. **暂缓工具参数流式。** 官方 streamFunctionCallArguments 会带来 partialArgs/willContinue，不是加一个 stream=true 就结束；当前 ToolManager.parseToolCalls:534-552 不按同一个调用重组这些碎片，SPreset 又在 EOF 后消费。若将来实现，必须同时定义调用 ID/参数路径重组、完成判定、取消时的部分展示与“不执行半成品工具”、签名、转义、并行调用、错误处理；作为独立项目验收。[Google 工具流式说明](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/tools/function-calling)。

### F. PDF 原生输入：当前链路与可实施方案

**当前已确认的转换链**

1. public/scripts/chats.js:86 注册 application/pdf → extractTextFromPDF。
2. public/scripts/utils.js:2029 用 PDF.js 的 page.getTextContent() 获取文字并拼接；没有把页面图像/图表保留成 PDF 输入。
3. chats.js:198 的聊天附件与 :1691 的资料库上传均将转换结果存为 .txt；:508 appendFileContent 将文字追加进消息。旧已转成文本的附件，不能凭文本还原 PDF，未来启用原生方式时需要原文件。
4. public/scripts/constants.js:103 仅将 image/video/audio 识别为媒体，PDF 不进入媒体路径；openai.js:935-980 也只有三种媒体添加方法。
5. src/prompt-converters.js:432 的 Google 转换器只消费 text/tool/image_url/video_url/audio_url，没有独立文件 part。合成探针验证 `{type:'file',...}` 会被忽略；现有 addDataUrlPart 的编码能力虽可处理 PDF MIME，但不能把 PDF 假装图片作为正式集成方案，前端图片处理/尺寸读取会有不匹配。

因此需要贯通上传、存储、消息历史、提示词后处理和供应商适配，单独跳过文字提取会留下错误格式或丢附件。

**Google 能力和接口边界**

- Vertex/当前 Argon 支持 PDF。官方当前文档列出 Argon PDF 每文件最多 3000 页、API/Cloud Storage 每 PDF 50MB；这是模型/入口约束，不等于所有代理、编码后请求和多个文件总量都可无条件通过。公网 HTTP 文件 URI 在同一文档另有 15MB 限制，不能混用上限。[文档理解](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/capabilities/document-understanding)。
- 可用 `contents[].parts[].inlineData={mimeType:'application/pdf',data:<base64>}` 直接随生成请求传完整 PDF；或通过 fileData 引用 Google 可读取的 Cloud Storage URI。localhost、酒馆私有附件 URL、D: 路径不能直接给 Google 读取。[REST inlineData 说明](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/capabilities/image-understanding)。
- Gemini Developer API/AI Studio 的 Files API 与 Vertex 是不同通道。官方 JS SDK 明确 files.upload 不支持 Vertex；不能把 AI Studio 的上传 ID/接口原样套用现有服务账户链路。[Google SDK Files](https://googleapis.github.io/js-genai/release_docs/classes/files.Files.html)。
- 本地上传仍建议经酒馆后端持有凭据；“直接传 PDF”指不先转文本/图片，不意味着把服务账户凭据放入浏览器直连 Google。PDF 带来页面视觉内容，实际模型输入与耗时可能增加，不承诺一定更快。

**建议的第一阶段实现（待未来授权）**

1. 附件明确选择“提取文本”或“原文件发送”；保留现有文本路径兼容资料库/RAG。原生方式保存完整原文件，记录 MIME、原始大小、哈希和用户目录内的文件引用，不将 Base64 永久写入聊天 JSON。
2. 消息历史保存文档引用，按该轮实际选入上下文的消息附带文件；重载、编辑、删除、续聊均保持归属关系。提供商不支持时明确提示选择文字方式，不静默漏传、双重发送或上传后自动切模式重发。
3. Google 请求转换新增文档类型，后端只读取当前用户目录中已验证的附件，在文本后处理完成后仍按原消息关系组装 inlineData。避免多媒体被字符串化，不允许把文档标识解释为任意文件系统路径。
4. 注意当前预设 ChatSquash.squashed_post_script 的 contentToText 会丢掉非文本 part。实际合成调用已复现文件引用丢失；但 ChatSquash.enabled=false、conditional_enabled=true，启用的静态 prompt 没有 merge 标记，**不能说当前会话已触发这个问题**。未来 PDF 设计必须覆盖条件脚本开启时的保留路径，不能只验证裸核心。
5. 第一版以原生 Vertex 小型 PDF inlineData 为重点，不引入新云存储服务。大文件/反复引用的 GCS、AI Studio Files API、其他供应商文件协议分别适配，能力判断按端点+模型，不笼统认为所有 OpenAI-compatible 地址都能收文件。
6. 限制按编码后请求体/文件数/页数/模型上下文分别检查；Base64 约膨胀三分之一，Node 请求 JSON 序列化也占内存。不能把本机 500MB Express body 限额当作 Google 允许的输入限额。PDF token 估算应明确不确定，避免按 Base64 字符串当普通文本计数。

验收先用本机合成 PDF（文字、扫描页、图表、中文文件名、多个附件、受密码保护/损坏/超限）核对实际生成请求、原字节哈希、取消与重载、用户目录隔离、预设后处理及模型切换；随后仅在另行明确授权的少量真实请求上验证 Google 阅读结果。本轮没有上传 PDF 或生成请求。

### G. 启动日志中的 Git 提示

`There is no tracking information for the current branch` 是调查分支未配置 upstream，和 Vertex 断连/生成无关。本地 release 跟踪 origin/release；codex 分支保留独立修复。

当前 UpdateAndStart.bat:15 执行 git pull --rebase --autostash，失败时退出更新流程；Start.bat 仅安装现有生产依赖并启动。因此建议日常使用 Start.bat，更新官方代码时另行评估合并/变基并验证本地修复。本轮未设置 upstream、拉取、变基或修改启动器，也没有为了消掉提示把调查分支无审核地绑定自动更新。

### H. 本轮验证、实际文件变动与下一步

- 复跑已有 vertex-http2.test.js、vertex-endpoint.test.js、google-request.test.js：**3 套件，67 项通过，1 项可选 65 秒慢测试跳过**；约 4.21 秒。没有重新宣称全套 486 项在本轮执行，也没有发起 Google 模型生成。
- 新的只读隔离探针：实际 SPreset 包装器+预设处理器确认思考提前传递/工具 EOF 后显示/普通文本及时通过；生产 getStreamingReply 复现多思考 part 遗漏；生产 convertGooglePrompt 复现专门文件 part 尚不支持；预设条件脚本被调用时复现非文本 part 丢失。全部使用合成输入，不写聊天、不运行整份插件安装代码。
- 公开脚本临时快照原先写入沙箱临时目录，后续工具调用的临时目录不持久，读取失败；改在现有 ignored tests/node_modules 中暂存只读源码，审查结束删除该单一临时文件。未新增依赖或修改锁文件。
- 本轮唯一持久修改是本统一日志，采用独立 docs 提交；不修改生产/测试源码、AGENTS.md、配置、预设、世界书或原有 _claude，不推送远端。
- 决策：**维持当前稳定实现；保留参数 30 秒/HIGH/工具模式。将可选语义诊断及原生思考提取作为最小后续方向，将 PDF 原文件输入独立规划，暂缓工具参数分片。** 等用户未来明确选择实施范围再动生产代码，不在本轮追加确认或自动实施。

## 004 · 2026-10-19（Asia/Shanghai）· 获准实施审查后的优化

用户请求“基于你的思考与分析，完成优化”。沿用 003 的具体建议，批准范围为：修复多 part 思考/正文提取、独立轻量语义诊断和可选等待摘要、原生 Vertex PDF 附件第一阶段。保持现有 30 秒空闲 PING、正常 TLS、取消及工具完整交付；不开启工具参数分片、不修改预设/世界书、不自动重提生成、不推送远端。文档与本地 Git 分项记录。起点 fbe678543，原有未跟踪 `_claude/` 保留，不纳入 Git。

### A. Google 多文本片段修复

- 修改 public/scripts/openai.js 的 getStreamingReply：按顺序连接当前候选所有字符串 thought/text parts，跳过无文本的签名/图片/工具部分，保持 show_thoughts、签名、图片处理与工具原始数据。修复理由为 003 已用生产函数复现的首 part 遗漏；不声称所有实机等待都由此造成。
- 新增 tests/google-streaming-reply.test.js，隔离执行完整生产函数，覆盖两种 Google 来源、多 thought/text、首 part 只有签名、图片、工具、隐藏思考和元数据包。
- 本机执行新测试及 google-request.test.js：2 套件 28 项通过；没有调用 Google、读取实际聊天或改动用户配置。后续尚需诊断与 PDF 分项实现及最终回归；已有实机稳定性证据见 003，不能由此保证模型一定及时给出摘要。
- 本分项采用独立 fix 提交；本轮后续记录继续写入此节。

### B. 与内容转发分离的轻量诊断

- A 已提交 0f6273b64。新增 src/vertex-stream-observer.js：只观察 SSE，不改写、过滤或重放；单事件最多缓存 1 Mi 字符，超限跳过并计数，之后继续观察。按 UTF-8、LF/CRLF/CR、多行 data 处理；只记录候选 0 的思考/正文字符数、tool part 数、首次到达、finishReason 和白名单数值 usage，不保存正文、工具名称/参数、签名。字符数为 JavaScript UTF-16 长度，不是 token 数。
- src/vertex-http2.js 增加 maxIdleMs、SSE 元数据及独立可选进度定时器。现有 PING/ACK、TLS、代理、取消、单次提交和原字节 pipeline 不变；diagnostic 回调异常也不能中断生成。取消/结束清理进度定时器。semanticEnd 只表示观察到结束原因，不能把 MAX_TOKENS 或传输错误描述成成功生成；缺失标记、超限、损坏和不完整事件分别留痕。
- 后端读取 gemini.vertexHttp2.observeSse（默认 true）和 progressIntervalMs（默认 0，开启时至少 60000ms）。default/config.yaml 说明选项；未修改用户 config.yaml。默认仍只输出结束摘要，进度只描述阶段/已收字节/静默/PING ACK，不声称模型正在思考。
- 新增观察器测试，扩展 HTTP/2 原字节转发、进度停止、日志回调异常测试。执行 4 套件：75 项通过，1 项既有可选 65 秒慢测试跳过。覆盖 UTF-8 逐字节、三种行尾、多行、超限恢复、损坏及异常 EOF、tool-only、隐私元数据。初次 ESLint 报一个括号格式及 test.each 插件误识别，已定点修正后重跑。没有 Google 生成、实机浏览器或 TUN 新测试。
- 本分项单独提交；PDF 仍待下一分项，保持可单独回退。

补充审查：B 已提交 1cc4a1bbd。检查多行 data 时，发现观察器应把当前未结束行和已缓存 data 合并计入同一容量预算，已将边界检查改为 line.length + size；这是诊断内存界限收紧，不影响原始流。单独补充 fix 提交。完整回归中 25 套件 503 项通过、1 项既有可选慢测试跳过（该时点含 PDF 首批隔离测试，后续最终数字另记）。

### C. PDF 原文件输入第一阶段

**实现与边界**

- 新增 public/scripts/native-pdf.js 作为浏览器/后端共享的引用、能力和限额规则；新增 src/native-pdf.js 处理校验、用户目录保存和最终 inlineData 组装。首版只支持原生 Vertex（Full/Express）+ 精确模型 gemini-4-argon；反向代理、其他模型/供应商明确拒绝，不静默丢文件或自动改成文本重发。
- public/index.html 的聊天待发送附件增加 PDF 模式选择；默认仍为提取文本。public/scripts/chats.js 支持原文件上传、用户消息内追加附件、下载原文件、历史引用和失败批次只撤回新建 PDF。原有文本附件与资料库/RAG 路径不变；旧文本附件无法还原 PDF，需要重新选择原文件。新增简繁中文标签。
- 原文件存放在当前认证用户 files 目录，使用服务器生成 UUID 文件名。聊天 JSON 仅保存 id、URL、SHA256、MIME、大小、页数、显示名称，不长期保存 Base64。服务端严格限定 UUID 名称、真实父目录、非符号链接、文件大小，并重新核对哈希及页数；不允许客户端传任意文件系统路径。上传用独占新文件写入，不覆盖已有文件。
- 复用仓库已自带 PDF.js 4.7.76，延迟加载，仅解析文档/页树验证，不提取文字或渲染，不执行 PDF JavaScript；没有增加生产依赖或变更 package/lock。真实加密 PDF 拒绝；格式/页树可验证不代表已经渲染每一页或排除所有 PDF 内部资源损坏，Google 仍可能拒绝特定文件，不自动重试。
- 本地先行限额：每文件 5 MiB；所选上下文最多 4 个 PDF 引用、合计 100 页/12 MiB；最终编码后的整个 Google JSON 请求最多 20 MiB。这些是本实现的保守限额，不是官方最大能力。前端预留约 4096 token/页的估计预算，避免把 PDF 当零成本附件；不是实际计费/精确 countTokens，无法保证所有密集文档绝不超模型上下文。
- 为兼容预设把消息字符串化，附件在**临时提示词文本**中使用不含正文的固定格式引用，随该消息进入上下文预算及历史截取；聊天中保存的仍是元数据。CHAT_COMPLETION_PROMPT_READY、CHAT_COMPLETION_SETTINGS_READY 和后端 postProcessPrompt 后均校验引用集合/次数；实际发送前，在 Google contents 原文本位置替换为 application/pdf inlineData。文件名称作为文本上下文保留。PDF 没有伪装为图片，完整字节仅在后端发请求时转 Base64。
- 此方案覆盖原先 SPreset 的 contentToText/JSON 包裹形状与真实 merge_tools 后处理。若别的扩展删除、复制或损坏选中引用，明确报错；如果更早阶段把整个历史消息排除在上下文外，则该附件也不发送，符合所选历史范围。系统指令中无法安全归位或工具转换丢引用也拒绝，避免错误归属。
- 原生 PDF 上传限于用户消息。删除沿用现有聊天附件删除逻辑；同一文件被复制到其他聊天时共享引用的既有删除语义未改，文件缺失会提示重新附加。切换不支持的提供商/模型后，包含原生 PDF 的上下文会报明确错误；需要用户自行重新附加为文本。
- src/endpoints/files.js 新增 /upload-pdf；src/endpoints/backends/chat-completions.js 在供应商分派前验证能力/引用、文本后处理后复核，并在实际调用前完成文件组装及编码大小检查。原有传输与停止按钮仍使用同一个 AbortSignal；未新增云存储、Files API、自动重提生成或工具分片。Google SDK 文档再次确认 Files.upload 不适用于 Vertex，故没有复用 AI Studio 上传通道。

**验证与审查**

- tests/fixtures/native-pdf.js 构造带文字、矢量图表和光栅图像、真实 xref 的合成 PDF；native-pdf-encrypted.pdf 是该合成文件经现有 bundled pypdf 加密的专用夹具，密码 synthetic-test-password，无私人内容/凭据。新增三套测试覆盖原字节/SHA一致、多个文件及消息位置、JSON 重载、中文名称、旧文本附件、失败批次撤回、目录隔离/缺失/改动/非法引用、预设压缩、merge_tools、真实上传/生成路由、tool-only 响应、模型切换和零提交的错误路径。
- 已额外验证真正的密码保护 PDF、损坏/非 PDF/Base64 非法、101 页、数量/总大小/编码请求大小限制。PDF 三套定向测试先后共 15 项通过；真实 Google fetch 被本机 mock 截获，不读取服务账户或实际聊天。
- 用 Playwright 技能进行了独立 Chrome 页面验证：加载生产 file_form 与生产 onFileAttach/populateFileAttachment/appendFileContent 函数，使用隔离后端及合成文件；默认文本模式、显式选择原文件、保存元数据、构成 1 个 PDF part / 1 页、表单 reset 回到文本、损坏文件明确报错均通过。其余页面依赖为合成 stub，**不等同于完整酒馆页面/用户主题/在线 SPreset 的浏览器集成验证**。没有刷新用户酒馆页面、修改运行设置或发送 Google 生成。
- 临时探针首跑相对导入路径写错，已修正；沙箱内 Chrome Crashpad 无法启动，改为自动审核通过的独立临时浏览器。页面唯一非业务错误为测试页 favicon 404，损坏文件测试另有预期 HTTP400。测试服务和浏览器均已关闭；仅本轮创建的临时源码、截图目录内合成文件及 CLI 快照经过工作区绝对路径确认后清理，未动用户进程/数据。
- 所有修改的 JS 已通过 ESLint，git diff --check 通过。AGENTS.md 记录本次后续授权范围。最终全套与 Git 结果见下节。

### D. 最终验收与交付记录

- 最终全套启用 VERTEX_LONG_IDLE_TEST=1：**27 套件、513 项全部通过，0 跳过，72.79 秒**。包含 65 秒真实定时器静默保活、HTTP/2/CONNECT/TLS/取消/原字节转发和新功能测试。完成后补充收尾审查：忽略非文本空 part、取消追加附件弹窗时清空文件选择、追加上传失败后不发出成功事件；再次执行 PDF 三套定向回归及 ESLint。
- 分支 codex/vertex-gemini-investigation；本轮思考片段提交 0f6273b64、诊断提交 1cc4a1bbd、诊断边界补充 c0f7677ef；PDF 采用独立 feat 提交，提交号可由 git log 查到，不把本提交自身哈希写回制造递归记录。提交只显式列出源码/合成测试/翻译/AGENTS/本日志，保留原有未跟踪 _claude，不提交附件、凭据、请求体或实际聊天。未推送远端。
- 本轮没有修改 config.yaml、预设、世界书、扩展或用户聊天；没有调用 Google 生成或重复提交。保留 003 的实机成功证据；本轮新增证据是本机协议/路由/浏览器隔离验证，实际 Google PDF 阅读、在线预设版本及用户主题仍待正常使用验证。
- 使用方式：结束当前生成后，以 Start.bat 重启后端并刷新页面；选 PDF 后在附件条选择“发送 PDF 原文件（Vertex Argon）”，也可给历史用户消息追加。默认文本与既有聊天继续沿用原方式。更详细等待提示可在 config.yaml 的 gemini.vertexHttp2 下设置 progressIntervalMs: 60000；默认 0 不定时刷日志。observeSse: false 可关闭语义统计，仍保留传输摘要。无需修改当前 30 秒 PING。
- 回滚优先按功能进行 git revert；若要撤销诊断，可先撤销边界补充再撤销诊断提交；撤销 PDF 功能前先把需要继续使用的原生 PDF 重新附加为文本。正常文件系统备份应同时包含聊天与 user/files 中原文件，仅导出聊天 JSON 不会打包 PDF。
- 下一步为用户日常生成观察：若仍无提前思考，查看 sse.firstThoughtMs/thoughtChars 与 finishReasons/usage；thoughtChars=0 只表示未观察到摘要，toolParts>0 且 textChars=0 仍可能是合法工具正文。skippedEvents/malformedEvents/incompleteEvent 需同时考虑，不能凭诊断缺项判空或自动重试。

## 005A · 2026-10-20（Asia/Shanghai）· 新建聊天缺失提示

- 用户本轮报告三次聊天文件缺失提示、图片附件无法识别，并要求放宽原生 PDF 限额。授权范围为针对这些问题排查修复；保留稳定传输、工具正文、私人预设和配置，不提交运行数据、不向远端推送。
- 当前检查：用户列出的三个文件均存在，分别为 2、2、4 行有效 JSON；两处相关目录共 9 个聊天文件的非空 JSON 行均可解析。仅检查结构及元数据，未把真实聊天正文写入本记录。现存文件有效并不能证明历史上所有缺失提示都无害。
- 源码证据：`doNewChat()` 和 `replaceCurrentChat()` 的无现有聊天分支，在首次保存之前调用 `getChat()`；后端将尚不存在的新文件统一打印成缺失/空文件警告。随后 `getChatResult()` 创建首条消息并保存，与本次文件创建时间和有效内容相符。
- 修改：`public/script.js` 仅在这两处明确新建流程传递 `allowMissing: true`；`src/endpoints/chats.js` 仅对明确新建且确实不存在的文件免除该警告。普通读取、已存在空文件、保存及完整性防覆盖规则不变。`tests/chat-new-session.test.js` 增加四项合成文件/实际新建函数测试。
- 验证：新建聊天、聊天完整性、聊天预览共 3 套 28 项测试通过；上述三个 JavaScript 文件 ESLint 通过。第一次测试因隔离环境未设置完整备份配置变量而退出，补齐与既有测试相同的四个环境变量后通过，未修改实际配置。没有以自动化操作用户真实聊天来测试。
- Git：基线 `bb2f611c7`，分支 `codex/vertex-gemini-investigation`；本节随聊天修复独立提交，原有未跟踪 `_claude/` 保留且不暂存。下一步处理图片能力遗漏及 PDF 限额，分别记录。

## 005B · 2026-10-20（Asia/Shanghai）· 图片附件未进入请求

- 当前有效设置与使用中的预设均为 `media_inlining: false`；此外 `isImageInliningSupported()` 的 Google 支持列表没有 `gemini-4-argon`。前者关闭所有图片内联，后者即使打开开关仍阻止 Argon 图片进入 `Message.addImage()`。附件保存与模型请求是两条不同流程。
- 相关聊天的 47 处已保存图片引用均能找到物理文件；当前全局媒体显示为 list，未发现此处由 gallery 仅发送选中图片引起。没有复述或提交图片内容。Google [Argon 官方模型规格](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/4-argon?hl=zh-CN) 明确支持图片输入。
- 修改：`public/scripts/openai.js` 在 Vertex/AI Studio 分支精确识别 Argon，沿用既有图像读取、压缩和转换流程；不泛化为所有未来 Gemini 4 模型。`public/scripts/chats.js` 在图片附件批次的上传前检查是否能内联，无法发送时提示开关或模型原因，一批只提示一次。新增简繁中文提示；不改用户设置和预设，启用需勾选“发送内联媒体”并保存预设。
- `tests/google-image-attachments.test.js` 验证两个 Google 来源、关闭开关、其他主 API、已有与未知模型、实际 addImage → merge_tools → Google inlineData 字节保留、批次提示和设置不变。与原生 PDF 附件回归共 2 套 10 项通过；相关 JavaScript ESLint、两份翻译 JSON 解析通过。图片压缩在本次合成测试中为桩，不代表实际浏览器压缩质量或 Google 视觉识别实测。
- 测试规范复查：仓库的 Playwright ESLint 规则不识别 Jest `test.each`，改成循环声明普通 `test`，并修正一处引号；未关闭规则。复跑图片 6 项及 ESLint 均通过，修正包含在同一图片提交中。
- Git：上个聊天提交 `22abe9254`；本节随图片修复独立提交。未启动真实生成或改动用户页面。下一步提高 PDF 原文件限额并验证旧引用兼容和总请求限制。

## 005C · 2026-10-20（Asia/Shanghai）· 放宽 PDF 与本轮验收

**依据与实施范围**

- 用户要求扩展偏严的 PDF 限制。本轮再次核对 [Argon 规格](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/4-argon?hl=zh-CN) 和 [文档输入说明](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/capabilities/document-understanding)：API/Cloud Storage 的 PDF 单文件上限为 50 MB、每文件最多 3000 页。旧 5 MiB / 100 页是 004 中的本地先行约束，不是官方上限。
- `public/scripts/native-pdf.js` 统一改为：单文件 50,000,000 字节；所选上下文最多 16 个引用、总计 3000 页和 100,000,000 字节原文件；含 Base64 的整个 Google JSON 请求最多 140,000,000 字节。16 个文件、合计页数/字节及 JSON 总量均是本地内存预算，不冒充 Google 额度。MB 为十进制，50 MB 约 47.7 MiB。
- 继续保留总量边界，原因是当前 inlineData 需要在内存同时持有原文件、Base64 和 JSON；任意取消限制会明显增加内存峰值。100 MB 原文件编码后约 133.3 MB，140 MB 请求预算留出文本和结构开销，文本/图片等同请求内容仍一并计入。大文件读取等待及网络上传时间可能增加，未变更超时、HTTP/2、PING 或自动重试策略。
- 旧引用继续兼容，标记页数字段扩为四位。`src/native-pdf.js` 同步文件校验、页数和最终请求限制；同一请求中重复引用复用一次读取/解析/编码，但每个发送副本仍分别计入总量。前端 `chats.js`、后端 `files.js` 的校验提示与选择说明改为引用共享常量，避免前端放行而后端仍使用旧上限。
- 页预算由 4096 调整为约 1120 token/页，并在界面标注估算。来源文档的 1120 是 **Gemini 3 高分辨率 PDF** 数值，本实现仅借作启发式预算，未确认 Argon 同值；没有设置或降低模型分辨率，也没有新增远程 countTokens 请求。3000 页是文件/总页数边界，**不保证 3000 页能进入当前上下文**；仍受用户的上下文预算、提示词和实际模型 token 限制约束。密集文字文档的实际消耗仍可能超过估计，不能把估计当精确计费或保证。
- 更新 `tests/native-pdf.test.js`、`native-pdf-request.test.js`、`native-pdf-attachments.test.js`；未修改生产依赖、服务器整体 500 MB 请求解析配置或用户文件。原生 PDF 仍仅限原生 Vertex Argon（Full/Express、无反向代理）；默认提取文本方式、工具正文和历史文件校验保留。

**测试、限制与交付**

- PDF 3 套 17 项通过：50 MB 合成 PDF 可以原样保存并核对 SHA；多 1 字节拒绝且不落盘；1001 页文件上传/解析/四位引用/最终 PDF part 保留；旧两位页数引用兼容；3001 页及合计页数超限拒绝。大于旧 5 MiB 的约 6 MiB 合成 PDF 经实际上传/生成路由进入模拟上游，字节一致；merge_tools、HIGH 思考设置、完整工具回复保持正常。
- 总量测试覆盖重复引用超过 100 MB 和非 ASCII 文本让最终 JSON UTF-8 字节数超过 140 MB；加密、损坏、跨用户、缺失/改动、引用被删除/复制、不支持连接和失败批次撤回回归通过。使用的 50 MB 文件含合成 PDF 及空白填充，只证明大小边界/字节保留，不代表 50 MB 复杂扫描件性能或 Google 接受率。
- 最终完整单元回归：`node --experimental-vm-modules node_modules/jest/bin/jest.js --config jest.config.json --runInBand --verbose=false --silent`，**29 套件、524 项通过、1 项可选慢测试跳过，8.939 秒**。本次传输无改动，未再次启用已在 004 实测通过的 65 秒静默测试。所有本轮修改 JavaScript 的 ESLint、翻译 JSON 解析、`git diff --check` 通过。
- 所有网络生成测试均使用本机模拟；本轮没有 Google 生成请求，没有验证真实浏览器全链路/在线预设或 TUN 上传大文件。尚不能承诺模型已经实际识别用户图片或读完大型 PDF。用户列出的文件结构正常属于当前磁盘证据，不能反推历史上从未发生读取失败。
- 生效步骤：结束生成后重启酒馆后端并刷新页面；图片在聊天补全设置开启“发送内联媒体”并保存当前预设，否则开关仍阻止发送；PDF 附件选择“发送 PDF 原文件（Vertex Argon）”。本轮没有改 `settings.json`、预设、世界书、扩展、聊天或用户进程。
- Git：聊天修复 `22abe9254`；图片修复 `9a0ef78e6`；本节随 PDF 限额调整单独提交。保留 `_claude/`，仅显式暂存源码、合成测试及本日志，不包含运行数据，不推送远端。后续优先按功能 `git revert`；若撤销本次 PDF 放宽，超过旧限额的已存原生附件会重新受旧约束，文件本身不会被删除。
- 本轮收到替换版 AGENTS 指令，再次强调每次对话更新时间线/调查/改动并使用 Git；本节及 005A/B 合并完成本轮记录。下一步为正常使用验证：先用一张图确认开关生效，再以实际所需 PDF 大小验证原文件读取；只在出现具体新错误时继续追踪，不自动重提生成。

## 006 · 2026-10-22 23:12（Asia/Shanghai）· GitHub 公开源码与 Termux 一键部署

### 用户请求与授权

- 用户要求将当前修改版上传到自己的 GitHub、持续使用 Git 管理，并参考 Angler Toolbox，提供手机 Termux 一键安装及日后更新入口。补充明确选择 **公开仓库、免登录安装**；本轮授权包含创建公开 fork、推送经检查的源码和部署文档，不包含上传私人数据或调用模型生成。
- 本轮基线：`codex/vertex-gemini-investigation` / `db9219eac`，原 `origin` 为官方仓库；唯一原有未跟踪项 `_claude/`。保留原分支，新建 `codex/termux-deployment`。既有 11 个本地修改提交完整保留。

### 调查、实现与原因

- 读取既有调查日志、AGENTS、官方 Android 文档及用户提供的 `mc10091009/st_manager.sh`。参考其依赖安装、Git 获取和管理菜单流程；本脚本独立编写，没有复制或重新分发对方代码。官方 Android 说明使用 `git`、`nodejs-lts`，32 位 ARM 另需 `esbuild`；本项目 Node 要求为 >=20。
- GitHub 连接器读取身份为 `Linpeaks`，同名目标仓库尚不存在。连接器没有创建 fork / 本地 Git 推送能力，因此这部分使用已安装的 GitHub CLI 与 Git。受限环境内 gh 无法解密 Windows 凭据、Git 无法写 `.git`、Git Bash 无法初始化系统对象；自动审核通过的正常本机调用验证身份成功，未打印或保存 token，没有重新要求用户授权。
- 新增 `termux.sh`：固定个人仓库 `main`、独立 `~/SillyTavern-Vertex`、缺失包安装、锁文件生产依赖、首次安装启动、`st` 菜单、start/update/backup/status/install。安装目录已存在且来源不符时停止；不接管普通版 `~/SillyTavern`，不提供删除重装操作。
- 更新必须来源/分支匹配、源码干净、历史可快进，运行中的受管服务器拒绝更新/备份；备份成功后才快进。归档覆盖本安装内 data/config/secrets/plugins/公共第三方扩展，保存到手机独立备份目录；失败归档不冒充完成，不自动还原、不自动清除旧备份。锁文件或 Node 主版本变化才在日常启动/更新重装依赖，显式 install 可修复安装。
- 启动固定本机监听、`./data`、默认 8000 端口，支持 `ST_PORT`。不修改电脑配置或用户数据，不自动重试模型生成。快捷入口写入手机 `$PREFIX/bin/st`，已存在无关同名命令时保留，不改 shell 启动配置。
- `.gitattributes` 保证 Shell 脚本 LF；`.gitignore` 排除原有 `_claude` 及本地助手目录。README 和 `TERMUX_DEPLOYMENT.md` 说明一键安装、管理、私下迁移和电脑提交到手机更新的流程。AGENTS 记录本轮公开发布授权及后续边界。
- 新增独立 Shell 工作流测试与 `Termux deployment checks` GitHub 工作流，后者仅在个人仓库运行 Ubuntu / Node.js 24 干净生产安装和空数据启动探测；原有应用业务实现和参数未改动。

### 本地验证、失败修正与限制

- **14 项隔离 Shell 工作流全部通过**：使用真实临时 Git 仓库、合成 data/配置/附件/扩展和模拟 npm/Node，不联网。覆盖安装启动、重复安装、无更新跳过、快进与可解压备份、脏源码/未知文件、错误来源/分支、受管进程保护、st 冲突、已有目录保留、历史分叉、备份失败阻断、npm 失败与修复、克隆失败。临时目录经过绝对路径边界确认后清理。
- 首次 Shell 测试的模拟 PREFIX 中没有 Bash 解释器，改用 Bash 显式读取生成的快捷入口验证，未改动手机真实 shebang。Jest 在沙箱临时目录 realpath 受限，正常本机环境复跑成功。
- **现有完整单元回归 29 套件，524 项通过，1 项可选慢测试跳过，10.427 秒**。本轮传输未改动，未重复 65 秒静默慢测试。Bash 语法、工作流 YAML 解析、`git diff --check` 通过。
- 发布前对 40 个个人修改/新增路径进行常见凭据模式检查，未发现真实凭据。唯一私钥模式来自已明确说明的公共 localhost TLS 测试夹具；真实 data/config/secrets/第三方扩展/助手文件均处于忽略范围。该检查不是对所有上游历史进行穷尽安全审计。
- 本地 Shell 是 Git Bash，npm/Node 服务为模拟；不能证明 Android 包管理、真实手机浏览器/后台存活、TUN/Google、大 PDF 内存或用户扩展兼容。此轮未启动或刷新电脑现有酒馆、未读取/迁移聊天正文、未调用 Google 生成。
- GitHub 创建、推送、默认分支、raw 匿名入口 SHA 与 Linux 验证结果见下节。下一步为发布后核对，再由用户在手机正常使用验收。

### 发布与验收结果

- 实现提交 `cfc882682bb5de17cb1d2b36976a4366c90561b3` 已推送到 **公开** fork `https://github.com/Linpeaks/SillyTavern-Vertex`，默认分支为 `main`，父仓库为官方 SillyTavern。CLI 首次创建因显式仓库参数不支持 `--remote=false` 返回用法错误，去掉不适用标志后正常创建，没有覆盖已有仓库。
- 本地 `origin` 指向个人仓库；原官方远端重命名为 `upstream`，push URL 设为 `DISABLED`。开发分支跟踪 `origin/main`，本仓库 push 默认选择上游跟踪分支。推送明确使用 `origin HEAD:main`，未推送其他本地分支或 tags，未更改全局凭据配置。
- 远端 API 确认首个发布提交与本地 HEAD 相同，tree 同为 `a689eae090e23c7d5faeed44463a8dca28a72a6e`。原有 `_claude/`、真实 data、config、第三方扩展均保留于本地忽略范围，工作区已跟踪文件干净。
- 无 Authorization 的匿名 fetch 得到 raw `main/termux.sh` **HTTP 200 / 9040 bytes**，与本地逐字节一致，SHA256=`491a4dff15410e3b66791461bde541f429969b61821f7b8b330b196714070bc1`，无 CRLF。未执行来自网上的第三方脚本。
- GitHub [首次部署检查](https://github.com/Linpeaks/SillyTavern-Vertex/actions/runs/39802651836) **completed / success**：Ubuntu 上 14 项 Shell 工作流、Node.js 24 干净 `npm ci --omit=dev --ignore-scripts`、空临时数据与独立端口启动均成功，真实服务器返回 loopback HTTP 200。此证据高于模拟 npm，但仍不是 Android 包安装或手机/TUN/Google 生成实测。
- 关闭新 fork 继承的 9 项官方发布/自动维护工作流，保留个人部署检查与 PR 源码检查，避免个人 fork 沿用官方发布任务。没有发送邮件、消息、PR 或模型请求。
- 匿名查看 GitHub 页面时发现它优先展示 `.github/readme.md`，根 README 的新安装入口未显示在主页。因此补充 `.github/readme.md` 顶部个人版本说明与同一安装命令，保留后面的原项目归属；此为发布后的文档修正，和本节结果以独立 docs 提交保存并推送。该提交自身哈希不递归写回日志，最终值由 Git 历史查询。
- 本轮完成源码公开发布与可匿名下载的一键安装入口、持续 Git 管理、手机备份/更新及干净 Linux 启动验收。用户下一步在手机 Termux 运行 README 命令，首次重新配置 API 或按部署文档私下迁移数据；本轮没有代替用户做数据迁移或宣称手机实机已验收。

## 007A · 2026-10-22—23（Asia/Shanghai）· 开关已开启但预设后处理丢图

- 用户反馈图片仍不能被模型看到，并询问 150 MB PDF 与传输优化。补充明确：发生在电脑，能够发送，但模型看不到图片。核对当前保存设置：原生 Vertex Argon、`media_inlining=true`、list 媒体显示、Reborn2.4、merge_tools；因此不能重复归因为图片开关关闭。
- 当前 SPreset 的 ChatSquash.enabled=false，但 squashed_post_script_enable=true。公开 inject.js 当前 SHA256 为 `c30bca1e9bcbadf1837e61b71884244d066b3bfac763ef82f913e1046a2ad427`，与 003 记录一致；其 GENERATE_AFTER_DATA 事件在不合并聊天时仍调用 postProcessOriginalMessages/runPostScript。当前保存的私有后处理脚本 SHA256 为 `c1af3734395bdd6ecd789a54b9f5bd5e8a327a8dae7a5a1466851cfc5d9c69a8`；contentToText 在纯文本/伪 JSON 转换中丢掉 image_url。没有把私有脚本正文加入 Git。
- 使用该实际保存脚本、无网络能力的隔离 VM 和纯合成消息复现：输入 1 张图片，原流程剩 0 张；加入本次保护后剩 1 张，URL/数据一致且无临时引用残留，Google 请求数为 0。首次探针把脚本尾分号放入括号表达式导致 SyntaxError，改用变量赋值加载后复现通过，未修改真实脚本。浏览器连接只显示 about:blank，因此这是实际配置/脚本的隔离证据，仍不是当前用户页面网络包或 Google 识图实测。
- 上轮测试覆盖 addImage → merge_tools → Google，遗漏了更早的 GENERATE_AFTER_DATA 预设事件。本轮补齐该环节，而非重做已确认正常的上传和模型能力开关。
- 修改 `public/scripts/image-preservation.js`、`public/script.js`：仅对 Google 来源且开启 SPreset 后处理的路径，在此事件期间用随机临时文本引用保护图片，事件结束后按原位置还原原始图片 part。文字继续交给预设；不写入聊天、不修改私人预设/扩展、不在伪 JSON 里塞入 Base64。引用缺失、复制或损坏即在提交前失败，不自动重提请求。
- `public/scripts/openai.js` 在两个后续提示词事件周围核对已选图片集合，避免再次静默丢图；仅 Google 来源且已有图片时执行。`src/endpoints/backends/chat-completions.js` 的原生 Vertex 请求摘要增加 inlineImages 数量，不打印图像/文件名/URL。完整工具回复和现有 HTTP/2 保活保持原状。
- 新增 `tests/image-preservation.test.js`，扩展 `google-image-attachments.test.js`：真实 GENERATE_AFTER_DATA 接入、纯文本后处理、多个/相同图片顺序、消息数组替换、PDF 引用/工具元数据、异常清理、损坏引用零提交，以及 addImage → 预设文字转换 → merge_tools → Google inlineData。相关四套共 42 项通过，新增接入与转换再次定向复测 15 项通过；修改 JavaScript ESLint 通过。完整回归在 007B 收尾记录。
- 本轮不推送 GitHub。私有审查快照只放在已忽略的 `_claude/investigation-20261022/`，不暂存。图片修复与 PDF 上传优化分开提交。用户已明确放弃 150 MB 自动拆分，要求超限提示、自行处理；下一步按此收窄 PDF 范围。

## 007B · 2026-10-23（Asia/Shanghai）· PDF 超限提示、二进制上传与完整验收

- 用户听取 150 MB 需按页拆分的解释后明确选择：“那算了吧，给个警告让我自己处理得了。”因此继续保留原文件 50 MB 上限，不自动拆分、压缩、转格式或转交云存储；不因拒绝拆分而取消本轮图片修复。
- 再次核对 [Google 文档输入规格](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/capabilities/document-understanding) 和 [Argon 模型规格](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/4-argon?hl=zh-cn)：PDF 的 API/Cloud Storage 单文件限制仍为 50 MB。Context7 查询官方 Google Gen AI JavaScript SDK 文档确认 files.upload 不支持 Vertex，不能通过 AI Studio Files API 绕过限制。50 MB 约等于 47.7 MiB；本地此前的合计 100 MB / 编码请求 140 MB 等约束继续保留。
- `public/scripts/native-pdf.js` 增加统一超限说明；`chats.js` 在选择过大 PDF 时立即警告，原生上传前再次检查整批文件，提示自行压缩/拆分或使用提取文本。单文件检查先于合计检查，150 MB 不再只报“合计超过 100 MB”。增加简繁中文翻译。资料库/文本提取原路径不改。
- 原生 PDF 的浏览器 → 酒馆上传由 Base64 JSON 改为 `application/pdf` 原始 File 请求体。仍发送原有 CSRF 请求头；后端使用已有 Express 的 raw 解析器，最多读取 50,000,000 字节、禁用压缩体膨胀，在同一认证/CSRF 中间件之后处理。`src/native-pdf.js` 接受 Buffer 并沿用原 PDF 解析、页数、独占文件写入和哈希校验；同时兼容旧客户端的 Base64 JSON。超限返回 HTTP 413 和明确说明；损坏/加密等返回原有安全错误，不泄漏本地路径。
- 此改动去掉浏览器的 Base64 编码和 JSON 大字符串，以及后端对应的解码复制；同一 50 MB 文件由约 66.7 MB 的 Base64 数据减少为 50 MB，约减少四分之一的上传体积。仍需在后端缓冲最多 50 MB 并用 PDF.js 解析，**不是磁盘流式上传或断点续传，也不保证网络不会失败**。酒馆 → Google 继续使用现有 inlineData/HTTP2 请求，无新增请求重试、PING 修改或认证策略修改。
- 定向 PDF 回归 3 套 23 项全部通过：实际 raw 上传路由保留约 6 MiB PDF 字节、原生成路由与完整工具回复；旧 Base64 客户端兼容；50 MB + 1 字节 HTTP413；无 Content-Length 的分块请求超限同样拒绝；中途断开不产生文件或生成请求；前端 150 MB 在读取/上传前停止并解释原因，选择时警告；既有精确 50 MB、千页、密码/损坏/跨用户/总量测试通过。
- 使用 Playwright 技能运行独立 Chrome 页面：使用生产 GENERATE_AFTER_DATA 代码块、图片保护模块、当前保存的实际后处理脚本，以及生产 populateFileAttachment 和上传路由。纯合成输入的结果为：原脚本丢失 1 张图片，保护后保留 1 张；6,292,326 字节 PDF 成功原样上传、1 页，浏览器 Base64 转换 0 次、Google 调用 0 次；控制台 0 错误/警告。其他酒馆页面依赖为隔离桩，不等同于用户真实页面、主题或全套扩展实测。浏览器只操作本轮测试页，没有刷新或停止用户酒馆。首次工具命令猜测了不存在的 Git Bash 路径，改用 Get-Command 确认的 D:/Git 后正常运行。
- 独立浏览器与本地测试服务已关闭；测试临时 PDF 目录以及本轮 output/playwright 中的三份临时源码/快照经绝对路径核验后清理。私有脚本审查快照仍仅在被忽略的 `_claude` 中，未暂存。
- 最终完整单元回归 **30 套件，539 项通过，1 项可选 65 秒慢测试跳过，9.905 秒**。传输层没有改动，未再次执行该慢测试。所有本轮修改 JavaScript 的 ESLint、简繁翻译 JSON 解析及 git diff --check 通过。没有 Google 实际生成/计费请求，因此实际识图质量、Google 对用户 PDF 的接受率和 TUN 长请求稳定性仍需正常使用验证。
- Git：继承本轮开始后完成的部署文档提交 `ff8c92620`，使用独立分支 `codex/image-preset-attachments`；图片修复为 `2d8b2bcb1`，本节随 PDF 修复另行提交。只暂存所列源码、合成测试、翻译及本日志；不提交私有配置、脚本、聊天、密钥或第三方扩展；本轮不推送远端。
- 下一步：结束当前生成后重启电脑酒馆后端并刷新页面，保持图片内联开启，用一张图正常测试。新的原生 Vertex 请求摘要 `inlineImages` 应大于 0，可据此区分“文件没进入请求”与“已发送但模型未正确识别”；若是 0 或保护报错，保留那一次错误及摘要继续追踪，不自动重发。PDF 超过 50 MB 时由用户自行处理。

## 008A · 2026-10-26（Asia/Shanghai）· 定位并修复后端合并消息的换行丢图

- 用户反馈先前多次图片修复仍未解决：拖入聊天显示不支持 JPG，附件上传虽显示图片，模型似乎未识别；提供当前 `88ec4452f` 启动信息和原生 Vertex 摘要 `inlineImages: 0`。本轮按既有图片修复范围继续定位并修正，维护本日志及本地 Git，不推送、不重提原生成、不改私人预设或扩展。基线为 `codex/image-preset-attachments` / `88ec4452f`，已跟踪工作区干净。
- 当前保存配置和真实 Chrome 页均核实为 Vertex Argon、media_inlining=true、图片支持判断=true、SPreset 后处理开启；浏览器实际加载的 Generate 含此前图片保护逻辑。当天图片消息元数据及物理文件存在，提示词管理器内有 1 张图片。只输出数量、类型和换行边界，不复制或记录聊天正文、图片数据、URL、密钥或工具正文。
- 关键证据来自用户页面已保存的该次 `itemizedPrompts.rawPrompt`：含 1 张 JPEG data URL，位于预设处理后的 assistant 消息，图片前的文本以单个 LF 结尾。`mergeMessages()` 先把媒体替换为随机 token、用双 LF 连接内容，再按双 LF 切分并对片段精确查 token。原文本末尾的单 LF 使切分后 token 前残留 LF，导致图片未还原，随机 token 被作为文字发送；因此前端的图片完整性检查通过，后端仍可得到 inlineImages=0。此前只测无此换行的合成输入，遗漏了这个后端边界；不能把当前问题再归因为图片开关或浏览器未刷新。
- 使用用户当前浏览器中的同一份已保存提示词，在浏览器本机分别执行基线和修复后的生产 `postProcessPrompt → convertGooglePrompt`（仅将 Node crypto/config 依赖换成本机浏览器兼容桩，不改转换函数）：基线 contents=24、inlineImages=0，修复后 contents=24、inlineImages=1，与用户日志的条数及丢图摘要吻合。没有将提示词发送给测试服务器或 Google；测试服务器只提供转换模块。该证据证明这份提示词的构造丢图已修正，不代表 Google 对实际图片的视觉识别已验收。
- 修改 `src/prompt-converters.js`：按经过正则转义的随机 token 本身定位媒体，移除媒体连接时加入的双 LF，保留原文换行；不再依赖切分片段必须恰好等于 token。沿用原图片/音频/视频对象及顺序，不改工具参数、认证、HTTP/2 或重试逻辑。
- 扩展 `tests/google-image-attachments.test.js`、`tests/google-request.test.js`：先确认旧代码在 LF、CRLF、三个 LF 邻接图片时 3 项失败，再确认修复后通过；覆盖 7 种合并模式、连续/重复图片及音视频顺序、原文换行，以及 Vertex/AI Studio 实际请求处理函数中 JPEG 字节、HIGH 思考和完整工具回复。所有输入均为合成数据，上游为桩。
- 完整回归最终为 **30 套件、551 项通过、1 项可选慢测试跳过，10.638 秒**。第一次 9 项失败是沙箱临时目录原子 rename 的 EPERM；换仓库内临时目录时曾从仓库根目录启动，3 项旧测试因依赖 tests 工作目录而失败；最终从 tests 目录配合 `_claude/investigation-20261026/tmp` 重跑全部通过，没有修改这些测试或生产文件写入逻辑。首次 ESLint 命令误用根目录未安装的运行器，改用 tests/node_modules 中现有运行器，四个本轮 JS 文件均通过；git diff --check 通过。
- 本次用户日志 status=200、finishReasons=STOP、toolParts=1、semanticEnd=finish-reason-observed、outcome=eof，没有给出本次 ECONNRESET 证据。textParts=0 与既有完整工具正文工作流一致，不据此自动重发。此次只修图片构造，不更改传输或工具解析。
- Git：本节与后端修复和上述合成测试独立提交；聊天拖拽变更随后单独提交。下一步完成拖拽验证记录；用户结束生成后需重启后端并刷新页面，在正常使用时观察 inlineImages，真实 Google 识图质量仍未代测。

## 008B · 2026-10-26（Asia/Shanghai）· 聊天区域拖拽附件入口与本轮交付

- 另一处独立问题：`initChatUtilities()` 的附件拖放区域只有输入区 `#form_sheld`；落在消息区 `#chat` 的文件继续冒泡到 body 的角色卡导入器 `processDroppedFiles()`。该导入器允许 PNG/JSON 等角色格式，JPG 因而提示“不支持的文件类型”。不是 JPG 解码失败，也不能用增加角色导入器的 JPG 白名单来解决图片附件。
- 修改 `public/scripts/chats.js`：同一附件委托处理器覆盖 `#form_sheld, #chat`，复用既有 handleFileAttach、文件去重和附件预览；其事件阻止传播，避免再落入 body 角色导入器。聊天区域外的角色导入入口保留，未改第三方扩展、用户设置或媒体文件。
- 在真实 Chrome 的独立本地测试页，使用生产 DragAndDropHandler、jQuery、processDroppedFiles、handleFileAttach、isSameFile 和实际注册片段，通过浏览器原生 File/DataTransfer/DragEvent 验证：基线 JPG 落在消息子元素后 attached=0、warnings=1；修复后消息区 JPG 与输入区 PNG 合计 attached=2，重复 JPG 不增加，warnings=0；聊天区外 PNG 仍走角色导入，imports=1。上传/模型调用均为 0。附件预览/UI 的其他依赖为桩，不冒充完整用户主题及 Google 端到端验收。
- 最初 Playwright CLI 的 Git Bash 包装器遇到沙箱内核对象权限问题，直接 npx 可运行但独立 Chrome 启动遇到 Crashpad 权限失败；随后通过现有浏览器连接完成只读用户页面检查和独立测试页验证，没有安装浏览器或调整权限。一次测试页导航异常等待较久，恢复后完成后续检查；用户酒馆页没有刷新、发送或更改设置。
- 本轮最终检查已包含两处源码改动：30 套件、551 项通过、1 项可选传输慢测试跳过；修改的四个 JavaScript 文件 ESLint 和 git diff --check 通过。未修改 HTTP/2、PING、生成重试、工具正文或 PDF 上限。
- Git：后端合并修复已提交 `277fa5b91`；本节与聊天拖拽修改单独提交。只暂存这两个任务的源码、合成测试及本日志，不推送远端。忽略目录内保留小型无用户数据的本地复现服务源码；独立验证页已关闭，服务已停止，未停止用户进程。
- 生效与后续：用户在没有生成运行时重启酒馆后端，并 Ctrl+F5 刷新页面以加载聊天拖拽修复；正常发图后观察摘要 inlineImages（本次所查单图提示词本机构造已由 0 变为 1）。没有为验证重发原始生成或新增 Google 计费请求，实际视觉理解质量仍需正常使用验收；若仍出现问题，应以该次新摘要继续定位。

## 008C · 2026-10-26（Asia/Shanghai）· 两轮各十张图片的计数说明

- 用户反馈第一轮发 10 张、第二轮再发 10 张，第二轮摘要 inlineImages=20，询问是否正常。本轮仅解释和记录，没有修改业务代码或设置，也未发起生成。
- 核对当前代码：`public/scripts/openai.js` 的 populateChatHistory 遍历进入上下文的历史消息，在 list 模式下逐个内联各消息媒体；`src/endpoints/backends/chat-completions.js` 的 inlineImages 统计最终 body.contents 全部消息中的 image/* inlineData part 数量，不限最后一条消息，也不是历史累计上传计数或图片文件去重计数。
- 因此，两轮各 10 张且两轮消息均仍在当前上下文、图片均被选中发送时，第二轮 10+10=20 正常；后续即使只发文字，也可能继续是 20。历史消息被裁剪、排除或媒体选择变化时，以实际构造的请求为准。这里只核对计数实现，没有抓取这次用户新请求或对图片识别结果作额外判断。
- Git：本轮起点 `c9c3855ed`，已跟踪工作区干净；只提交本条说明日志，不推送远端。无需新增测试；后续正常使用即可。

## 008D · 2026-10-26（Asia/Shanghai）· 历史图片对本轮关注范围的影响

- 用户追问：第二轮同时携带旧 10 张和新 10 张，会不会让模型对第二组关注不足。本轮仅说明质量风险与使用方法，没有修改图片发送策略、预设或设置，也未调用 Google 生成。
- 查阅 Google 官方图片理解及多模态提示词文档，并经 Context7 交叉查询。官方建议多图逐张编号、明确任务与关注对象；识别图片文字时，单图提示比多图提示更容易得到较好结果。来源：https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/capabilities/image-understanding 、https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/capabilities/design-multimodal-prompts 。未发现能够仅凭 20 张这一计数定量判断本轮关注程度的证据，不能声称新图注意力减半或保证新图不会受影响。
- 给用户的判断区分证据和推断：旧图仍进入请求已经由当前代码确认；无关历史图片可能增加关联混淆和遗漏细节的风险，是结合官方提示建议的实际推断，本轮没有对 Argon 的 20 图识别效果做对照实测。inlineImages 证明图像 part 的数量，不能衡量视觉理解质量。
- 使用建议：两批任务独立时，优先新聊天或只带本批相关原图；需要跨批比较时保留两批并明确组别及编号。保留当前聊天时可明确提示只分析本条消息新上传的 10 张、按本轮 1—10 编号；这可指导任务范围，但不会让旧图退出请求。若未来实现“只带最近一轮原图，旧图保留文字摘要”，需另行作为功能修改，本轮不自动实施。
- Git：起点 `40defa74a`，工作区已跟踪内容干净；本轮仅提交说明日志，不推送。无业务改动，无需新增测试。

## 009 · 2026-11-02 20:14（Asia/Singapore，UTC+08:00）· Windows 桌面启动脚本与动漫图标

- 用户请求：给酒馆制作与桌面其他工具相同用途的启动脚本和图标。核实安装目录为 `D:\AIsoftware\SillyTavern`；开始分支 `codex/image-preset-attachments`，HEAD `9cedcceef`，已跟踪及未跟踪工作区均干净。桌面现有快捷方式使用独立启动脚本与动漫贴纸 ICO，AiNiee 快捷方式以最小化控制台启动。
- 新增 `SillyTavern.bat`、`launcher/launch-sillytavern.ps1`：从脚本位置解析项目，检查 Node.js 20+、现有依赖及配置，直接以 production 启动当前 `server.js`，浏览器交由应用在服务就绪后打开。原始 `Start.bat` 每次执行 npm install；新增日常入口不安装依赖或更新源码，缺少依赖时提示使用原始入口。未修改原始启动脚本、业务源码、配置、用户数据、第三方扩展、预设或生成重试策略。
- 通过 `/version` 的 SillyTavern agent 标识识别已运行实例；按项目路径生成 Windows 本地命名互斥锁，避免重复点击和同时启动创建多个服务。身份不明的占用端口只报错，不结束进程。启动控制台保持与 Node 子进程关联，快捷方式以最小化方式启动，用户可还原查看日志并按 Ctrl+C 停止。增加 `-Check` 只读环境诊断和 `-NoBrowser` 启动选项。
- 新增 `launcher/sillytavern.ico`、`launcher/README.md`。图标使用内置 imagegen 生成原创白发紫眼动漫酒馆女招待、木杯及粉色聊天气泡，透明白边贴纸风格；PNG 保留于本轮输出目录，仅将包含 16/24/32/48/64/128/256 像素的 ICO 纳入仓库。新建用户桌面 `酒馆 SillyTavern.lnk`，目标为根目录 BAT，工作目录为本仓库，图标指向上述 ICO，WindowStyle=7；无同名文件覆盖。
- 验证：PowerShell 语法解析通过；安装后实际 BAT `-Check` 返回 Node v26.1.0、依赖存在、地址 `http://127.0.0.1:8000/`。用安装后的 PowerShell 脚本和 `-NoBrowser` 实际启动，约 8.41 秒就绪，`/version` 返回 1.19.0，首页 HTTP 200 且 title=SillyTavern；再次运行根目录 BAT `-NoBrowser` 成功复用同一 Node PID，进程数保持 1。ICO 的 RGBA alpha 范围为 0–255，7 种尺寸完整，256 像素预览已目视检查。快捷方式保存后重新读取目标、工作目录、图标和窗口状态，均一致。
- 验证范围：启动与复用使用真实本地服务，未打开用户浏览器、未进行模型生成或修改聊天内容；桌面资源管理器实际双击及真实浏览器自动拉起未单独操作。未重跑无关的模型/附件全套测试。自签 HTTPS、鉴权开启情况下的重复启动身份识别未实测，说明中已注明限制。
- 工具与清理：普通沙箱 Git 读取曾报 Permission denied，按授权通过提升执行的只读命令完成核查。测试清理首次因 PowerShell 将 JSON ISO 时间自动解析为 DateTime、与字符串比较不等而安全中止；核查 UTC 时间与父子命令后改按 UTC ticks 比较，仅结束本轮创建的测试 Node/PowerShell 进程，最终 8000 端口无监听。此问题只在临时验证命令，不属于交付脚本。
- Git：只暂存以上 4 个新增文件及本日志，创建聚焦本地提交 `feat: add Windows desktop launcher and tavern icon`，不推送。最终 `git diff --check`/暂存检查通过；本次提交号可由本节所属提交查询。后续直接双击桌面快捷方式正常使用，无需更改现有设置。

## 010 · 2026-11-11 11:53（Asia/Shanghai，UTC+08:00）· Gemini 4 Carbon 上线与兼容性核查

- 用户询问 Google 最新模型、当前酒馆支持、参数和价格。核查范围为官方资料、当前源码、必要的本地设置字段与合成输入。仅更新本日志，业务源码、设置、第三方扩展和运行中的酒馆未操作。无实际 Google 生成、计费、账号权限或 TUN 测试，未读取凭据、聊天或真实工具正文。
- 公开模型 `gemini-4-carbon` 于 2026-11-10 正式开放。Gemini Developer API 提供付费调用，Google Cloud（Vertex / Gemini Enterprise Agent Platform）提供 `global`、`us`、`eu`。输入、思考、工具调用及输出共用 1,048,576 token；流式单段 65,536，直接 HTTP 非流式单段 32,768。Cloud 的 long decode 需 `v1beta1` 及续段机制。思考用 LOW / MEDIUM（默认）/ HIGH，自定义 temperature、topP、topK 被忽略。支持文本、图像、音频、视频及 PDF 输入，输出文本，支持函数调用。Cloud GenerateContent 的 PDF 内联规格为 256 MB/part、3000 页/文件，本地原始 PDF 仍受旧 Argon 专用判断及 50 MB 单文件预算限制。来源：[发布公告](https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-4-carbon-now-available/)、[Cloud 型号规格](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/4-carbon)、[Cloud Gemini 4 指南](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/start/get-started-with-gemini-4)、[Developer API 型号规格](https://aistudio.google.com/docs/models/gemini-4-carbon)。
- 标准在线每百万 token（输入 / 缓存命中输入 / 含思考输出）：Developer API 与 Cloud Global 至 11-30 为 $2 / $0.10 / $10，12-01 起 $4 / $0.20 / $20。Cloud 非 Global 对应 $2.20 / $0.11 / $11 和 $4.40 / $0.22 / $22。Cloud 促销通过合资格净支出返还 50% 抵扣额体现。Developer API 无免费档，仅隐式上下文缓存。CursorBench 4.0 的 Carbon High 60.4%、Medium 60.1%、Argon High 52.9%，评测成本分别为 $9.22、$8.49、$4.57；ARC Prize 的 99.1% 来自能跨请求保留推理状态的 Provider Adapter，标准 harness 最佳 65.1%。这些成绩不作为酒馆写作或图文质量实测。来源：[Developer API 价目](https://aistudio.google.com/docs/pricing#gemini-4-carbon)、[Cloud 价目](https://cloud.google.com/model-garden/pricing)、[CursorBench](https://prod.cursor.com/evals)、[ARC Prize](https://arcprize.org/results/google-gemini-4-carbon)。
- 代码证据：`public/index.html` 的两处 Google 下拉均无 Carbon。原生 Vertex 可用本机已安装的 Vertex-Custom-Models 扩展添加模型 ID；当前保存的是 Vertex Full / global / Argon，扩展清单已有 Argon、没有 Carbon。AI Studio 通过 `google-models.js` 读取并过滤 `models.list`，若返回含 `generateContent` 的 Carbon，就会放入 Other。后端 `sendMakerSuiteRequest` 可以构造 Carbon 的请求 URL，但 `isThinkingConfigModel` 与 `calculateGoogleBudgetTokens` 只对 Argon 提供 Gemini 4 思考映射。前端图片、音频和视频能力检查均不识别 Carbon，浏览器和服务器共享的原始 PDF 判断仅允许原生 Vertex Argon。现有 Vertex 请求使用 `/v1`，没有处理 long decode 的 `continuation_token`。
- 验证：使用生产处理函数及替换网络传输的 8 个合成请求组合（Vertex / AI Studio × Argon / Carbon × 流式 / 非流式）。选 High 并开显示思考时，Argon 发出 `HIGH` 与 `includeThoughts`，Carbon 缺整个 `thinkingConfig`，按官方默认预计为 MEDIUM。Carbon 请求仍包含函数声明，完整工具正文及非流式回复中的签名通过测试，另测有签名的合成工具历史可回传。流式只验证请求构造及转发入口，转发及上游均为桩。用合成列表确认 Carbon 可被 AI Studio 列表解析，未请求用户账号的真实列表。实测 Carbon 本地图片/视频/音频/PDF 能力检查为 false。补测上下文范围，锁定且无元数据时回退 128,000，样本元数据可用时读 1,048,576，解锁返回 2,000,000。当前保存的上下文上限为 2,000,000，流式输出上限 65,535；前者是酒馆设置值，不能改变 Google 的输入输出共用上限。
- Git：起点 `codex/image-preset-attachments` / `9f31f5b71`，工作区干净。`git ls-remote` 确认 Termux 使用的个人远端 `main` 当时指向同一源码提交；本轮只有日志改动，未提交或推送。若后续实施，优先补齐模型入口、思考映射、上下文上限和附件判断，以合成测试覆盖完整工具回复、图片与 PDF 后，再核实账户实际可用性及真实流式结果。Long decode 与更大的本地附件预算需独立验证。

## 011 · 2026-11-11 12:08（Asia/Shanghai，UTC+08:00）· 接入 Gemini 4 Carbon

- 用户授权将 Carbon 正式接入模型列表、思考档位、上下文和多模态附件，重点验收图片、原始 PDF、工具参数正文的流式传递。沿用现有 Vertex 与 AI Studio REST 入口、完整工具参数和单次提交策略。业务改动聚焦公开模型 `gemini-4-carbon`，原始 PDF 继续由原生 Vertex 提供。
- `public/index.html` 将 Carbon 加到两个 Google 下拉，`public/scripts/gemini-models.js` 共享准确的模型识别与上限。`src/prompt-converters.js`、Google 生成处理器将 Carbon 的 Minimum/Low → LOW、Medium → MEDIUM、High/Maximum → HIGH，Auto 交给服务端，显示思考由 includeThoughts 单独控制。请求省略 Carbon 的固定采样参数。Vertex 支持 global 与官方 us/eu 多区域域名，Carbon 在其他区域会返回明确提示。HTTP/2 的代理和域名检查允许这两个官方域名，保留已有保活、转发和取消行为。参考 [Cloud Gemini 4](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/start/get-started-with-gemini-4)、[端点表](https://docs.cloud.google.com/gemini-enterprise-agent-platform/resources/locations?hl=en)。
- `public/scripts/openai.js` 限定 Carbon 界面和组装提示词使用 1,048,576 的共用窗口，从中预留本轮输出。浏览器和后端限制单次流式输出为 65,536、非流式为 32,768，包含思考和工具输出。Argon 的历史设置处理沿用原逻辑，未接入 Long Decode。
- Carbon 在两个来源使用现有图片、音频、视频内联入口。将 `image-preservation.js` 泛化为 `media-preservation.js`，Carbon 在现有 SPreset 文字转换期间保护三类媒体，并在后续提示词事件核对媒体；其他 Google 模型沿用只保护图片的行为。现有共享原始 PDF 检查接纳 Carbon 和原生 Vertex Argon，旧引用可直接使用。更新附件菜单、说明和简繁中文；酒馆仍使用单文件 50 MB、请求合计 100 MB 等本地预算。
- 完整单元回归为 30 套件、574 项通过、1 项可选 65 秒 HTTP/2 慢测试跳过。新增合成场景覆盖两条 Google 路径的全部思考档位、多个 Vertex 区域、Carbon 输出与解锁上下文上限、音视频/图片内联和文字后处理，以及 PDF 与图片的同一请求。实际本地 Express 上传、生成和 SSE 转发把合成 PDF 与图片的原始字节送到模拟 Google；工具事件跨 UTF-8 字节分块后，真实前端解码和 ToolManager 保留中文、换行、引号与签名，执行一次。独立的本地 TLS HTTP/2 案例确认延迟的完整工具 SSE 和两次以上的 PING ACK。修改的 JS ESLint、语法检查、简繁 JSON 与 git diff --check 通过。
- 实际浏览器验证使用临时数据根和 18113 端口，确认 AI Studio/Vertex 原生下拉均可选 Carbon，界面上下文 1,048,576，真实浏览器上传了一页合成 PDF 与一张合成 PNG，生成请求含一个 PDF 引用、图片、High、65,536 和已注册的工具。模拟 SSE 中工具正文和签名一致，只提交、执行一次。Playwright CLI 的独立 Chrome 因 Crashpad 启动失败，DevTools 工具的专用 profile 被占用，最终使用 Playwright 连接的隔离上下文。浏览器验证未调用 Google，也未加载用户聊天或私有预设；真实 Google/TUN、账户权限和实际识图仍未验证。测试标签页、进程和临时文件已清理。
- 浏览器验证副作用：临时设置触发了全局扩展自动更新，实际安装的 JS-Slash-Runner 从 `333e8a1` 快进到 `91a706c`，扩展工作区干净，`ORIG_HEAD` 指向原版本。已停止测试实例并告知用户。恢复扩展的原始本地分支位置需遵循用户的 Git 历史修改授权要求。此扩展位于主仓库忽略目录，不纳入本次 Carbon 改动。
- 主仓库基线为 `codex/image-preset-attachments` / `9f31f5b71`，起始只含上轮调查日志的未提交改动。Carbon 源码、合成测试和第 010/011 节一起纳入本次交付范围，未推送。日常酒馆实例和用户配置没有切换，使用时在结束当前生成后重启酒馆并刷新，再从模型列表选择 Carbon。

## 015 · 2026-11-18 13:51（Asia/Shanghai）· 内置 Gemini 4 Hydrogen、Argon 和 Gemini 3.8 Flash

- 用户要求将 Hydrogen 和之前更新过的模型直接放入内置菜单。核对时，两个聊天菜单已有 Carbon，Argon 仍来自本机自定义型号，两个图片描述菜单均缺少 Gemini 4，四个菜单也都缺少 3.8 Flash。补齐四处选项，保留已有模型选择。独立新连接的 Vertex 默认区域改为 `global`。已配置的区域照常读取。
- 型号与限制依据 [AI Studio Hydrogen 规格](https://aistudio.google.com/docs/models/gemini-4-hydrogen)、[AI Studio 迁移指南](https://aistudio.google.com/docs/whats-new-gemini-4-hydrogen)、[Cloud Hydrogen 开发指南](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/guides/gemini-4-hydrogen) 和 [Cloud 3.8 Flash 规格](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/3-8-flash)。三个 Gemini 4 型号输入输出共用 1,048,576 token。Hydrogen 的 Maximum 发出 XHIGH，单次普通或流式输出最多 65,536。Carbon 和 Argon 的 Maximum 为 HIGH，普通 REST 单次最多 32,768，流式单次最多 65,536。3.8 Flash 保留自己的输入与输出预算及思考档位。两个原生 Google 来源共用相应的预算与请求规则。
- `public/index.html` 与内置 caption 扩展补齐型号。浏览器实测发现图片描述切换到 Vertex 时会选中隐藏的 AI Studio 同名选项，已按供应商恢复选择。共享型号逻辑、请求转换、聊天/图片描述端点、媒体和原始 PDF 提示及简繁中文随型号更新。Hydrogen 复用原生 Vertex 的 PDF 上传路径。Vertex 聊天及图片描述按区域使用对应主机，旧型号带项目 ID 的 Express 聊天沿用原主机。图片描述拼接最终文本片段。
- Gemini 4 回传已有同型号文本签名。Google 返回工具调用 ID 时，工具调用记录在原本地标识旁保留该 ID，同来源同型号的后续请求将它写入匹配的调用与结果。没有该字段的历史沿用原流程。保持完整工具参数和单次提交。
- 最终全量 Jest 使用 `VERTEX_LONG_IDLE_TEST=1`，31 套件、653 项全部通过（77.6 秒）。本地 Express、模拟 Google 和本地 TLS HTTP/2 覆盖 Vertex/AI Studio 请求、图片和 PDF、工具正文跨 UTF-8 分块及下一轮签名与 ID、区域路由和 65 秒保活。修改的 JS 按项目 ESLint 配置和 `node --check` 检查通过，简繁 JSON 与 Git 空白检查通过。
- Playwright 使用独立 Chrome、临时数据根与 18186 端口，禁用扩展自动更新，发现列表只提供内置图片描述扩展。实测两个聊天来源均可选择 Hydrogen 并在刷新后恢复，上下文控件上限为 1,048,576。图片描述两个来源的四款型号分别只出现一次，切换与刷新均选中对应供应商的选项。模拟与浏览器验证没有调用 Google 生成，未测账号权限、实际识图或 TUN。原有自定义扩展的 Argon 条目仍由该扩展管理，用户可直接选内置分组。
- Git 起点 `codex/image-preset-attachments` / `c3fc126d1`。本轮本地提交只收录模型相关源码、测试和本节，起点已有的日志第 012–014 节及 `launcher/README.md` 单独保留。日常酒馆重启并刷新页面后可选用内置模型。远端与手机部署未更新。

## 017A · 2026-11-18（Asia/Shanghai）· 普通附件缺失时保留正文

- 用户同意选取上轮列出的四项官方修复，并确认通过验证后发布至个人 `main` 与 Termux 更新源。起点为 `76f33a29e`，分支 `codex/image-preset-attachments`。已有未提交的日志和启动器说明单独保留。
- 采用 [上游附件修复](https://github.com/SillyTavern/SillyTavern/commit/11520ce4afa23fd0c137701253f8450389cbb4e7)。`public/scripts/chats.js` 将下载错误以字符串交给提示框，普通附件全部不可用时直接返回消息原文。合成 404 对照中，前后各发起 1 次下载，附加到正文的空前缀从 2 字节降至 0。补充两项附件回归，验证旧前缀长度会清除，同一消息里仍可用的原始 PDF 保留在原位置。

## 017B · 2026-11-18（Asia/Shanghai）· 采用上游依赖锁更新

- 采用 [上游依赖补丁 #6210](https://github.com/SillyTavern/SillyTavern/pull/6210)。仅调整 `package-lock.json`，`package.json` 与现有版本范围一致。在独立目录按新锁干净安装 672 个生产包；确认本机无酒馆 Node 服务运行后，在日常安装中按锁更新，安装路径与版本同干净安装的差异为 0，锁文件与上游候选逐字节一致。
- 使用同一 npm 公共注册表、同一时段及两份锁文件做对照。包括开发依赖时，审计报告从 83 项降至 61 项；只计生产依赖时从 75 项降至 54 项（减少 28%），其中 critical 从 4 降至 2、high 从 54 降至 40。开发依赖和生产依赖都未使用强制大版本升级。这些为审计报告计数。

## 017C · 2026-11-18（Asia/Shanghai）· 允许停止等待最终 token 计数

- 采用 [上游流式停止修复 #6158](https://github.com/SillyTavern/SillyTavern/pull/6158)。`StreamingProcessor` 等待最终计数时监听现有 abort 信号，停止后即可收尾并释放监听器。继续使用同一次生成的文本与现有传输逻辑。
- 对比生产类的 `onProgressStreaming` 与 `onStopStreaming`，给计数器注入相同的 250 ms 延迟，每个版本各测 5 次。计数已开始后按停止，到收尾返回的中位数从 263.01 ms 降至 0.03 ms。两边均只请求一次计数。正常结束和进入收尾前已停止的对照均能记录实际计数；此实验度量本地等待，不度量模型生成速度。

## 017D · 2026-11-18（Asia/Shanghai）· 保存正文与思考编辑

- 合入[保留消息原始文本 #6184](https://github.com/SillyTavern/SillyTavern/pull/6184) 与[编辑框关闭修复 #6212](https://github.com/SillyTavern/SillyTavern/pull/6212)。正文与思考同时编辑时保留 Markdown、空行和显示时被正则隐藏的内容。两个上游提交的浏览器用例随源码一起合入。
- 首次浏览器回归 25 项中有 3 项失败。将同一隔离服务的正文与思考前端脚本切回合并前 `76f33a29e`，相同依赖与浏览器复现相同的 3 项失败。用例重新初始化处理器，已移除的思考编辑框仍收到保存回调，旧代码将缺失的值转成字符串。已补充编辑框存在性检查，保留用户有意保存的空文本。原有断言保持不变。
- 终验覆盖 655 项 Jest（含 65 秒本地 HTTP/2 慢测）、40 项 Playwright（原文、思考、工具消息、滑动切换与渲染）以及 14 项 Termux 管理测试。浏览器连接从 Git 归档构建的独立实例，使用合成聊天与新锁文件的干净依赖。日常 Windows 启动器 `-Check`、ESLint、JS 语法及 Git 差异检查通过，未调用真实模型。
- 本次按四项分别提交。发布目标为 `Linpeaks/SillyTavern-Vertex:main`，该分支同时是 Termux 的更新源。本地合并保留个人 Gemini 4、原始 PDF 与工具调用实现。

## 018 · 2026-11-18（Asia/Shanghai）· 修复 Git 管理组件的两项 critical

- 用户要求说明电脑与 Termux 的实际影响，并在可兼容升级时修复，确认本次发布到个人 `main` 和 Termux 更新源。基线 `41ac01415`，已有日志和启动器说明单独保留。
- 对照 npm 公共注册表、锁文件及 GitHub 安全公告。生产依赖为 `simple-git@3.36.0` 和 `@simple-git/argv-parser@1.1.1`。[CVE-2026-102828](https://github.com/advisories/GHSA-x6jw-m9v5-85vh) 涉及 Git 提交附注的命令配置校验，[CVE-2026-102829](https://github.com/advisories/GHSA-v5rq-49vh-5v5c) 涉及编辑器环境变量校验。两项都需不受信任的一方能影响有关配置或环境，并使 Git 执行相应操作。可能的执行权限与启动酒馆的用户或 Termux 应用相同。
- 使用点涉及版本查询、扩展管理、服务端插件管理。聊天、模型流式回复、原始 PDF 和图片处理不依赖这两项功能。检查到的管理入口使用固定的 Git 操作，没有把任意 Git 配置或编辑器环境直接交给聊天请求。电脑现有配置只监听本机且关闭服务端插件；Termux 启动脚本默认只监听本机，`st update` 使用系统 Git。未检查手机的实际安装配置。
- 更新 `package.json` 和锁文件，将 `simple-git` 升至 4.1.0，传递依赖解析为 `@simple-git/argv-parser` 3.0.0。按 [v4 迁移说明](https://github.com/steveukx/git-js/releases/tag/simple-git%404.0.0) 迁移 5 处引用到命名导出，沿用默认安全检查。日常 Windows 安装中只更换 2 个包，生产依赖路径和版本与独立 `npm ci` 安装一致。
- 采用同一 npm 注册表的生产审计，critical 从 2 降至 0，总计从 54 降至 52（40 high、12 moderate）。包含开发依赖时 critical 同为 0。隔离的 Windows 实例通过 HTTP 管理入口从合成仓库安装扩展、查询版本、列出与切换分支、识别可用更新并快进；插件 CLI 也完成安装和快进。验证使用全新数据和测试仓库。Windows 启动器检查、JS 语法、ESLint、Termux 的 14 项管理测试均通过。
- 完整 Jest 31 套件、655 项全部通过（76.5 秒），含 65 秒的本地 HTTP/2 慢测。未调用 Google 生成或改动已安装的第三方扩展。

## 019A · 2026-11-19（Asia/Shanghai）· 内置 Gemini 4 Neon

- 用户要求调查 Neon 与 Flex 并提供支持。起点为 `codex/image-preset-attachments` / `5d06058dd`。已核对 [Google 发布公告](https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-4-neon/)、[AI Studio 型号页](https://aistudio.google.com/docs/models/gemini-4-neon) 与 [Vertex 型号页](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/4-neon?hl=en)。公开 ID 为 `gemini-4-neon`，11 月 18 日发布。部分地区的 Vertex 访问需要经过验证的企业客户资格。
- AI Studio 与 Vertex 的聊天、图片描述菜单均内置 Neon。三个 Vertex 位置为 `global`、`us`、`eu`。Neon 的输入与输出合用 1,048,576 token；酒馆单次流式或非流式请求最多输出 65,536 token。Auto 使用模型默认 HIGH；Maximum 发送 XHIGH。沿用现有图像、音视频、完整工具调用、签名，以及原生 Vertex 的 PDF 入口和本地预算。保留已有默认模型。
- 定向验证覆盖两种来源的思考与上下文、三个 Vertex 位置、合成图片和原始 PDF、流式工具正文、调用 ID 及后续回传。四个内置模型入口中 Neon 各出现一次。未用真实账号生成。

## 019B · 2026-11-19（Asia/Shanghai）· 区分 Google 两个 API 的 Flex 计费

- [AI Studio GenerateContent Flex](https://ai.google.dev/gemini-api/docs/generate-content/flex-inference) 列出 Neon。按[官方定价](https://aistudio.google.com/docs/pricing#gemini-4-neon)，付费项目每百万输入 / 输出 token 的 Standard 为 $3 / $15，Flex 为 $1.50 / $7.50。Flex 可能排队，容量不足会拒绝请求。[Vertex Flex PayGo](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/flex-paygo?hl=en) 仅列部分 3.8 Flash 及更早型号，且限 `global`。Vertex 上 Neon 的 Batch 价格不代表在线 Flex 支持。
- 两个连接的聊天设置与图片描述设置分别保存 Flex 选择，初始为关闭。AI Studio 使用请求体顶层 `service_tier: "flex"`；支持的 Vertex 请求使用 `X-Vertex-AI-LLM-Request-Type: shared` 和 `X-Vertex-AI-LLM-Shared-Request-Type: flex`。界面和后端共用型号、区域规则。已有 Flex 选择与新型号或区域不兼容时可关闭，继续要求 Flex 的请求会被阻止。Vertex 的 20 MB 上限按完整序列化请求的 UTF-8 字节计算。保留单次提交，容量错误不自动重试或切换到更贵的服务。
- 隔离 Chrome / Playwright 实测 AI Studio Neon 可选 Flex、Vertex Neon 仅可用标准档、Vertex 3.8 Flash 可在 global 使用 Flex；切到 eu 后需关闭 Flex 才能按标准价继续。图片描述独立构造一次合成 Flex 请求，刷新后模型与两个来源的选择均恢复。Jest 验证普通与流式双来源协议、429/503、一次提交、Vertex 20,000,000 与 20,000,001 字节边界。未测真实 Google 请求、账号资格、账单或手机实机。
- 最终全量 Jest 31 套件共 727 项通过（78.5 秒，包含 65 秒 HTTP/2 慢测）。Termux 管理回归 14 项通过。改动 JS 的 ESLint、语法和 Git 差异检查通过。按项目常规快进发布至个人 main，旧有未提交说明留在本机。

## 020A · 2026-11-24（Asia/Shanghai）· 合入官方 1.19.1

- 用户先要求筛选近期更新，随后同意实施。核对时，本地 `codex/image-preset-attachments` 与个人 `main` 均为 `f3261dd1c`。从官方 [1.19.1](https://github.com/SillyTavern/SillyTavern/releases/tag/1.19.1) 的发布提交 `82b64a45c` 合并，保留上游提交历史。起点已有的其他日志段落、`AGENTS.md` 与启动器说明仍由原工作区保留。
- 上游修复消息及角色卡作者备注中的样式块、CharX/BYAF 导入时的资源目录，以及用户备份和删除接口对现有账户的检查。合并影响 9 个上游文件。包清单和锁文件仅更新应用版本号，保留个人版的 `simple-git@4.1.0`。
- 在包含本次提示词修复的最终源码上，全量 Jest 32 套件、735 项通过，耗时 78.4 秒，包含 65 秒的本地 HTTP/2 保活、Google 双来源、PDF 和附件回归。临时空数据实例返回 HTTP 200，独立 Chrome 的两项样式渲染测试通过。改动源码通过项目 ESLint，变动 JS 通过语法检查。手机与真实 Google 生成未实测。

## 020B · 2026-11-24（Asia/Shanghai）· 扩展提示词条件过滤与慢保存评估

- 采用上游 [#6231](https://github.com/SillyTavern/SillyTavern/pull/6231)（`5a609474a`）的两个文件。按位置、深度及角色筛选后，`getExtensionPrompt` 等待各条件函数返回，再按原顺序选择文本。上游浏览器回归覆盖同步和异步条件以及无条件提示词。5 条合成输入中，旧逻辑选中 5 条，修复后只选中应保留的 3 条。
- 用最终工作区和空数据启动隔离实例，关闭测试实例的扩展和自动更新。独立 Chrome 共 13 项通过，覆盖条件提示词、消息样式、工具消息删除和正文/思考编辑；Termux 管理脚本的 14 项隔离回归全部通过。
- 单独检查 [慢保存补丁 #5983](https://github.com/SillyTavern/SillyTavern/pull/5983)。从该提交读取真实 `saveChatConditional`，用可控制的计时器与模拟写入测试。在模拟的 60 秒超时后第二次保存写入版本 2，延迟的第一次保存随后写入版本 1，最终留下旧版本。这是合成顺序测试。该补丁暂缓，后续改动需保证晚完成的旧写入不能覆盖新消息。
- 按既有授权将通过验证的两项改动快进发布到个人 `main` 和 Termux 更新源，随后核对远端提交及干净安装、启动检查。

## 021A · 2026-11-24（Asia/Shanghai）· Linpeak个人发行与更新

- 用户决定独立维护个人版本，平时更新与发布以个人 main 为准，官方改动按需选用。由与个人远端一致的 `265bcb23b` 新建本地 `main`，跟踪 `origin/main`。原开发分支及起点已有的三处未提交文档保留。
- `package.json` 的 `personalEdition` 统一记录名称与个人版号（Linpeak 0.1.0）。`version` 继续表示 SillyTavern 1.19.1 兼容基线，旧客户端及扩展继续读取原协议字段。个人仓库地址、首页及浏览器标题、服务端启动信息、Windows 启动器和 Termux 状态接入个人版标识。保留上游署名和许可证。
- 两个 Windows 更新批处理共用 `launcher/update-personal.mjs`。只在干净的个人 main 上检查指定 origin，使用已读取的远端提交做快进，去掉原有自动切分支、rebase 和 autostash。依赖安装失败会中止启动。日常桌面启动仍独立于更新。改正 Windows 与 Termux 更新说明，个人仓库创建 Release 时跳过上游 npm 发布工作流。
- 临时 Git 检查覆盖个人 main 快进、已是最新版、工作区有改动、错误分支、错误远端及存在未发布提交；忽略文件在快进后保留。Windows 启动器 `-Check` 与隔离服务的 `/version` 均返回个人版信息。Git Bash 实际执行 Termux 状态函数显示两个版号，14 项隔离管理测试通过。

## 021B · 2026-11-24（Asia/Shanghai）· 发送前核对与本轮图片选择

- 聊天补全输入框提供可折叠的附件预览。按当前模型能力、列表/画廊模式和草稿选择显示新图、历史图与 PDF 文件名、原件/提取文本方式；Google 连接显示模型和 Standard/Flex 选择。草稿数字标明为上下文裁剪前的估算。面板折叠时跳过历史扫描。
- 勾选“本轮只发送新消息的图片”时，在新用户消息的附加信息保存选择；仅在组装发给模型的消息副本时排除其他消息的图片。画廊当前选择、音视频、PDF、聊天里的图片和历史工具参数均保留。后续工具调用或同轮重新生成继承该用户回合的选择，下一条用户消息恢复默认。
- 可单次勾选“下一次发送前核对”。在预设、扩展和上下文预算处理后，从最终的浏览器请求读取模型、Google 计费档、图片总数与原始 PDF 引用，显示对应文件名。取消在提交前结束，确认后只发送一次。普通发送无需确认。
- 隔离 Chrome 验证确认前请求数为 0，取消后为 0，确认后为 1；原件名包含尖括号时按文本展示。两轮实际上传/生成流程使用本地模拟模型，第一轮只传新图 1 张，下一轮恢复 2 张，已保存的历史图仍可用。390 像素宽视口覆盖输入面板与两轮操作。全量 Jest 32 套件、735 项通过，含本地 HTTP/2 慢测。浏览器回归覆盖新增功能、消息编辑、样式渲染、提示词过滤与工具消息删除共 16 项。未调用 Google，未在 Android 实机运行。

## 021C · 2026-11-24（Asia/Shanghai）· 本地版本可退役代码清查

清查以 Windows 桌面启动器、Node 浏览器版、个人 GitHub main 与 Termux 为日常路径。以下结论来自 Git 跟踪文件、启动脚本、package scripts、工作流触发条件及扩展发现代码。调查没有删除下列可选模块。

| 范围 | 已核对的调用入口 | 处置建议和影响 |
| --- | --- | --- |
| Replit 托管 | 根目录 `.replit` 调用 `start.sh`，`replit.nix` 提供 Replit 环境；个人启动器、Termux 和部署测试均不读这两个文件 | 可优先清理两份 Replit 配置。保留通用 `start.sh`。 |
| 公网隧道 | `Remote-Link.cmd` 单独下载和启动 cloudflared，将本机 8000 端口公开；两个日常启动入口均未调用 | 始终在本机访问时可移除这个批处理；移除会失去它提供的公网分享快捷方式。 |
| Electron 桌面外壳 | `package.json` 的 `start:electron` 进入 `src/electron/`。该目录有自己的包、锁文件、两个启动脚本及 Electron 入口，共 5 个文件 | Windows 快捷方式使用系统浏览器，不加载 Electron。若确定只用浏览器，可连同 npm 入口一起移除。 |
| Docker、Bun、Deno | `Dockerfile`、`docker/`、`.dockerignore` 及 Docker 工作流用于镜像；`start:bun`、`start:deno` 是按需运行的包脚本 | 只在放弃相应部署方式时移除。Docker 发布任务已限定官方仓库；删除镜像文件不会减少日常模型请求或上下文。 |
| GitHub 项目管理与发布 | 11 个工作流中有 7 个用于维护 issue/PR（自动管理、合并通知、陈旧工单、开关事件、冲突检查），另有 PR 检查、Docker、npm 和 Termux 部署工作流 | 七项社区管理流程可按协作需要停用；保留个人 main 依赖的 Termux 干净安装和启动验证。npm 发布已加官方仓库条件。 |
| 其他模型提供商和扩展 | 聊天补全共用 `public/scripts/openai.js` 和后端请求入口；扩展由 `src/endpoints/extensions.js` 按 manifest 动态发现，历史预设亦通过来源标识恢复 | 可优先隐藏闲置菜单。仅凭静态引用无法认定模块无人使用，尚未逐一验证删除后的预设、第三方扩展和迁移链。 |

## 022 · 2026-11-24（Asia/Shanghai）· 个人版名称更正为 Linpeak

- 用户指定个人版的公开名称为 Linpeak。已统一应用版号元数据、README、更新说明、既有项目日志和浏览器标题断言，个人版号继续使用 0.1.0。
- Windows 启动器、Termux 状态函数、隔离实例的 /version 接口和 Chrome 标题均显示 Linpeak。已扫描当前受 Git 跟踪的文件内容与路径，并核对公开仓库名和简介。此次通过个人 main 正常快进发布。

## 023A · 2026-11-25（Asia/Shanghai）· 原生 Vertex 后台任务

- 用户要求解决手机切应用、刷新后 Carbon 长回复可能消失的问题。起点为个人 main / `cb0a28a2a`。桌面与 Termux 继续共用源码，增加需要用户身份的 Vertex 任务接口。领取与取消均按服务端账户校验。
- 复用既有聊天生成入口、提示词转换、原始 PDF、Google 身份验证和 HTTP/2 转发。任务拥有独立的输出流，关闭浏览器连接后仍可接收同一次模型响应。收到开始指令后只接受一次启动。浏览器可以读取完成的原始流或非流式结果；应用结果前需要原子领取，同一工具调用不会因为两个页面竞争而再次执行。
- 结果只保存在服务进程的有界内存中。每个任务最多 16 MiB，运行及完成后的保留期各最多 1 小时，单账户最多 4 个，服务最多 12 个。手动停止销毁上游。HTTP/2 任务与传输诊断共用 SSE 进度观察器。传统生成端点仍按其原有连接生命周期执行。
- 本地 Express + TLS HTTP/2 模拟上游测试覆盖流式/非流式、中文跨字节切分、重复启动、重复读取、跨用户访问、竞争领取及主动取消；相同生成请求只到达模拟上游一次。全量 Jest 32 套件、738 项通过，包含 65 秒保活及原生 PDF/签名/媒体回归。

## 023B · 2026-11-25（Asia/Shanghai）· Linpeak 0.2.0 移动恢复与渲染

- 手机和平板默认开启原生 Vertex 后台接收，桌面可选。普通发送、正常工具后续轮次及重新生成可用；续写、切换候选和静默请求沿用原流程。后台模式使用预设指定的上游流式或非流式协议，显示进度与等待时长，收齐后通过原有消息和工具处理流程写入。界面可关闭该选项以使用原先的逐字显示。
- 本地仅存账户对应的任务编号、模型、聊天标识与末条消息校验等恢复信息。刷新后核对原聊天和模型，生成 POST 不重试；状态查询和结果下载可以重连。停止指令离线时暂存，恢复连接后发送。领取后页面若在工具执行或保存期间退出，可查看原始结果；不会再次运行该工具。缺少相应工具时保存完整参数供查看。临时聊天刷新后可查看原结果，服务重启或系统回收会使内存任务失效。
- 初始历史条数采用原默认 100 的同一组 120 条输入，浏览器实测桌面创建 100 个消息节点，手机创建 30 个，减少 70%；两端上滑后均显示 120 条。常规流式模式在手机可见时刷新上限 15 FPS，隐藏时暂停正文重绘，回来补齐。此处测量为节点数，没有实测手机 CPU、耗电和实际帧率。
- 无头 Chrome 模拟网络中断、开始回执丢失、结果下载中断、页面冻结/刷新、离线停止，以及缺少工具时只读查看。另用实际酒馆生成端点、浏览器、本机 TLS HTTP/2 模拟 Google 做整链路验证：让模型在页面冻结时完成任务，关闭旧页并在新页接回。完整工具正文、签名和调用 ID 经正常流程落入聊天一次，工具执行一次；上游两次请求分别为原始生成和携带工具结果的后续生成。再次刷新仍只保存一份。未调用真实 Google，未测试 Android 物理锁屏和系统杀进程。
- 最终桌面和移动视口浏览器回归共 20 项通过。额外的真实端点 + 本机模拟 HTTP/2 验证还覆盖重新生成：旧页面关闭后，新页只替换原答案，工具正文只保存一次。项目 ESLint、简繁本地化核对及 Termux 的 14 项隔离管理回归通过。按既有授权发布至个人 main 及 Termux 更新源。

## 024A · 2026-11-25（Asia/Shanghai）· 各文本生成接口共用后台任务

- 用户要求切换模型或 API 后仍能领回同一条回复，并询问一小时的起算点。核对起点 `8e94402d7`：0.2.0 的后台任务接受原生 Vertex Express 和服务账号，不按模型名筛选；代理和其他 API 未接入，领取也要求当前选择匹配原连接。
- 同一套账户隔离的任务现在复用聊天补全、文本补全、Kobold、NovelAI 的实际生成处理器。AI Horde 只提交一次，随后按远端返回的 ID 查询或取消。代理与非 Google 流由任务持有连接。保留旧版 Vertex 任务入口。Ollama 的 NDJSON 按记录转换为 SSE，覆盖一个汉字被切在两个网络块之间以及同一块含多条记录的情况。
- 生成最多运行一小时，完成时重新起算一小时的内存副本保留期。状态接口返回到期时间，读取、领取均不续期。主动清除、开始下一项替换已领取结果或服务重启可提前释放。正常保存的聊天单独存储。
- 本地实际生成处理器配合模拟上游验证一次提交、多次取回、Horde 排队时取消原任务、Ollama UTF-8 分块及两段计时。全量 Jest 33 套件、745 项通过，包含 65 秒 HTTP/2 空闲回归。未调用商业账号或真实 Horde 工作者。

## 024B · 2026-11-25（Asia/Shanghai）· Linpeak 0.3.0 跨连接领取

- 手机与桌面共用新版。普通发送、重新生成使用提交时的来源、模型及协议解析结果，回原聊天核对消息位置后再领取。面板显示原来源、模型和已完成副本的到期时间。切换候选、续写和静默请求沿用原有流程。手机默认开启后台接收，桌面可在输入框上方开启。
- Google 签名、工具调用 ID、分段工具参数、思考及可用图片均按原协议处理。切换连接后可用工具的结果归入原聊天；新的工具后续模型轮次、自动续写及自动切换候选需核对原连接。旧 API、旧模型或另一项 API 密钥接回的结果不会自动触发新连接的后续生成。工具缺失或聊天末尾已变化时可查看副本。
- 隔离 Chrome 的 32 项恢复与聊天回归通过。自定义接口经真实本地服务分别发送纯文本及分段工具流，切换主 API 后两种情形均只提交一次。另覆盖文本补全流式/非流式切换到聊天补全、Vertex/AI Studio/Claude 通过本地模拟代理、Cohere 事件解码、刷新、开始回执或下载丢失、离线停止以及原聊天消息保存。Carbon 工具测试中，切换 API 后为 1 次原始模型调用，原连接对照为 2 次（含工具回传）；两组工具均执行 1 次。
- 14 项 Termux 管理回归通过。后台接收的运行条件是酒馆服务仍在运行且能继续取得原上游的结果。本轮未测试 Android 实机锁屏、真实模型或实际计费。部署目标是个人仓库 `main`。

## 025A · 2026-11-25（Asia/Shanghai）· 后台回复自动写入原聊天

- 用户希望手机离开后，已完成的回复能够在第二天从原聊天读取。基线 `609ddedb2` 由浏览器领取并写盘。本次为有聊天文件的角色聊天及群聊登记目的地，任务完成后由酒馆服务独立写入 JSONL，原浏览器可以关闭。临时聊天沿用原有内存行为。
- 生成处理器保存原模型的文本、候选、思考、签名、支持的内联图片和完整工具参数。工具独有的正文可直接阅读，未执行的调用单独记录。后台写盘本身不会执行扩展或启动后续模型请求。
- 角色或群组、聊天完整性标识、消息位置、提交时文件指纹共同决定是否写入。正常发送追加一条，重新生成确认原答案后替换。常规保存与后台提交在同一聊天文件上串行，旧页面不能覆盖服务端写入。聊天改动、删除或改名发生冲突时，结果进入本账户的恢复副本，手动清除前可跨重启读取。
- 在同一合成聊天、同一原模型回复和同一后台 HTTP 请求下对比两个版本，结果下载和领取均为 0 次，生成均为 1 次。0.3.0 写入 0 条回复，0.4.0 写入 1 条。独立存储测试验证角色和群组的追加与重新生成、旧页保存冲突、进程内任务表重建、恢复副本及取消。响应转换有 28 项协议用例。

## 025B · 2026-11-25（Asia/Shanghai）· Linpeak 0.4.0 隔夜打开与部署

- 原聊天文件是隔夜恢复的依据。在缓存仍可用时，前台可以继续执行已有的消息处理和工具流程；在缓存清除后，浏览器直接显示磁盘中的同一条消息。网页恢复时核对原聊天、任务 ID 与保存版本，避免重复插入或再次请求模型。简繁中文面板、项目首页和 Termux 说明已同步。
- 隔离 Chrome 配合实际酒馆服务及本机模拟模型测试关闭标签页、冻结页面、清除内存任务后重新打开或唤醒。清除内存前已从聊天接口读到结果。纯文本和工具参数正文均能正常显示，一次模型提交对应一条聊天回复。另验证保留缓存时的正常领取及真实 API 下拉框切换；打开聊天时原样保存不会消耗后台写入的版本标识，用户编辑后仍会阻止旧页面覆盖。
- 全量 Jest 35 套件、781 项通过，包括 65 秒 HTTP/2 空闲回归。相关浏览器回归共 35 项，Termux 管理脚本 14 项隔离检查通过，ESLint 与简繁中文文案核对通过。测试使用合成数据及独立实例；未调用商业模型，未测试 Android 实机锁屏或系统回收。发布范围为个人 `main` 与其 Termux 更新源。

## 029 · 2026-11-28（Asia/Shanghai）· Linpeak 0.4.1 后台预设与前台一致

- 用户要求修复手机后台接收，保留锁屏生成，使用同一段合成对话对照电脑与手机发往 Vertex 的实际请求。
- 聊天补全的后台预约声明新入口能力，支持时通过普通生成路径提交最终请求。服务端按账号查找预约并原子地启动已有任务。旧客户端沿用原入口。任务状态携带真实提交后的模型、来源和流式选项，便于恢复时正确解码。
- 保留服务端锁屏接收、聊天写入、断线查询、取消和一次性领取。安装并启用 SPreset 时，浏览器在原连接和相同输出配置下用预设自身的处理函数处理完整结果，流式重放复用前台数据包解析器。任务详情中的原始结果保持可查。
- 增加同路径预设改写、跨账号与重复提交拒绝、以及流式工具正文格式化的回归覆盖。版本更新为 0.4.1。仅提交本次涉及的代码、部署说明、测试及本节；保留之前未提交的本地记录。

## 030 · 2026-11-28（Asia/Shanghai）· Termux 熄屏长连接

- 0.4.1 实机对照两端各向 Vertex 发送一次。同路径、同一 15,757 字节请求体，两端 SHA-256 一致，均为五条内容、一段系统指令、两个函数声明和 ANY。电脑返回 HTTP 200、STOP，预设整理出的正文包含天气测试的三个校验项。手机熄屏后等待响应头 161.5 秒，终端记录 ECONNABORTED，未收到响应头。保留原任务获取证据，未自动重试。35 套单元测试通过（780 项通过，1 项跳过），17 项后台浏览器测试通过。
- 红米原先对 Termux 启用智能后台限制。经用户同意，仅将 Termux 改为“无限制”。Termux 自带工具可获取经系统确认的局部唤醒锁。0.4.2 管理器增加每份安装独立保存的保活偏好，仅在选择代管时随酒馆启动申请锁，正常退出和启动失败时释放；默认保留用户手动管理方式。
- 用户另行授权在免计费锁屏探测通过后，仅在手机上对同段输入再生成一次，复用电脑已成功的对照。

## 032A · 2026-12-02（Asia/Shanghai）· 流式回复和后台任务衔接

- 用户要求结合近期修改检查项目、修复衔接问题，并清理失去用途的代码和测试。起点为个人 main 的 2f9e4fa72，已有三份文档含本地修改。
- 浏览器读取模型事件和服务端 Vertex 进度统计现在共用增量分行。支持 LF、CR、CRLF 以及跨块的 CRLF；浏览器忽略冒号开头的保活注释。超限事件继续只跳过诊断，原始响应照常转发。
- Ollama 连接在最终 done 记录前结束会标记任务失败，禁止领取残缺正文。服务端拒绝预留任务时，浏览器不再存入没有编号的任务，旧版留下的这类记录也会忽略。移除了未被读取的预留任务字节字段。
- 本机 Node 26.1.0 对相同 UTF-8 字节按 4096 字节分块，两个版本先预热、交替运行 15 次并核对统计结果。8192 个短事件的中位耗时由 27.66 ms 降至 9.52 ms，减少 65.6%。96 个长事件由 67.77 ms 降至 17.63 ms，减少 74.0%。这是服务端进度统计耗时。
- 35 个 Jest 套件共 782 项通过，含 65 秒空闲 HTTP/2 用例。33 项相关 Chromium 回归通过，覆盖跨模型恢复、工具正文、原聊天落盘、混合换行、保活注释与预留失败。项目运行代码和所改测试通过 ESLint。测试使用隔离数据和模拟上游，没有请求商业模型或操作实体手机。

## 032B · 2026-12-02（Asia/Shanghai）· 清理项目、测试与发行包

- 根据最近的个人版提交、上游合并记录、依赖锁、启动入口和测试发现规则清查。旧标题样例仍断言 SillyTavern，移动附件浏览器测试已断言实际的 Linpeak 标题，故移除旧样例。保留宏兼容层及其测试、动态加载的扩展与提供商、分词器和可选部署入口。上游曾为扩展兼容专门恢复 f-localStorage.js。
- 删除调用方已移除的背景按钮图片，以及 20 份 WOFF、TTF 后备字体。逐一比对对应 WOFF2 的字体名称、字重、字符覆盖与 55,615 个字符映射的字宽，字体二进制减少 5,148,612 字节。ExtraBold 正体、斜体的 CSS 字重从 700 修正为字体内声明的 800。本地 Chromium 成功加载全部 20 个字体面。
- 清理 cookie-parser、ws、iconv-lite 的直接依赖声明和闲置的 cookie-parser 类型声明。依赖锁保留正文解码仍需要的嵌套 iconv-lite。本机先预演 npm prune，确认仅清理三个顶层包，再执行清理，共减少 515,449 字节。按新锁文件干净安装生产依赖、编译前端库并启动空数据实例成功。
- npm 发布包排除测试、开发调查记录和本地配置目录。Docker 构建上下文同步排除本机配置和助手目录。干净源码配合同一 npm 打包检查，压缩包约从 36.48 MiB 降至 31.73 MiB，测试条目从 71 个降至 0 个。模拟本地文件均未进入包，核心入口、默认配置、插件清单、字体和许可证均在包内。源码中的测试目录从 71 个文件降至 70 个；增加针对截断和任务失败的断言后，测试源码净增 1,279 字节。
- 个人版号更新为 0.4.3。全量浏览器检查共 574 项通过，宏词法器已有的 13 项输出修饰符测试保持跳过。35 个 Jest 套件共 782 项通过，15 项隔离 Termux 管理检查通过。另对 300 组合成流逐块比较新旧服务端观察器摘要，全部一致。没有测量实体手机帧率、真实模型延迟或构建 Docker 镜像。发布限个人 main 和其 Termux 更新源，原有三份本地文档修改单独保留。

## 034 · 2026-12-29 19:04（Asia/Shanghai）· Linpeak 0.4.4 Gemini Helium 与 Nano Banana 3

- 按用户要求同步 Windows 与 Termux 的 Gemini 模型支持。保留现有模型选择、预设、工具调用和传输方式。依据 [Helium 开发指南](https://docs.cloud.google.com/gemini/platform/models/guides/gemini-helium)、[AI Studio Flex](https://aistudio.google.com/docs/flex-inference?generate-content=true) 及 [Nano Banana 3 规格](https://docs.cloud.google.com/gemini/platform/models/gemini/nano-banana-3) 核对模型 ID 和参数。
- 聊天补全和图片描述增加 `gemini-helium`。原生 Vertex 区域为 global、us。适配五档思考、统一上下文、单次回复上限、签名、预填限制、多模态附件和原生 Vertex PDF。AI Studio 可选择 Flex。不自动续写或重发。
- 聊天内出图增加 `gemini-nano-banana-3`。保留显式请求图片选项，适配三档思考、图片和视频输入、分辨率、宽高比与图片单独返回。排除不支持的采样、种子、自定义工具和结构化输出参数。原生 Vertex 仅支持 global。
- 更新中英文界面、README 和回归用例。35 个 Jest 套件 846 项通过，含 65 秒空闲连接检查。浏览器全套 576 项通过，原有 13 项跳过。最后一次图片描述区域提示调整后，独立复测 23 项附件与后台任务用例通过。ESLint 和 15 项隔离 Termux 管理测试通过。模拟测试不代表真实模型准入或出图。

## 041A · 2026-12-31 16:00（Asia/Shanghai）· 手机草稿与手动迁移

- 按用户要求实施手机端优化，保留原预设、扩展、聊天及工具调用流程。基于个人 main 的 `45fe5b188`，本节只记录网页端草稿和迁移。
- `composer-drafts.js` 取代账号共用的输入缓存，按用户、角色或群组、聊天与版本隔离。关闭恢复后不写新内容，退出或切换时保存所属草稿。旧版草稿由用户点选后导入空白框，移除原有输入内容调试输出。
- `chat-transfer.js` 和“附件与后台生成”入口支持整份或最近若干条 JSONL、单独的 TXT 草稿。导出不带旧的领取标记，导入创建新聊天。文件为明文，不含附件原件和连接配置。
- 在独立回环服务、空白浏览器和合成角色上实测 TXT 与 JSONL 导入。新聊天和版本标识独立，工具记录保留，新聊天输入框为空，切回后原草稿恢复。没有读取或迁移真实对话。下一步核对后台领取、断线副本和部署流程。

## 041B · 2026-12-31 16:08（Asia/Shanghai）· 防止欢迎页覆盖临时聊天

- 后台回复并发测试遇到原聊天校验失败。复现时阻塞最近聊天请求，期间打开临时聊天，再释放旧请求。原代码在文件名同为空的情况下写回了欢迎页，最后一条消息和领取依据随之改变。
- 在 `public/scripts/welcome-screen.js` 中先准备好欢迎面板，再核对聊天标识、消息数及末条对象，确认仍属于原聊天才更新界面。保留后台领取的原有校验。
- `tests/frontend/VertexBackground.e2e.js` 增加确定性回归。修复前临时聊天变为两条欢迎消息，修复后只保留一条临时聊天说明，领取依据不变。和三组输出预设用例一起通过。

## 041C · 2026-12-31 16:41（Asia/Shanghai）· Linpeak 0.5.0 手机后台任务与恢复

- 按用户要求保留现有预设、扩展、完整工具参数和原有后续轮次。个人 main 在 041A、041B 后继续合入后台任务改动。不迁移用户配置，不自动重发生成。
- 后台任务只对当前账号列出摘要。已绑定聊天的响应中断时保留收到的非空片段，只允许查看和复制。发生聊天冲突时继续保留恢复副本。SPreset 输出处理失败或需消费工具参数却不可用时，暂停领取和工具执行。用户主动再次领取之前核对原聊天、连接和输出预设。任务面板可以查看耗时、复制内容及移除指定副本。
- `termux.sh` 增加 `st keep-awake auto`，由服务在后台接收与保存时共享唤醒锁。保留已有 on、off 和默认行为。同步更新部署文档和个人版号。
- 隔离环境验证通过。35 个 Jest 套件共 849 项，含 65 秒本地 HTTP/2 空闲检查。管理脚本 16 项通过。Playwright 冷启动回归 579 项通过，13 项按既有条件跳过，结束时没有残留任务。并发测试复用了同一永久助手聊天，单独处理这些用例的顺序并在关页后清理它们各自的结果，保留产品的完整性和容量保护。另验 11 项后台来源及恢复测试结束后任务数为零。
- 合成预设顺利消费时一次提交、一次领取。缺少处理器及处理器报错时各一次提交、零次领取。测试没有调用真实模型。后续按个人 main 正常快进发布并核验部署，不推送私人资料。

## 附录：初始调查可复现诊断

在工作区根目录，将对应 JavaScript 块通过 PowerShell 单引号 here-string 管道交给 node --input-type=module。所有凭据、项目 ID 和正文均为合成占位符。基线脚本会开启一次短暂 localhost 服务，其余模拟请求不会联网。

### 基线请求、转换、工具非流式与转发生命周期

```javascript
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough, Readable } from 'node:stream';
import http from 'node:http';
import fetch from 'node-fetch';
import * as constants from './src/constants.js';

const backend = fs.readFileSync('src/endpoints/backends/chat-completions.js','utf8');
const converter = fs.readFileSync('src/prompt-converters.js','utf8');
const frontend = fs.readFileSync('public/scripts/openai.js','utf8');
const utilSource = fs.readFileSync('src/util.js','utf8');
function extract(source, name) {
  const match = new RegExp('^(?:export )?(?:async )?function '+name+'\\([^]*?^}', 'm').exec(source);
  assert.ok(match, name);
  return match[0].replace(/^export /,'');
}
const sources = Object.fromEntries(Object.entries(constants.CHAT_COMPLETION_SOURCES));
const efforts = Object.fromEntries(['auto','min','low','medium','high','max'].map(x=>[x,x]));
const context = vm.createContext({
  URL, AbortController, Readable,
  CHAT_COMPLETION_SOURCES:sources, chat_completion_sources:sources, REASONING_EFFORT:efforts, reasoning_effort_types:efforts,
  API_VERTEX_AI:'https://aiplatform.googleapis.com', API_MAKERSUITE:'https://generativelanguage.googleapis.com',
  GEMINI_SAFETY:[],VERTEX_SAFETY:[], GEMINI_MEDIA_RESOLUTION:{}, enableThoughtSignatures:true,
  SECRET_KEYS:{VERTEXAI_SERVICE_ACCOUNT:'service'},
  getVertexAIAuth:async()=>({authType:'full',authHeader:'Bearer SYNTHETIC'}),
  readSecret:()=>JSON.stringify({project_id:'synthetic-project'}),
  getProjectIdFromServiceAccount:x=>x.project_id,
  getConfigValue:(_,fallback)=>fallback,
  getPromptNames:()=>({charName:'',userName:'',groupNames:[],startsWithGroupName:()=>false}),
  console:{debug(){},info(){},warn(){},error(...args){throw new Error('Unexpected diagnostic error: '+args.map(x=>String(x)).join(' '));}},
  tryParse:s=>{try{return JSON.parse(s);}catch{return undefined;}},
  util:{inspect:()=>'<synthetic>'},
  oai_settings:{show_thoughts:true,chat_completion_source:'vertexai'},
});
for (const [src,name] of [[converter,'calculateGoogleBudgetTokens'],[converter,'convertGooglePrompt'],[backend,'sendMakerSuiteRequest'],[frontend,'getReasoningEffort'],[frontend,'getStreamingReply'],[utilSource,'forwardFetchResponse']]) vm.runInContext(extract(src,name),context);

const captured=[];
let replyFixture={candidates:[{content:{parts:[{text:'synthetic answer'}]}}]};
context.fetch=async(url,opts)=>{captured.push({url,body:JSON.parse(opts.body)});return {ok:true,json:async()=>replyFixture};};
function response(){return {headersSent:false,statusCode:200,status(n){this.statusCode=n;return this;},send(value){this.value=value;return this;}};}
async function call(model,effort,thoughts=true,extra={}){
  const req={body:{chat_completion_source:'vertexai',model,stream:false,max_tokens:65535,reasoning_effort:effort,include_reasoning:thoughts,vertexai_region:'global',messages:[{role:'user',content:'synthetic prompt'}],temperature:1,top_p:.9,top_k:40,...extra},socket:new EventEmitter(),user:{directories:{}}};
  const res=response();await context.sendMakerSuiteRequest(req,res);assert.equal(res.statusCode,200);assert.ok(!res.value?.error);return captured.at(-1).body;
}
const matrix=[];
for (const model of ['gemini-4-argon','gemini-3.7-flash','gemini-3.0-pro','gemini-2.5-pro']) {
  for(const effort of Object.keys(efforts)){
    assert.equal(context.getReasoningEffort({chat_completion_source:'vertexai',reasoning_effort:effort},model),effort);
    for(const thoughts of [false,true]){
      const count=captured.length;
      const body=await call(model,effort,thoughts);
      assert.equal(captured.length,count+1);
      if(model==='gemini-4-argon')assert.equal(body.generationConfig.thinkingConfig,undefined);
      else assert.equal(body.generationConfig.thinkingConfig.includeThoughts,thoughts);
      if(thoughts)matrix.push({model,effort,converter:context.calculateGoogleBudgetTokens(65535,effort,model),config:body.generationConfig.thinkingConfig??null});
    }
  }
}
console.log('PAYLOAD_CASES',captured.length,'FRONTEND_EFFORT_CASES',24);
console.log(JSON.stringify(matrix));

replyFixture={candidates:[{content:{parts:[{functionCall:{name:'emit_story',args:{body:'synthetic tool body'}},thoughtSignature:'synthetic-signature'}]},finishReason:'STOP'}]};
const toolBody=await call('gemini-4-argon','high',true,{tools:[{type:'function',function:{name:'emit_story',parameters:{type:'object',properties:{body:{type:'string'}}}}}],tool_choice:'required'});
assert.equal(toolBody.toolConfig.functionCallingConfig.mode,'ANY');
assert.equal(toolBody.toolConfig.functionCallingConfig.streamFunctionCallArguments,undefined);
console.log('TOOL_ONLY_NONSTREAM_ACCEPTED',true,'ARGUMENT_STREAMING_ENABLED',false);
const state={reasoning:'',images:[],signature:''};
assert.equal(context.getStreamingReply(replyFixture,state,{}),'');
console.log('TOOL_ONLY_VISIBLE_TEXT','empty as expected; ToolManager processing is separate');

const incoming=new PassThrough(),outgoing=new PassThrough();outgoing.socket=new EventEmitter();
const chunks=[];outgoing.on('data',chunk=>chunks.push(chunk.toString()));
await context.forwardFetchResponse({ok:true,status:200,statusText:'OK',body:incoming},outgoing);
assert.equal(incoming.readableEnded,false);assert.equal(outgoing.writableEnded,false);
console.log('FORWARD_PROMISE_RETURNED_BEFORE_STREAM_END',true);
incoming.end('data: synthetic\n\n');
await new Promise(resolve=>outgoing.once('finish',resolve));
assert.equal(chunks.join(''),'data: synthetic\n\n');

const names={charName:'',userName:'',startsWithGroupName:()=>false};
const signedMessages=[{role:'assistant',content:'synthetic history',signature:'synthetic-signature'},{role:'user',content:'continue'}];
for(const model of ['gemini-4-argon','gemini-3.7-flash']){
  const signed=context.convertGooglePrompt(structuredClone(signedMessages),model,false,names);
  const trailing=context.convertGooglePrompt([{role:'user',content:'hello'},{role:'assistant',content:'prefill'}],model,false,names);
  console.log('PROMPT_EDGE',model,JSON.stringify({textSignature:signed.contents[0].parts[0].thoughtSignature??null,trailingRole:trailing.contents.at(-1).role}));
}
const signedTool=context.convertGooglePrompt([{role:'assistant',content:'',tool_calls:[{id:'synthetic',signature:'synthetic-signature',function:{name:'emit_story',arguments:'{"body":"synthetic"}'}}]}],'gemini-4-argon',false,names);
assert.equal(signedTool.contents[0].parts[0].thoughtSignature,'synthetic-signature');
console.log('EXISTING_TOOL_SIGNATURE_PRESERVED',true);

let resetRequests=0;
const server=http.createServer(req=>{resetRequests++;req.socket.destroy();});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
try{await fetch('http://127.0.0.1:'+server.address().port+'/',{method:'POST',body:'synthetic',agent:new http.Agent({keepAlive:false})});assert.fail('expected reset');}
catch(e){assert.equal(e.code,'ECONNRESET');assert.match(e.message,/socket hang up/);console.log('LOCAL_RESET',JSON.stringify({type:e.type,code:e.code,message:e.message,requests:resetRequests}));}
finally{await new Promise(resolve=>server.close(resolve));}
console.log('BASELINE_DIAGNOSTICS_COMPLETE; no Google generation or production modifications');
```

本轮执行退出码 0，原始摘要：

```text
PAYLOAD_CASES 48 FRONTEND_EFFORT_CASES 24
[{"model":"gemini-4-argon","effort":"auto","converter":null,"config":null},{"model":"gemini-4-argon","effort":"min","converter":null,"config":null},{"model":"gemini-4-argon","effort":"low","converter":null,"config":null},{"model":"gemini-4-argon","effort":"medium","converter":null,"config":null},{"model":"gemini-4-argon","effort":"high","converter":null,"config":null},{"model":"gemini-4-argon","effort":"max","converter":null,"config":null},{"model":"gemini-3.7-flash","effort":"auto","converter":null,"config":{"includeThoughts":true}},{"model":"gemini-3.7-flash","effort":"min","converter":"low","config":{"includeThoughts":true,"thinkingLevel":"low"}},{"model":"gemini-3.7-flash","effort":"low","converter":"low","config":{"includeThoughts":true,"thinkingLevel":"low"}},{"model":"gemini-3.7-flash","effort":"medium","converter":"medium","config":{"includeThoughts":true,"thinkingLevel":"medium"}},{"model":"gemini-3.7-flash","effort":"high","converter":"high","config":{"includeThoughts":true,"thinkingLevel":"high"}},{"model":"gemini-3.7-flash","effort":"max","converter":"high","config":{"includeThoughts":true,"thinkingLevel":"high"}},{"model":"gemini-3.0-pro","effort":"auto","converter":null,"config":{"includeThoughts":true}},{"model":"gemini-3.0-pro","effort":"min","converter":"low","config":{"includeThoughts":true,"thinkingLevel":"low"}},{"model":"gemini-3.0-pro","effort":"low","converter":"low","config":{"includeThoughts":true,"thinkingLevel":"low"}},{"model":"gemini-3.0-pro","effort":"medium","converter":"low","config":{"includeThoughts":true,"thinkingLevel":"low"}},{"model":"gemini-3.0-pro","effort":"high","converter":"high","config":{"includeThoughts":true,"thinkingLevel":"high"}},{"model":"gemini-3.0-pro","effort":"max","converter":"high","config":{"includeThoughts":true,"thinkingLevel":"high"}},{"model":"gemini-2.5-pro","effort":"auto","converter":-1,"config":{"includeThoughts":true,"thinkingBudget":-1}},{"model":"gemini-2.5-pro","effort":"min","converter":128,"config":{"includeThoughts":true,"thinkingBudget":128}},{"model":"gemini-2.5-pro","effort":"low","converter":6553,"config":{"includeThoughts":true,"thinkingBudget":6553}},{"model":"gemini-2.5-pro","effort":"medium","converter":16383,"config":{"includeThoughts":true,"thinkingBudget":16383}},{"model":"gemini-2.5-pro","effort":"high","converter":32767,"config":{"includeThoughts":true,"thinkingBudget":32767}},{"model":"gemini-2.5-pro","effort":"max","converter":32768,"config":{"includeThoughts":true,"thinkingBudget":32768}}]
TOOL_ONLY_NONSTREAM_ACCEPTED true ARGUMENT_STREAMING_ENABLED false
TOOL_ONLY_VISIBLE_TEXT empty as expected; ToolManager processing is separate
FORWARD_PROMISE_RETURNED_BEFORE_STREAM_END true
PROMPT_EDGE gemini-4-argon {"textSignature":null,"trailingRole":"model"}
PROMPT_EDGE gemini-3.7-flash {"textSignature":"synthetic-signature","trailingRole":"user"}
EXISTING_TOOL_SIGNATURE_PRESERVED true
LOCAL_RESET {"type":"system","code":"ECONNRESET","message":"request to http://127.0.0.1:1066/ failed, reason: socket hang up","requests":1}
BASELINE_DIAGNOSTICS_COMPLETE; no Google generation or production modifications
```

### 工具解析及参数分片负例

```javascript
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const source=fs.readFileSync('public/scripts/tool-calling.js','utf8');
function method(name){const m=new RegExp('^    static '+name.replace('#','\\#')+'\\([^]*?^    }','m').exec(source);assert.ok(m,name);return m[0];}
const code="class ToolManager { static #INPUT_DELTA_KEY = 'synthetic_delta'; static isToolCallingSupported(){ return true; }\n"+method('parseToolCalls')+'\n'+method('#applyToolCallDelta')+"\n};globalThis.toolManager=ToolManager;";
const context=vm.createContext({console});vm.runInContext(code,context);
const calls=[];
context.toolManager.parseToolCalls(calls,{candidates:[{content:{parts:[{functionCall:{name:'emit_story',args:{body:'synthetic story'}},thoughtSignature:'synthetic-signature'}]}}]});
assert.equal(calls[0].length,1);assert.equal(calls[0][0].args.body,'synthetic story');assert.equal(calls[0][0].thoughtSignature,'synthetic-signature');
console.log('NATIVE_GOOGLE_TOOL_PARSER_COMPLETE_CALL: body and signature preserved');
const partials=[];
for(const chunk of [{id:'same-call',name:'emit_story',partialArgs:[{jsonPath:'$.body',stringValue:'hello'}],willContinue:true},{id:'same-call',name:'emit_story',partialArgs:[{jsonPath:'$.body',stringValue:' world'}],willContinue:false}])context.toolManager.parseToolCalls(partials,{candidates:[{content:{parts:[{functionCall:chunk}]}}]});
assert.equal(partials[0].length,2);
assert.equal(partials[0][0].args,undefined);
console.log('SYNTHETIC_PARTIAL_ARGS: two chunks became '+partials[0].length+' separate calls; no reconstructed args. Do not enable argument streaming without separate parser work.');
```

本轮执行退出码 0：

```text
NATIVE_GOOGLE_TOOL_PARSER_COMPLETE_CALL: body and signature preserved
SYNTHETIC_PARTIAL_ARGS: two chunks became 2 separate calls; no reconstructed args. Do not enable argument streaming without separate parser work.
```

### 无生成的 Google HTTP/2 探测

此块会连接 Google 并发送一个协议 PING，不提交模型请求。不用于证明长期稳定性。

```javascript
import http2 from 'node:http2';
const started=Date.now();let finished=false;
const session=http2.connect('https://aiplatform.googleapis.com',{rejectUnauthorized:true,ALPNProtocols:['h2']});
const timer=setTimeout(()=>finish({result:'timeout'}),12000);
function finish(value){if(finished)return;finished=true;clearTimeout(timer);console.log(JSON.stringify({...value,elapsedMs:Date.now()-started,generationRequests:0}));session.destroy();}
session.on('error',e=>finish({result:'error',code:e.code,message:e.message}));
session.on('connect',()=>{console.log(JSON.stringify({stage:'tls_connected',alpn:session.alpnProtocol,authorized:session.socket.authorized}));session.ping((err,duration)=>finish(err?{result:'ping_error',code:err.code,message:err.message}:{result:'ping_ack',durationMs:duration}));});
session.on('goaway',(code)=>finish({result:'goaway',code}));
```

本轮结果：ALPN=h2，TLS authorized=true，PING ACK=175.2158ms，总耗时745ms，generationRequests=0。
