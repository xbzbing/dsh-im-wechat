# dsh-im-wechat

把微信（WeChat，腾讯 iLink 协议）接入 DeepSeek Harness 的插件。**两种用法：独立安装**（不装核心插件，微信直接驱动 DSH 会话）**或接入我的超级助理**（作为 `dsh-my-superagent` 的 IM 桥）。

> **状态：功能可用。** 协议客户端、独立模式直连会话、桥适配、图片入站与 Web 面板均已实现并通过单测；真机验收清单在本地 `docs/local/20261107-验收清单.md`（不入库，仅开发机可见）。设计决策见 [docs/adr/](docs/adr/README.md)。

## 说明

微信的 IM Bot 限制太多了，有 24 小时的活跃窗口、有 10 条的发送限制，作为通知器来说，非常不好用。

微信唯一的优势就是「正在输入」的状态，但其实也没什么用，因为飞书支持流式输出。

## 两种部署方式

装哪个都不影响扫码登录和面板；差别在「消息由谁处理、提醒由谁发」：

| 能力 | 独立安装（不装核心插件） | 接入我的超级助理 |
| --- | --- | --- |
| 扫码登录、设置面板 | 支持 | 支持 |
| 微信里发文字 → DSH 会话 | 支持（面板里选工作区，首次消息建会话并复用） | 支持（核心的前台会话） |
| 回合在跑时再发一条 | 支持，面板可选排队或插话 | 支持，核心的 `front.submitMode` 决定 |
| 回复下方显示模型与用量 | 面板开关（默认关）：模型、推理等级、本轮消耗的 token 与发送时间，只加在直连会话的回答上 | 核心在自己的交付里附状态行（模型、思考、上下文、用时），本插件不再加 |
| 微信会话用哪个模型与推理等级 | 面板里三级选（provider → model → effort），不选就跟随 DSH 默认（[ADR-0025](docs/adr/0025-独立模式会话的模型.md)、[ADR-0026](docs/adr/0026-独立模式会话的推理等级.md)） | 核心决定 |
| 问题提醒、长程任务提醒（含失败提醒） | 插件自己发 | 核心发 |
| 在微信里回复问题作答 | 支持 | 支持（经核心） |
| 微信文字命令（`/help` `/new` `/sessions` `/send` `/trace` `/stop` `/status`） | 支持（[ADR-0027](docs/adr/0027-独立模式的微信文字命令.md)） | 由核心解析 |
| 主人判定 | 扫码登录的登录态 | 由核心按配对绑定判断 |
| 图片作为附件入站 | 支持（只收主人发的图，[ADR-0017](docs/adr/0017-独立模式的图片入站.md)） | 核心声明 `owner-images` 且判明是主人才支持 |
| 文件（PDF、Office、压缩包）作为附件入站 | 支持（只收主人发的文件，单条 ≤ 32 MiB、最多 3 个，[ADR-0028](docs/adr/0028-独立模式的文件入站.md)） | 核心声明 `owner-files` 且判明是主人才上报（≤ 3 个、单个 ≤ 8 MiB、合计 ≤ 16 MiB，[ADR-0030](docs/adr/0030-核心模式的文件上报.md)） |
| 引用某条消息再提问 | 支持（标头点名被引用的文件/图片/文字，[ADR-0029](docs/adr/0029-独立模式的引用还原.md)） | 支持（核心按 `replyTo` 认回是哪次交付，[ADR-0022](docs/adr/0022-引用回复与回执-id-语义.md)） |

## 定位

