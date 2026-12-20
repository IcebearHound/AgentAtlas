# AgentAtlas

在 Codex 对话旁看清**目标是什么，试过哪些路线，为什么改道，最后验证了什么**。先看整条对话的方向图；需要核对时，再点进原话、补丁和检查结果。

[在 Codex 中安装](docs/codex.md) · [快速上手](docs/quickstart.md) · [数据和证据说明](docs/evidence.md) · [下载 v0.0.1](https://github.com/IcebearHound/AgentAtlas/releases/tag/v0.0.1)

## 在 Codex 对话旁打开

在仓库根目录依次运行 `npm ci`、`npm run build`、`npm run codex:install`。安装一次，本机各项目共用。需要 Node.js 22.16+ 和支持对话应用的 Codex 桌面版。**方向图在当前源码和 0.0.3 构建中提供**；旧版 v0.0.1 没有这个入口。已装过面板的用户见[更新说明](docs/codex.md)。

1. 在对话右侧点 **＋ → 自定义 → 勾选 AgentAtlas → 完成**，然后点 **AgentAtlas**。
2. 看到绿色 **本对话**，说明已按对话 ID 定位到本机记录。若记录尚未写入，面板会等待，不会打开同项目里时间最近的另一条对话。
3. **方向图**顶部显示当前方向。沿编号看目标，展开一项查看取舍、验证和待核对的问题。点有箭头的说明，直接打开当时的证据。点 **导出** 可复制一份适合交接的方向摘要。
4. 点左上角标题可以切换项目、会话或导入记录。点定位图标回到本对话。

<img src="docs/images/panel-routes.png" width="590" alt="在 Codex 面板按目标追溯缓存隔离、向量检索、回归测试和线程池排查的选择与结果">

在这条合成对话中，降低搜索宽度使召回率只有 91.2%，低于要求的 95%，所以改用批量读取向量 ID。展开第二个目标就能核对两次实测。后续的线程池排查有计划，但还没有结果。

## 其他入口

| 你现在要做什么 | 入口 |
| --- | --- |
| 在 VS Code 中看当前项目 | [下载 VSIX](https://github.com/IcebearHound/AgentAtlas/releases/download/v0.0.1/AgentAtlas-0.0.1.vsix)，从 VSIX 安装后运行 **AgentAtlas: 打开探索工作台**。也可以右键本机 JSONL 文件，选 **AgentAtlas: 跟踪 JSONL 会话**。 |
| 自动识别本机 Codex 记录 | [下载并解压便携包](https://github.com/IcebearHound/AgentAtlas/releases/download/v0.0.1/AgentAtlas-0.0.1-portable.zip)。Windows 双击 `Start-AgentAtlas.cmd`，也可以把项目文件夹或 JSONL 拖到启动器上。其他平台运行 `node dist/server.cjs --open`。需要 Node.js 22.16+。 |
| 不启动服务，只读一份文件 | [下载独立 HTML](https://github.com/IcebearHound/AgentAtlas/releases/download/v0.0.1/AgentAtlas-0.0.1.html)，在浏览器打开后拖入记录。可用 [样例文件](examples/cache-visibility.jsonl) 练习。 |

GitHub 自动生成的 Source code 压缩包只含源码。要生成 Codex 安装包、VSIX、便携包和独立 HTML，请按[开发与打包](#开发与打包)运行 `npm run package`，产物保存在 `release/`。

![AgentAtlas 执行树示例，展示三条候选路线、两次失败及一次修正](docs/images/exploration.png)

## 三分钟看一次失败怎样被修正

1. 点左上角对话名 → **打开示例会话**。示例是人工编写的 SeekDB 检索场景，未读取你的项目作为演示素材。
2. 双击 **B · 复用向量 ID**。在“证据”里找到实际值 187 和期望值 204。点[失败复盘](docs/images/review.png)，核对后续测试及中间的补丁。两次命令不同，先确认后一次也覆盖了 `Snapshot.Visibility`。
3. 选中 **B1 · 按快照隔离缓存**，在“验证结果”里点 **对比 A**。示例的 P95 从 126 ms 降至 38 ms，Recall@10 保持 97.8%。核对两边的命令后再判断可比性。
4. 点 **事务快照**。详情里的红、蓝、绿三个标记分别定位失败、修改和通过。切换“我的掌握”，给出自己的判断。自测答对不会自动把你改成“已掌握”。
5. 拖动底部时间轴退回第一次失败，观察后续节点、补丁和知识消失。此时导出的报告也截止在当前进度。

![知识边界示例：Agent 的检查记录、概念共现和开发者自评](docs/images/frontier.png)

## 用在自己的项目里

- **方向图**：跨片段提取目标和公开说明。澄清、备选、排除、改道和验证都留在对应目标下。`Ctrl+K` 搜索方案或结果。没有公开说明时，只归纳有记录的改动、涉及范围与检查。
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
npm run test:codex -- release/AgentAtlas-0.0.3-codex.zip
npm run test:portable
node scripts/test-extension.mjs release/AgentAtlas-0.0.3.vsix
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
