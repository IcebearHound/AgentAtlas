# AgentAtlas

**在 Codex 旁一眼看清 Agent 刚做了什么、成效如何、还有什么没验证。** 路线树打开时就定位到最新分支，用编号和蓝色连线标出最近三个探索阶段。顺着分支看各条技术路线为什么试、为什么换、最后选了什么。点一条结果，就能回查当时的原话、补丁或检查。

[下载 Windows x64 安装器](https://github.com/IcebearHound/AgentAtlas/releases/download/v0.1.0/AgentAtlas-0.1.0-Setup-x64.exe) · [在 Codex 中安装](docs/codex.md) · [快速上手](docs/quickstart.md) · [数据和证据说明](docs/evidence.md) · [其他版本](https://github.com/IcebearHound/AgentAtlas/releases/latest)

<img src="docs/images/panel-decisions.png" width="590" alt="一个消息推送任务：短轮询太慢，代理不支持 WebSocket，最终用服务端推送并补上断线续传">

示例中，短轮询能复用现有接口，但延迟达到 2.1 秒。WebSocket 支持双向通信，旧代理却不支持协议升级。服务端推送解决了延迟问题，重连时仍会丢消息。绿色分支继续往下，指向**服务端推送 → 增加断线续传**：P95 为 180 ms，重连后零丢失。

## Windows 一键安装

先登录一次 Codex 桌面版，保存工作并完全退出。双击 `AgentAtlas-0.1.0-Setup-x64.exe`，选择位置，点 **安装并打开**。默认安装 **Codex 对话面板**，并为当前账号固定 **＋ → AgentAtlas**。没有 Codex 或只需要浏览器工作台时，关闭面板选项即可。已有 ZIP 版面板会保留，请从面板的偏好设置更新。安装器包含 Node.js 和离线查看器。

**默认目录无需管理员权限。** 如果选择 `C:\Program Files\AgentAtlas` 等受保护位置，写入程序文件被拒绝时会自动请求 Windows 授权，无需右键以管理员身份运行。可取消授权，点 **恢复默认** 后继续。第 4 版安装器未使用发布者证书签名，Windows 可能显示“未知发布者”。请核对下载来源和程序名。

<img src="docs/images/windows-setup.png" width="720" alt="AgentAtlas 玻璃安装器：选择安装位置、Codex 对话面板和桌面快捷方式">

双击托盘图标重新打开工作台，右键可离线查看文件或退出本地服务。重装或搬迁前先退出托盘程序，再运行安装器。卸载时在 Windows 的 **已安装的应用** 中选择 AgentAtlas，或重开安装器点 **卸载应用**。默认保留 Codex 面板和偏好；勾选额外清理项后可以核对路径。会话、复盘和笔记不会删除。

## 在 Codex 对话旁打开

如果已在 Windows 安装器中勾选面板，直接从第 1 步开始。只需要面板或使用其他系统时，从[正式版](https://github.com/IcebearHound/AgentAtlas/releases/latest)下载并解压 `AgentAtlas-0.1.0-codex.zip`，Windows 双击 `Install-Codex.cmd`，其他系统运行 `node scripts/install-codex.mjs`。ZIP 版需要 Node.js 22.16+。两种方式都需要支持对话应用的 Codex 桌面版。已装过面板的用户见[更新说明](docs/codex.md)。

1. 在对话右侧点 **＋ → AgentAtlas**。使用 ZIP 版或安装器提示无法自动固定时，先在 **＋ → 自定义** 勾选 **AgentAtlas** 并点 **完成**。
2. 看到绿色 **本对话**，说明已按对话 ID 定位到本机记录。若记录尚未写入，面板会等待，不会打开同项目里时间最近的另一条对话。
3. 在 **路线树 → 全程** 点主题名或用 **定位分支** 打开小结。先看原问题、做法、结果和后续反馈，再点具体方案核对取舍。箭头展开或折叠分支，**1 / 2 / 3** 跳转到最近阶段。看过原始依据后点 **返回全程路线树** 回到原处。
4. 切到 **单任务**，在 **任务** 菜单中选一个问题。点画布上方的摘要行展开 **任务小结**，点绿色方案定位已采用或已落地的分支。想看其他会话，点左上角的对话名，或在项目总览点 **查看路线树**。

## 使用导览与设置

按 **F1** 或点 **偏好设置 → 使用导览**，跟着示例看一次失败如何被修正。打开设置就能切换主题和画布小地图。展开 **本地数据** 可查看记录来源或清除标注，清除前会列出影响范围。

Codex 面板、本地服务和 VS Code 扩展默认在启动后及前台运行期间每 6 小时检查一次 GitHub 正式版。在 **偏好设置 → 版本与更新** 可关闭自动检查，或点 **检查更新**。检查只请求公开版本清单，不上传对话、路径或标注。

- **Codex 面板与本地服务**：出现新版提示后，点 **查看更新 → 原地更新**。校验通过后替换单个程序文件，在原标签页重新打开当前记录，无需重启 MCP 或本地服务。旧版首次升级见[更新说明](docs/codex.md)。
- **VS Code**：点 **安装新版**，确认安装后按 VS Code 提示重载窗口。
- **离线 HTML**：不联网。需要新版时单独下载新的 HTML，便携包的服务更新不会改写离线副本。

## 其他入口

| 你现在要做什么 | 入口 |
| --- | --- |
| 在 VS Code 中看当前项目 | 从 VSIX 安装后运行 **AgentAtlas: 打开探索工作台**。也可以右键本机 JSONL 文件，选 **AgentAtlas: 跟踪 JSONL 会话**。 |
| 自动识别本机 Codex 记录 | 解压便携包。Windows 双击 `Start-AgentAtlas.cmd`，也可以把项目文件夹或 JSONL 拖到启动器上。其他平台运行 `node dist/server.cjs --open`。需要 Node.js 22.16+。 |
| 不启动服务，只读一份文件 | 在浏览器打开 `dist/AgentAtlas.html`，拖入记录。可用 [样例文件](examples/cache-visibility.jsonl) 练习。 |

GitHub 自动生成的 Source code 压缩包只含源码。运行 [`npm run package`](#开发与打包) 生成 Codex 安装包、VSIX、便携包和独立 HTML，Windows 上还会生成安装器，产物保存在 `release/`。

![AgentAtlas 执行树示例，展示三条候选路线、两次失败及一次修正](docs/images/exploration.png)

## 三分钟看一次失败怎样被修正

1. 点左上角对话名 → **打开示例会话**。在路线树里找到共享缓存失败后分出的快照隔离方案，再切到 **执行树**。这是人工编写的 SeekDB 检索场景。
2. 双击 **B · 复用向量 ID**。在“证据”里找到实际值 187 和期望值 204。点[失败复盘](docs/images/review.png)，核对后续测试及中间的补丁。两次命令不同，先确认后一次也覆盖了 `Snapshot.Visibility`。
3. 选中 **B1 · 按快照隔离缓存**，在“验证结果”里点 **对比 A**。示例的 P95 从 126 ms 降至 38 ms，Recall@10 保持 97.8%。核对两边的命令后再判断可比性。
4. 点 **事务快照**。详情里的红、蓝、绿三个标记分别定位失败、修改和通过。切换“我的掌握”，给出自己的判断。自测答对不会自动把你改成“已掌握”。
5. 拖动底部时间轴退回第一次失败，观察后续节点、补丁和知识消失。此时导出的报告也截止在当前进度。

![知识边界示例：Agent 的检查记录、概念共现和开发者自评](docs/images/frontier.png)

## 用在自己的项目里

- **路线树**：默认按技术主题归并，点 **AI 合并** 可切回原任务。“继续”、补充说明和小调整留在原方向下。最近进展把实测、Agent 自述和待验证的改动分开；有同任务、同命令和同工作目录的可比指标时显示前后变化。用 `Ctrl+K` 搜索，点 **导出** 保存 Markdown 复盘。
- **侧边会话**：有明确挂接关系时，顶部出现 **范围**。默认合看主对话与侧聊，也可以只看其中一条。侧聊保留自己的结论，点依据查看对应原文。
- **证据不足时**：检查通过与最终采用分别判定。有诊断但还没有具体方案时，先显示发现和待确认事项；只有提问或命令时，直接回看对话原文。后续记录补齐后再显示路线。
- **执行树**：默认用画布展示目标、阶段和成效。先看解决了什么，再点证据或 **操作明细** 核对命令、失败重试和补丁。操作明细中可以校正推断连线、写别名和个人判断。
- **对话树**：按路线头定位原始提问和追问。同一轮里的不同实验、决定和未解点分成短消息，可回到原文。
- **项目总览**：点项目名查看同一工作目录的会话。知识对照按对话分列，点色块直达对应概念。“会话关系”区分子会话、侧边会话和普通派生对话。
- **知识边界**：从对话总目标选择一个关键问题，分开看要解决什么、已经弄清什么、还要确认什么。用 **边界与缺口** 找后续反馈和限制。切到 **技术细节** 看概念证据和自评，用返回按钮或 `Alt+←` 退回上一层。只有主动打开 **项目知识** 才会并列对照同项目的会话。
- **引用内容**：拖选文字使用浮动工具条，也可以右键或按 `Shift+F10`。可以复制、添加到当前对话或准备新对话和 `/side` 侧聊草稿。宿主不支持草稿时会提示粘贴；不会直接发送。
- **实时与回放**：本机模式在前台约每 1 秒检查一次文件变化，后台标签页和历史回放暂停跟踪。仅在时间戳完整且有跨度时启用按时间回放。大日志可点顶部“定位片段”直接跳到开头、任意文件位置或末尾。

![合成项目的跨会话知识对照，不同对话的检查结果独立显示](docs/images/project.png)

## 数据在哪里

默认索引 `CODEX_HOME`（未设置时为 `~/.codex`）的 `sessions`，归档可选。仅跟踪指定日志时使用 `--trace`。不读取凭据文件、不执行记录中的命令，也不展示私有推理字段。Codex 面板通过本机标准输入输出读取记录，不开网络端口，不自动向模型发送所读记录。浏览器版服务只监听 `127.0.0.1`，仅供当前电脑的可信用户使用。

自评和笔记按项目与对话隔离；只有自定义术语词表按项目共享。个人标注保存在当前面板、浏览器站点或 VS Code 的本地存储，不回写对话。自动过滤常见凭据格式不能保证完全匿名。**导出、截图或复制提示词给他人前，请检查项目和代码内容。**

技术主题匹配使用[内置的中英文向量模型](docs/evidence.md#技术主题如何归并)，无需申请密钥或联网。如已有[本地复盘](docs/evidence.md#本地复盘)，插件会先核对每条路线的原文引用，再接上后续新路线。复盘文件不随程序分发。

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
npm run test:codex -- release/AgentAtlas-0.1.0-codex.zip
npm run test:portable
node scripts/test-extension.mjs release/AgentAtlas-0.1.0.vsix
```

- Windows x64 上也可用 `npm run package:windows` 单独构建安装器。需要 .NET Framework 4.8 和系统的 curl。首次构建下载并校验官方 Node.js Windows x64 发行包，后续从 `.local/setup-cache/` 复用。运行 `npm run test:windows` 在临时目录、独立注册表项和隔离的 Codex 环境验证实际 EXE，安装与卸载预览保存在 `.local/setup-preview/`。
- 真实 UAC 验收与日常测试分开。需要交互确认，按[受保护目录测试说明](docs/windows-installer.md#agentatlas-参考入口)运行。
- 发布正式版时，将本次构建的 Windows 安装器、两个 ZIP、VSIX、HTML、两个版本化的 `.cjs` 和 `agentatlas-latest.json` 一起上传为同一个 `v<版本>` 的 GitHub Release，全部就绪后再设为 Latest。清单记录三个更新包的字节数和 SHA-256，勿混用不同构建。
- `verify` 执行类型检查、核心测试、构建与 Playwright 端到端用例。Windows 优先使用已安装的 Chrome 或 Edge。没有可用浏览器时先运行 `npx playwright install chromium`，或用 `BROWSER_CHANNEL` 指定通道。
- `test:codex` 在临时 `CODEX_HOME` 安装、更新和卸载服务，通过真实 Codex App Server 验证[对话入口](https://github.com/openai/mcp-extensions/blob/main/docs/spec.md#thread-entrypoint)、资源与工具。用浏览器沙箱模拟面板容器，验证同目录多对话选择、明确挂接的侧聊、实时追加、跨 5,000 行的方向还原与证据跳转、项目知识对照、对话树、选区草稿、复盘与导出。测试不进行推理或读取个人会话。
- `test:portable` 将发布包解压到独立临时目录，核验单文件跟踪、增量更新、失败复盘、断网打开与导入。
- 原生扩展测试使用独立的临时配置、合成项目与测试日志，不会安装到你的日常 VS Code。Windows 默认从 `code.cmd` 定位；其他系统请设置 `VSCODE_EXECUTABLE` 指向 VS Code 主程序。
- `npm run dev` 重新构建并打开浏览器；调试扩展可直接按 F5。`node dist/server.cjs --help` 查看启动选项。
- `src/core` 负责解析、方向归纳、执行树、知识与导出；`src/host` 负责只读文件访问、独立工作线程和宿主；`src/ui` 为各入口共用的 React 工作台。发布脚本按白名单打包，不收集本机索引、临时文件或测试痕迹。

## 设计依据

[AIDE](https://arxiv.org/abs/2502.13138) 用树搜索组织代码候选与评估。AgentAtlas 借用这种表达方式，在观察端保留失败及其后续尝试，不替 Agent 选择下一步。[Illuminating LLM Coding Agents](https://arxiv.org/abs/2508.12555) 讨论了过程可视化与比较；这里进一步把节点接到独立的知识证据与个人自评上。

[Agents That Teach / SHIELD](https://arxiv.org/abs/2607.06101) 启发了按情境给出概念、提问和反馈的设计。这里的自评是学习辅助，不是能力测量。数据适配参考 [Codex CLI 非交互事件](https://developers.openai.com/codex/noninteractive/) 和 [App Server 协议](https://developers.openai.com/codex/app-server/)。

本地项目的授权说明在 [LICENSE.txt](LICENSE.txt)。构建会生成 `dist/THIRD_PARTY_NOTICES.txt`，独立 HTML 也包含第三方许可文本。