- 微信侧走腾讯 iLink：扫码登录、长轮询收消息、主动发送；实现只参考腾讯官方 `openclaw-weixin` 的接口与协议定义，自写零运行时依赖客户端（[ADR-0001](docs/adr/0001-基于openclaw-weixin的零依赖微信桥.md)）。
- 两半式插件：host 半（Node，协议、会话直连与桥）+ client 半（Web 设置面板）。
- 接入核心时只做桥：不解析命令、不判断身份，消息与作答回交核心（[ADR-0003](docs/adr/0003-一期只做桥不做独立直聊.md)）。
- 不装核心时走独立模式：主人发的文字、图片与文件直接提交到绑定的 DSH 会话，回答发回微信，回合在跑时可选插话或排队；另有 `help/new/sessions/send/trace/stop/status` 几个文字命令（[ADR-0009](docs/adr/0009-独立模式的直连会话.md)、[ADR-0027](docs/adr/0027-独立模式的微信文字命令.md)）。两种模式互斥，接入核心后独立模式整段沉默。
- 图片只做入站：核心模式要核心声明 `owner-images`、并经 `owner-lookup` 判明发送者是主人才下载（声明缺席一律按纯文本，[ADR-0004](docs/adr/0004-图片入站与下载安全.md)）；独立模式由登录态判明主人后同样下载成附件（[ADR-0017](docs/adr/0017-独立模式的图片入站.md)）。
- 文件（PDF、Office、压缩包等）两种模式都入站：独立模式下下载解密后交给宿主的附件暂存，会话里拿到一个只读副本路径（[ADR-0028](docs/adr/0028-独立模式的文件入站.md)）；接入核心时在核心声明 `owner-files` 后按 base64 上报，超上限的文件在桥侧先剔掉，免得核心拒收把整条消息连文字一起丢掉（[ADR-0030](docs/adr/0030-核心模式的文件上报.md)）。

## 安装

```bash
# 1) 从 npm 装正式版（推荐）
dsh plugin --profile web add dsh-im-wechat@0.2.0

# 2) 或装 GitHub Release 上的 tgz：不用构建，产物由 CI 打好
dsh plugin --profile web add https://github.com/xbzbing/dsh-im-wechat/releases/download/v0.2.0/dsh-im-wechat-0.2.0.tgz

# 3) 或装本地仓库的当前源码：先构建，再装
cd /Users/ankh/workspace/private/dsh-plugins/dsh-im-wechat
npm install && npm run build          # lib/ 不入库，必须先构建
dsh plugin --profile web add file:/Users/ankh/workspace/private/dsh-plugins/dsh-im-wechat

# host 半改动后重装生效：先 remove，等十几秒再 add
dsh plugin --profile web remove dsh-im-wechat
```

- **版本要求**：Node `^24.22.3 || >=26.13.1`，DSH `>=0.2.2-rc.1`（`engines.node` / `engines.dsh`；DSH 只设下界、不设上限，兼容差异由运行期回退分支承担）。低于下界的版本装不上也激活不了；确实要试时用 `dsh plugin allow-version` 精确豁免（[ADR-0024](docs/adr/0024-装机声明与版本基线.md)）。
- **官方产物有两条，都带 `lib/`**：npm 上的版本，和 GitHub Release 上同名同版本的 `<包名>-<版本>.tgz` 附件。两者都由 CI 在门禁之后打包（[ADR-0020](docs/adr/0020-发布走CI与npm可信发布.md)），装哪一种都不需要本地构建。
- **本地源码安装要先构建**：`lib/` 是构建产物、不入库，`prepack` 只在 `npm pack` / `npm publish` 时跑。`file:` 安装是把目录按 `files` 清单复制进 profile，**不会**帮你构建，也不读软链接——没有 `lib/` 时装出来的包没有入口，插件加载报 `Cannot find module .../lib/index.js`。
- `file:` 复制的是安装那一刻的产物：改完源码要 `npm run build` 再卸载重装，仓库里的 `lib/` 变了不会自动同步到已装的 profile。
- **独立安装**：只装本插件即可，不需要 `dsh-my-superagent`。面板不把「未接入」当成一行状态（只在接入后才显示「已接入超级助理」），插件按独立模式工作。没装（或没启用）核心时面板上的 **接入我的超级助理** 是灰的，只能走独立模式。
- **接入我的超级助理**：先装好 `dsh-my-superagent`，再装本插件，然后在「微信机器人」面板打开 **接入我的超级助理**。核心接管消息、命令、会话与提醒，独立模式那一组设置自动折叠、不生效。

