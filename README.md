# AgentAtlas

**一个任务，一棵技术路线树。** 在 Codex 对话旁比较 Agent 试过的方案，看每条路线为什么值得试、哪里碰了壁，以及最后选用了哪个版本。点击分支可追溯到公开说明、补丁或检查结果。

[在 Codex 中安装](docs/codex.md) · [快速上手](docs/quickstart.md) · [数据和证据说明](docs/evidence.md) · [历史版本 v0.0.1](https://github.com/IcebearHound/AgentAtlas/releases/tag/v0.0.1)

<img src="docs/images/panel-decisions.png" width="590" alt="一个消息推送任务：短轮询太慢，代理不支持 WebSocket，最终用服务端推送并补上断线续传">

示例中，短轮询能复用现有接口，但延迟达到 2.1 秒。WebSocket 支持双向通信，旧代理却不支持协议升级。服务端推送解决了延迟问题，重连时仍会丢消息。绿色分支继续往下，指向**服务端推送 → 增加断线续传**：P95 为 180 ms，重连后零丢失。

## 在 Codex 对话旁打开

在仓库根目录依次运行 `npm ci`、`npm run build`、`npm run codex:install`。安装一次，本机各项目共用。需要 Node.js 22.16+ 和支持对话应用的 Codex 桌面版。**路线树从 0.0.4 开始提供**。已装过面板的用户见[更新说明](docs/codex.md)。

1. 在对话右侧点 **＋ → 自定义 → 勾选 AgentAtlas → 完成**，然后点 **AgentAtlas**。
2. 看到绿色 **本对话**，说明已按对话 ID 定位到本机记录。若记录尚未写入，面板会等待，不会打开同项目里时间最近的另一条对话。
3. 在 **路线树** 左上角切换任务。不同做法并排，改进挂在原方案下面。点击路线看动机、发现和取舍；点击带箭头的说明核对证据。点击绿色的 **最终采用** 可重新定位选中的方案。
4. 点左上角标题可以切换项目、会话或导入记录。点定位图标回到本对话。

## 其他入口

| 你现在要做什么 | 入口 |
| --- | --- |
| 在 VS Code 中看当前项目 | 从 VSIX 安装后运行 **AgentAtlas: 打开探索工作台**。也可以右键本机 JSONL 文件，选 **AgentAtlas: 跟踪 JSONL 会话**。 |
| 自动识别本机 Codex 记录 | 解压便携包。Windows 双击 `Start-AgentAtlas.cmd`，也可以把项目文件夹或 JSONL 拖到启动器上。其他平台运行 `node dist/server.cjs --open`。需要 Node.js 22.16+。 |
| 不启动服务，只读一份文件 | 在浏览器打开 `dist/AgentAtlas.html`，拖入记录。可用 [样例文件](examples/cache-visibility.jsonl) 练习。 |

GitHub 自动生成的 Source code 压缩包只含源码。要生成 Codex 安装包、VSIX、便携包和独立 HTML，请按[开发与打包](#开发与打包)运行 `npm run package`，产物保存在 `release/`。

![AgentAtlas 执行树示例，展示三条候选路线、两次失败及一次修正](docs/images/exploration.png)

## 三分钟看一次失败怎样被修正

1. 点左上角对话名 → **打开示例会话**。在路线树里找到共享缓存失败后分出的快照隔离方案，再切到 **执行树**。这是人工编写的 SeekDB 检索场景。
2. 双击 **B · 复用向量 ID**。在“证据”里找到实际值 187 和期望值 204。点[失败复盘](docs/images/review.png)，核对后续测试及中间的补丁。两次命令不同，先确认后一次也覆盖了 `Snapshot.Visibility`。
3. 选中 **B1 · 按快照隔离缓存**，在“验证结果”里点 **对比 A**。示例的 P95 从 126 ms 降至 38 ms，Recall@10 保持 97.8%。核对两边的命令后再判断可比性。
4. 点 **事务快照**。详情里的红、蓝、绿三个标记分别定位失败、修改和通过。切换“我的掌握”，给出自己的判断。自测答对不会自动把你改成“已掌握”。
5. 拖动底部时间轴退回第一次失败，观察后续节点、补丁和知识消失。此时导出的报告也截止在当前进度。

![知识边界示例：Agent 的检查记录、概念共现和开发者自评](docs/images/frontier.png)

## 用在自己的项目里

- **路线树**：`Ctrl+K` 搜索当前任务中的方案、发现和取舍。点 **导出** 保存当前任务的分层复盘。想看所有请求时，点搜索旁的 **对话概览**。
- **证据不足时**：检查通过与最终采用分别判定。没有明确选择时会显示“尚无最终采用记录”。只有工具调用时不编造方案。可复制面板内的复盘提问，粘贴到原对话请 Agent 补充公开依据。
- **执行树**：按公开说明、工具、修改和检查分组。点连线看分组理由或修正上游，点节点详情中的笔形按钮给尝试起别名、记录取舍。这里的分组不是 Git 分支。
- **项目总览**：点项目名查看同一工作目录的会话。知识对照按对话分列，点色块直达对应概念。“会话关系”只连元数据明确记载的父子和派生对话。
- **知识边界**：证据缺口来自可见检查，学习清单来自个人自评。用“项目术语”添加业务名称、标识符别名和自测问题，可先预览命中的事件。
- **实时与回放**：本机模式约每 2.5 秒检查一次文件变化，后台标签页和历史回放暂停跟踪。仅在时间戳完整且有跨度时启用按时间回放。大日志可点顶部“定位片段”直接跳到开头、任意文件位置或末尾。

![合成项目的跨会话知识对照，不同对话的检查结果独立显示](docs/images/project.png)

## 数据在哪里

默认索引 `CODEX_HOME`（未设置时为 `~/.codex`）的 `sessions`，归档可选。仅跟踪指定日志时使用 `--trace`。不读取凭据文件、不执行记录中的命令，也不展示私有推理字段。Codex 面板通过本机标准输入输出读取记录，不开网络端口，不向模型发消息。浏览器版服务只监听 `127.0.0.1`，仅供当前电脑的可信用户使用。

自评、术语、笔记与手动关系存放在当前面板、浏览器站点或 VS Code 的本地存储，不回写对话。自动过滤常见凭据格式不能保证完全匿名。**导出、截图或复制提示词给他人前，请检查项目和代码内容。**

有关判定规则、分段上限、支持格式与限制，见[数据和证据说明](docs/evidence.md)。

## 开发与打包

需要 Node.js 22.16+。测试 Codex 面板需要 Codex CLI，测试 VSIX 需要 VS Code 桌面版 1.106+。在源码根目录运行：

```sh
npm ci
npm run build
npm start -- --open
```

```sh
npm run verify
npm run package
npm run test:codex -- release/AgentAtlas-0.0.4-codex.zip
npm run test:portable
node scripts/test-extension.mjs release/AgentAtlas-0.0.4.vsix
```

- `verify` 执行类型检查、核心测试、构建与 Playwright 端到端用例。Windows 优先使用已安装的 Chrome 或 Edge。没有可用浏览器时先运行 `npx playwright install chromium`，或用 `BROWSER_CHANNEL` 指定通道。
- `test:codex` 在临时 `CODEX_HOME` 安装、更新和卸载服务，通过真实 Codex App Server 验证[对话入口](https://github.com/openai/mcp-extensions/blob/main/docs/spec.md#thread-entrypoint)、资源与工具。用浏览器沙箱模拟面板容器，验证同目录多对话选择、实时追加、跨 5,000 行的方向还原与证据跳转、项目知识对照、复盘与导出。测试不进行推理或读取个人会话。
- `test:portable` 将发布包解压到独立临时目录，核验单文件跟踪、增量更新、失败复盘、断网打开与导入。
- 原生扩展测试使用独立的临时配置、合成项目与测试日志，不会安装到你的日常 VS Code。Windows 默认从 `code.cmd` 定位；其他系统请设置 `VSCODE_EXECUTABLE` 指向 VS Code 主程序。
- `npm run dev` 重新构建并打开浏览器；调试扩展可直接按 F5。`node dist/server.cjs --help` 查看启动选项。
- `src/core` 负责解析、方向归纳、执行树、知识与导出；`src/host` 负责只读文件访问、独立工作线程和宿主；`src/ui` 为各入口共用的 React 工作台。发布脚本按白名单打包，不收集本机索引、临时文件或测试痕迹。

## 设计依据

[AIDE](https://arxiv.org/abs/2502.13138) 用树搜索组织代码候选与评估。AgentAtlas 借用这种表达方式，在观察端保留失败及其后续尝试，不替 Agent 选择下一步。[Illuminating LLM Coding Agents](https://arxiv.org/abs/2508.12555) 讨论了过程可视化与比较；这里进一步把节点接到独立的知识证据与个人自评上。

[Agents That Teach / SHIELD](https://arxiv.org/abs/2607.06101) 启发了按情境给出概念、提问和反馈的设计。这里的自评是学习辅助，不是能力测量。数据适配参考 [Codex CLI 非交互事件](https://developers.openai.com/codex/noninteractive/) 和 [App Server 协议](https://developers.openai.com/codex/app-server/)。

本地项目的授权说明在 [LICENSE.txt](LICENSE.txt)。构建会生成 `dist/THIRD_PARTY_NOTICES.txt`，独立 HTML 也包含第三方许可文本。