新装即生效：loader 直接载入，不用重启 `dsh web`，刷新设置页就能看到「微信机器人」。

装好后在设置页找到「微信机器人」：点「扫码登录」，用手机微信扫面板上的二维码（扫不了就复制链接在手机微信里打开），确认后状态变成「已登录」。如果微信要求绑定 PIN，面板会提示输入手机微信显示的数字，提交后继续完成登录。登录态落在 `$DSH_HOME/.dsh-im-wechat/login.json`（`0600`），重启或重装后沿用，不随包发布。

## 插件特性

- **登录与收发**：手机微信扫码确认即可登录；长轮询收消息（文字、图片与文件）、主动接口发消息（文字与图片），不需要公网地址和回调域名。
- **绑定 PIN**：微信要求绑定 PIN 时，面板提示输入手机显示的数字；`verifyPin: true` 可在服务端强制之前提前验证这条链路（[ADR-0014](docs/adr/0014-跟随openclaw-weixin-3.0.0-beta的绑定兼容.md)）。
- **Markdown 原样透传**：微信客户端原生渲染 Markdown，表格、代码块、标题、列表、链接都按原样显示；图片、`#####`/`######`、中文斜体与删除线的标记会被剔除（[ADR-0008](docs/adr/0008-微信原生Markdown与出站文本过滤.md)）。单条超过 1500 字节按段分条（约 500 个中文字；`maxText` 可配，按 UTF-8 字节计）。
- **独立模式直连会话**：面板里从宿主的工作区列表选一个工作区；首条消息在那里建会话并复用，回答发回微信；回合正在跑时默认插话，可在面板改回排队；可随时「重置绑定」换会话（[ADR-0009](docs/adr/0009-独立模式的直连会话.md)）。
- **独立模式的模型与推理等级可选**：面板里按 provider → model → 推理等级三级从宿主的模型目录选，不选就跟随 DSH 的默认模型、推理等级留空就用模型默认；改了立刻换到已绑定的会话，清空整条选择后新建的会话回到跟随默认（[ADR-0025](docs/adr/0025-独立模式会话的模型.md)、[ADR-0026](docs/adr/0026-独立模式会话的推理等级.md)）。
- **独立模式的微信文字命令**：`/help` 看说明，`/new` 开新会话，`/sessions` 列最近会话（序号在下次重新列出前不变），`/send` 往指定会话发消息并回推回答，`/trace` 跟踪一个会话每轮的提问与回答，`/stop` 停当前回合，`/status` 看连接、会话、模型与跟踪（[ADR-0027](docs/adr/0027-独立模式的微信文字命令.md)）。只在未接入核心时生效，接入后命令由核心处理。
- **回复附加状态信息**：面板开关（默认关）。打开后独立模式的每条回答下方多一行 `模型 … · 推理 … · 消耗 … tokens · 时间 MM-DD HH:mm`：模型取这一轮助手消息自己记录的来源，推理等级取当前选择（选择记的模型与本轮不一致时不显示），token 按回合累加（多次工具调用算同一轮，失败重试的尝试也算；压缩与子代理不计），时间取发送时刻。分条时只跟在最后一条，且把状态行的字节算进单条上限。接入核心时不加——核心的交付本来就带自己的状态行。
- **问题提醒**：题目与选项写成文字发到微信，回复序号或文字就能作答；微信与 Web 竞答，谁先答用谁，另一边自动收起；30 分钟没人答自动交回 Web 端。默认**先等 5 分钟**——这期间在 Web 端答完就不打扰，面板可关掉提醒或改等待时间。
- **审批提醒**：工具要授权时把工具名与原因发到微信，回复「批准」或「拒绝」即可处理；只认明确的关键词，模糊的话不会替你决定，到点没处理就交回 Web 端（[ADR-0023](docs/adr/0023-独立模式的审批提醒与微信作答.md)）。
- **长程任务提醒**：超过阈值（默认 30 分钟，面板可改）的回合结束时，推送标题、耗时与最后结论。**失败任务提醒**（面板可关，默认开）：报错、被拦、非主人中止的回合不看阈值、立刻推送；关掉后失败也保持安静，完成提醒仍按阈值走（主人自己停的始终不发）（[ADR-0011](docs/adr/0011-失败立刻提醒.md)、[ADR-0031](docs/adr/0031-失败提醒独立开关.md)）。
- **只打扰该打扰的人**：只提醒主人和根会话，子代理的提问与回合不打扰。
- **不重复提醒**：接入我的超级助理后插件自动让位，问题与长程任务提醒交给核心（[ADR-0006](docs/adr/0006-问题提醒与长任务提醒归谁发.md)）。
- **正在输入**：消息交给会话后、首段回答送达前，微信那头显示「正在输入」；真机行为不符预期时可用 `typingIndicator: false` 关掉（[ADR-0007](docs/adr/0007-输入状态.md)）。
- **出站快捷命令**：`dsh-wechat-send` 把文本或图片直接发到主人微信，模型在任意会话里一条命令即可，不用读插件源码（[ADR-0012](docs/adr/0012-出站快捷命令.md)）。
- **present 的图片自动发到微信**：独立模式下，模型在会话里 `present` 的本地图片会直接发到主人的微信（只发图片，单张 ≤ 10 MiB、一次 ≤ 10 张）（[ADR-0019](docs/adr/0019-present的图片自动发到微信.md)）。
- **设置面板**：扫码登录、开关渠道、选工作区、模型与推理等级、改长程任务阈值与失败提醒开关，并查看完整账号、绑定会话、提醒来源与最近错误；中文默认，跟随宿主浅色/深色主题。

## 使用

### 接入我的超级助理

- 主人在微信里发消息 → 插件交给核心，命令解析、主人判定都由核心做；核心受理后到首段交付送达前显示「正在输入」。
- 核心的交付 → 插件按 Markdown 透传发到微信，超过 1500 字节分条。
- 主人太久没开口时 `context_token` 会过期（窗口声明为 24 小时，实测 18 小时龄仍可发送），交付先挂起、等主人下次发消息再送达；桥已向核心声明这个窗口，核心会跳过硬发（[ADR-0013](docs/adr/0013-声明推送窗口.md)，数值由 [ADR-0015](docs/adr/0015-推送窗口改为24小时.md) 修订为 24 小时）。
- 没有交互卡：核心的问题与选项由插件写成文字，主人回复序号或文字即可作答。
- 主人在微信里发的图片会作为附件交给核心（需要核心声明 `owner-images` 且判明是主人，否则按纯文本）。
- 面板上的两个开关：**接入微信（收消息）** 控制插件是否工作；**接入我的超级助理** 决定消息与提醒归谁——打开时由核心处理，关闭后插件自己发问题提醒（与 Web 竞答）和长程任务提醒。**没装或没启用核心时这个开关不可打开**：打开也只会把入站交给一个不存在的消费方，微信那头就没人回；这时插件只按独立模式工作。**打开后，只属于独立模式的设置（问题与审批提醒开关、提醒前等待、长程任务提醒阈值、失败任务提醒开关、回复附加状态信息）在面板上锁住并标出原因**：这些值只在没接核心时生效，改它们不会影响核心发不发提醒、核心的交付也照样带自己的状态行。

### 独立模式

- 面板「独立模式」里选工作区：默认是 `$DSH_HOME/dsh-im-wechat` 下自动创建的「微信会话」，也可以换成宿主里已有的工作区。首条微信消息在所选工作区的目录里新建一个会话，之后一直用它。
- 这个工作区目录与会话的 cwd 是同一个位置，里面**没有**任何凭据：登录态与面板设置放在另一个目录 `$DSH_HOME/.dsh-im-wechat`（[ADR-0021](docs/adr/0021-状态目录与默认工作区分离.md)）。
- 之后主人发的文字、图片与文件直接提交给该会话，回答发回微信；「当前会话」里能看到绑定的会话与运行状态。模型 `present` 的本地图片会自动发到微信，不用它知道 CLI。
- 会话用哪个模型与推理等级在「默认模型」里选：先选来源（provider），再选模型，最后选推理等级；候选来自宿主的模型目录，provider 的第一项是「跟随 DSH 默认」，推理等级留空就用模型自己的默认。改完立刻换到已绑定的会话；清空整条选择只影响以后新建的会话——已绑定的会话仍用它记下的模型，要回到默认请先「重置绑定」；只清空推理等级会把已绑定会话切回模型默认（[ADR-0025](docs/adr/0025-独立模式会话的模型.md)、[ADR-0026](docs/adr/0026-独立模式会话的推理等级.md)）。
- 图片（png / jpeg / webp / gif，单张 ≤ 10 MiB，一次最多 9 张）作为附件交给会话；只有图没有字时补一句「请看这张图」，下载失败的图当这条没有图（[ADR-0017](docs/adr/0017-独立模式的图片入站.md)）。
- 文件（PDF、Office、压缩包等不限类型，单条 ≤ 32 MiB、最多 3 个）下载解密后交给宿主的附件暂存，模型拿到只读副本路径自己打开；只有文件没有字时补一句「请看这个文件」，没接上的文件会回一句原因（[ADR-0028](docs/adr/0028-独立模式的文件入站.md)）。
- 绑定会话的模型需要支持图片输入；不支持时图片会被拒收、文字照常送达，并回一句「图片没有发出去」。
- 「回合内插话」默认打开：回合正在跑也会把新消息插进去（尽力而为，宿主窗口已关时退化成排队）；关掉才排队等这一轮结束。
- 「回复附加状态信息」默认关。打开后每条回答下方多一行状态：`模型 deepseek-reasoner · 推理 high · 消耗 12K tokens · 时间 11-05 09:07`。模型取这一轮助手消息自己记录的来源，推理等级取当前选择（没选、或选择的模型与本轮不一致时不显示），token 按回合累加、按 K/M 收窄，时间是发送时刻；分条时只跟在最后一条，一项都拿不到时整行不出现。**只覆盖直连会话的回答**：`/send` 回推的回答与命令回执不带（那几条不经过这一轮的统计）。
- 换工作区或想开新会话：点「重置绑定」，或在微信里发 `/new`。
- 微信里可以发这几条命令（只认扫码登录的主人）：`/help` 看命令说明；`/new`（或 `/reset`）开新会话；`/sessions [页码]`（或 `/list`）列最近会话；`/send <序号或会话 id> <内容>` 往指定会话发消息，回答回推给你；`/trace <序号或会话 id> [分钟]` 跟踪一个会话，`/trace` 看列表、`/trace stop [序号或会话 id]` 停止（序号按 `/sessions` 快照）；`/stop` 停当前回合；`/status` 看连接、当前会话、模型、待答与跟踪。命令不进模型、不建会话，接入核心后整段交给核心（[ADR-0027](docs/adr/0027-独立模式的微信文字命令.md)）。

## 出站入口（命令 / 命令行）

同一套发送实现有两个入口，按「谁发起」选（[ADR-0012](docs/adr/0012-出站快捷命令.md)）：

| 入口 | 谁用 | 说明 |
| --- | --- | --- |
| 斜杠命令 `/wechat` | 主人 | 在输入框自己发，可直接拖图片；**模型调不到**（命令不经过模型） |
| `dsh-wechat-send` | 模型 / 脚本 | 模型用 bash 调用；普通会话里发图就走这条 |

命令用法：

```text
/wechat status                     查看登录态与能不能发
/wechat 构建已完成                  发一条文本
/wechat image ./a.png ./b.png       发本地图片
/wechat 四张头像 + 拖入图片          发输入框里的图片，附一句说明
```

命令行用法：

```bash
dsh-wechat-send status                       # 登录态、收件人与 context_token 是否可用
dsh-wechat-send text '构建已完成'
dsh-wechat-send image ./a.png ./b.png --text '四张头像'
```

- 收件人固定是扫码登录的主人，**没有** `--to`。
- 图片先发、正文后发；支持 png / jpeg / webp / gif，单张 ≤ 10 MiB，一次 ≤ 10 张。
- 退出码：`0` 成功、`1` 发送或前置条件失败、`2` 参数写错。
- profile 的 `node_modules/.bin` 不在 `PATH` 上，接一下就能直接敲：

```bash
ln -sf ~/.dsh/profiles/web/node_modules/dsh-im-wechat/bin/dsh-wechat-send.mjs ~/.local/bin/dsh-wechat-send
```


唯一会卡住的情况：`status` 报缺少 `context_token`——iLink 协议要求主人最近给机器人发过消息。此时不要重试，先在微信里发一条，再执行。

## 配置

profile 的 `cordis.patch.yml` 里按 loader id 叠加配置：

```yaml
- id: dsh-im-wechat
  config:
    enabled: true                     # 静态默认「接入微信（收消息）」，面板值优先
    superagent: true                  # 静态默认「接入我的超级助理」，面板值优先
    longTaskThresholdMinutes: 45      # 长程任务提醒阈值（分钟），默认 30，范围 1–1440
    failureReminders: true            # 失败任务提醒，默认开；关掉后失败也静默
    questionReminders: true           # 问题与审批提醒，默认开
    questionDelayMinutes: 5           # 提醒前等待（分钟），默认 5，范围 0–120（0 = 立即）
    maxText: 1500                     # 单条消息上限，按 UTF-8 字节计，默认 1500
    typingIndicator: true             # 「正在输入」状态，默认开（ADR-0007）
    verifyPin: false                  # 取码时强制服务端出 PIN，仅用于提前验证（ADR-0014）
    directModel:                      # 独立模式微信会话的模型与推理等级；整段省略 / 留空 = 跟随 DSH 默认（ADR-0025、ADR-0026）
      provider: deepseek-account
      model: deepseek-reasoner
      reasoningEffort: high           # 可选：适配器声明的推理等级 id；省略 = 模型默认
    replyStatus: false                # 独立模式回复下方附加模型、推理、消耗与时间，默认关；面板值优先
```

其余键（`dataDir`、`baseUrl`、`cdnBaseUrl`、`botAgent`、`directWorkspaceId`、`directBusyMode`）见 `src/host/config.ts`。

面板上改的设置（接入微信、接入我的超级助理、长程任务阈值、失败提醒开关、提醒开关与等待时间、独立模式的工作区、提交方式、模型与推理等级、回复附加状态信息）落在
`$DSH_HOME/.dsh-im-wechat/config.json`（`0600`）；独立模式的会话绑定在 `direct.json`（同目录）。两者都**优先于** profile 配置，卸载重装后沿用。

## 构建与验证

```bash
npm install
npm run check   # typecheck + test + verify

# 不开面板的真机自测（终端里画二维码、打印入站消息、对 ping 回 pong）
node scripts/dev-bridge.mjs login
node scripts/dev-bridge.mjs run

# 提前验证绑定 PIN：先 export DSH_WECHAT_VERIFY_PIN（值为 1），再执行上面的 login
```

## 发布

发布由 [`.github/workflows/release.yml`](.github/workflows/release.yml) 在 master 上执行（[ADR-0020](docs/adr/0020-发布走CI与npm可信发布.md)）：门禁 → 打 tag → `npm publish`（可信发布，OIDC，不存 `NPM_TOKEN`）→ GitHub Release（附同一个 tgz）。**不要手工打 tag，也不要在本地 `npm publish`**。

```bash
# 1. 版本号：package.json 与 package-lock.json 由这条命令一起改
#    带 - 的是预发布（0.2.0-rc.1）：只打 tag + 建 GitHub 预发布，不发 npm
npm version <v> --no-git-tag-version

# 2. 版本号还有第三处：src/shared/version.ts 的 PLUGIN_VERSION
#    它是刻意留的权威副本，单测会校验，漏改门禁直接红
$EDITOR src/shared/version.ts

# 3. 正文：稳定版与预发布都要写，和版本号一起提交
$EDITOR docs/releases/v<v>.md
git add package.json package-lock.json src/shared/version.ts docs/releases/v<v>.md
git commit -m "chore: release v<v>"
```

正文骨架见 [`.github/RELEASE_TEMPLATE.md`](.github/RELEASE_TEMPLATE.md)。中途失败直接重跑 `gh workflow run release.yml`，已完成的步骤会跳过。

## 目录

- `src/host/ilink/` — iLink 协议客户端（类型、HTTP、登录、长轮询、发送、媒体）
- `src/host/direct.ts`、`src/host/direct-model.ts`、`src/host/state/direct-binding.ts` — 独立模式的直连会话、模型与推理等级的选择、绑定
- `src/host/reply-status.ts` — 独立模式回复末尾的状态信息（模型、推理等级、本轮 token 与时间）
- `src/host/state/` — 登录态、长轮询游标、`context_token`、会话绑定与已消费提醒回复的本机持久化
- `src/host/superagent/` — `my-superagent/v1` 桥适配与 Markdown 呈现
- `src/host/runtime.ts`、`src/host/runtime-status.ts`、`src/host/inbound-pipeline.ts`、`src/host/panel-rpc.ts`、`src/host/panel-actions.ts`、`src/host/send-gate.ts` — 运行期装配、状态视图、入站流水线、面板 RPC 与设置动作、提醒节流
- `src/host/questions.ts`、`approvals.ts`、`reminder-center.ts`、`reply-pending.ts`、`long-tasks.ts`、`typing.ts`、`answer-text.ts`、`host-agents.ts` — 自有问题与审批提醒、两者共用的待答机械件、长程任务提醒（含失败开关）、输入状态与根会话识别
- `src/host/cli.ts`、`bin/dsh-wechat-send.mjs` — 出站快捷命令（ADR-0012）
- `src/client/` — Web 设置面板（模型三级下拉的纯逻辑在 `model-route.ts`）
- `src/shared/` — 跨上下文的纯函数与纯类型（版本、二维码编码器、提问提示语、模型契约、文件行数上限）
- `src/host/command.ts` — 斜杠命令 `/wechat`（人用；与 CLI 共用发送实现）
- `docs/adr/` — 架构决策记录

## 已知限制

- **`supersedes` 不会撤回或改写已发出的微信消息**：微信没有编辑消息的能力，桥也没有声明 `edit`；核心把旧交付标成被取代时，主人手里的旧消息仍在。
- **高频交付与核心的 30 秒预算不总是对齐**：平台限制约 10 条/分钟，超过 10 段（约 15,000 字节）的交付必然要等 60 秒；核心的 deliver 超时是 30 秒，超时后可能把这条记为 `uncertain`，桥随后发出的真实回执会被丢弃。桥这边已给单请求加超时、给整条交付加 10 分钟总截止；核心侧的预算调整另开。
- **重启后可能重复发送**：断点进度与幂等回执只在内存里。桥进程重启后，核心重试同一个 `delivery.id` 会从头再发一遍；这是有意的取舍——宁可重复，也不假装发过。
- **`expiresAt` 只由核心在发送前检查**：桥收到就发，不在发送过程中重新判过期；核心的重试窗口很短，这个竞态暂不处理。

## 许可

MIT
