# AgentAtlas

**AgentAtlas 在本机把 Codex 对话整理成路线树。** 沿着分支看 Agent 试过哪些方案、为什么转向、还有哪些改动没验证。点开结论旁的依据，就能核对当时的原话、代码补丁和测试输出。

**[下载 Windows x64 安装器][windows]** · **[下载离线 HTML][html]** · [其他入口](#其他入口) · [Codex 面板指南](docs/codex.md) · [快速上手](docs/quickstart.md) · [数据与证据](docs/evidence.md)

![内置示例的路线树：降低搜索宽度已回退，复用向量 ID 失败后改为按快照隔离缓存，限制并发深度仅提出](docs/images/route-demo.png)

**为什么保留缓存，却换了缓存键？** 在这个内置示例中，共享缓存让查询读到了旧快照的结果。把快照 ID 加入缓存键后，可见性测试通过。与基线相比，P95 延迟从 126 ms 降到 38 ms，Recall@10 保持在 97.8%。[跟着示例核对这次修复](#复盘一次缓存故障)。

## 下载与安装

想先试用？用浏览器打开[离线 HTML][html] 就能看示例，无需安装 Codex 或 Node.js，也不必导入自己的记录。

### 在 Windows 上打开 Codex 面板

1. 登录一次支持对话应用的 Codex 桌面版，保存工作并完全退出。
2. 双击 [AgentAtlas-0.1.2-Setup-x64.exe][windows]，保留 **安装 Codex 对话面板**，点 **安装并打开**。如需避免管理员授权，可选 **个人目录**。此版未签名，若 Windows 显示“未知发布者”，请核对下载来源和程序名。
3. 看到“已固定 Codex 面板”后，重新打开 Codex，在对话右侧点 **＋ → AgentAtlas**。面板顶部的 **本对话** 表示已按对话 ID 匹配本机记录。新对话还没写入记录时，面板会等待，不会打开同项目的其他对话。

**找不到入口？** 在 **＋ → 自定义** 勾选 **AgentAtlas**，点 **完成**。如果列表里也没有，按 [Codex 面板指南](docs/codex.md) 检查 `agentatlas` MCP 服务。

**只用浏览器工作台？** 无需登录 Codex。运行安装器时取消勾选 **安装 Codex 对话面板** 即可。

<details>
<summary>查看侧栏与安装界面、Windows 授权和托盘操作</summary>

<p>
  <img src="docs/images/panel-start.png" width="320" alt="Codex 浅色侧栏：蓝线标出最近路径，底色突出最新尝试">
  <img src="docs/images/panel-dark.png" width="320" alt="Codex 深色侧栏：在执行树里查看失败和重试">
</p>

![Windows 安装器：安装位置、Codex 对话面板和桌面快捷方式](docs/images/windows-setup.png)

注册面板需要 Codex CLI，安装器会尝试查找桌面版自带的 CLI。自动固定依赖 Codex 桌面版 26.1218 的偏好格式，只影响当前本机账号。已有的独立面板不会被覆盖。

**安装位置**：首次安装和 **恢复默认** 时优先使用 `D:\Program Files\AgentAtlas`；没有可用的本地固定 D 盘时使用个人目录。重装和升级保留原位置。

写入受保护目录被拒绝时，只有处理程序文件的进程会请求 Windows 授权。取消授权后可点 **个人目录**，或选择其他可写目录。

双击托盘图标重新打开工作台，右键可离线查看文件或退出本地服务。重装、迁移或卸载前，先退出托盘程序。

</details>

### 其他入口

两个 ZIP 包都需要 Node.js 22.16+，请完整解压后再运行。Windows 安装器已内置 Node.js。

| 下载 v0.1.2 | 如何打开 |
| --- | --- |
| [Codex 面板 ZIP][panel] | 需要 Codex CLI 和支持对话应用的桌面版。Windows 双击 `Install-Codex.cmd`，其他系统运行 `node scripts/install-codex.mjs`。在 **＋ → 自定义** 添加面板。 |
| [VS Code 扩展][vsix] | 在 VS Code 桌面版 1.106+ 选择 **从 VSIX 安装**。打开可信工作区，运行 **AgentAtlas: 打开探索工作台**。也可右键本机 JSONL 文件，选 **AgentAtlas: 跟踪 JSONL 会话**。 |
| [便携工作台 ZIP][portable] | 在浏览器跟踪本机会话。Windows 双击 `Start-AgentAtlas.cmd`，也可将项目文件夹或日志拖到它上面。其他系统运行 `node dist/server.cjs --open`。 |
| [离线 HTML][html] | 拖入 JSONL、NDJSON 或含完整事件的 JSON 快照。离线版不扫描本机目录，也不跟踪文件追加。 |

[GitHub Releases](https://github.com/IcebearHound/AgentAtlas/releases/latest) 中的 `.cjs` 和 `agentatlas-latest.json` 用于更新，无需手动下载。**Source code** 只含源码，需[自行构建](#开发与打包)。

## 复盘一次缓存故障

用浏览器打开[离线版][html]，默认就是 **优化向量检索延迟**。在其他入口，点左上角的会话名 → **打开示例会话**。这是人工编写的 SeekDB 示例，按 `F1` 也可以跟随导览。

1. **找到失败。** 从 **路线树** 切到 **执行树**，双击 **B · 复用向量 ID**。测试 `Snapshot.Visibility` 期望读到 `204`，实际读到 `187`。
2. **核对修复。** 点 **失败复盘**，对照[两次运行的输出](docs/images/review.png)。后一次用的是 `Snapshot.*`，和原命令不同。先确认输出中有 `PASS Snapshot.Visibility`，再点 **更新缓存键**，看补丁怎样把 `txn.snapshot_id()` 加入缓存键。
3. **比较收益。** 选中 **B1 · 按快照隔离缓存**，在 **验证结果** 点 **对比 A**。两次基准测试都预热 500 次，使用 10,000 个样本。对照命令和输出，确认 P95 降低了 88 ms，召回率没有下降。
4. **检查自己的理解。** 关闭对比窗口，点 **事务快照 → 我的掌握**。示例里的关联检查已经通过，个人自评仍是“部分理解”。自测答对也不会自动改写自评。

![知识边界中的事务快照：右侧可回查失败、修改和通过的记录，个人掌握程度单独标注](docs/images/frontier.png)

**检查通过就代表采用了吗？** 再导入仓库里的 [cache-visibility.jsonl](examples/cache-visibility.jsonl)。这份短日志中，改用快照隔离后有两项测试通过，但没有记录最终决定。点全程路线树顶部的 **2 条路线**，可以看到 **已采用 · 0**。

## 复盘自己的对话

真实会话默认打开 **全程路线树**，定位到最新分支。蓝线和数字标出最近三个探索阶段。点主题名或 **定位分支** 看小结，点带箭头的依据回查原文，再点 **返回全程路线树** 回到刚才的位置。

对话继续时，路线树在原处更新。新方案和有新依据的路线会标上小红点。点顶部 **未读** 逐条查看，或直接点开某条路线。没点开的标记会留到下次打开。

| 你想知道 | 去哪里看 |
| --- | --- |
| 为什么换了方案？ | 切到 **单任务**，用 **任务** 菜单选择问题。沿分支看每次尝试的理由、结果和取舍。点 **AI 合并** 可切回按原任务查看。 |
| 后来又改了什么？ | 在 **执行树 → 操作明细** 查看命令、重试和补丁。双击失败节点打开证据，点 **对比** 可比较两个节点的指标。 |
| 用户后来补充了什么？ | 在 **对话树** 看原始提问和追问。只有提问、还没有具体做法的轮次也能在这里找到。 |
| 哪些结论还缺证据？ | 在 **知识边界 → 边界与缺口** 看限制和后续反馈。切到 **技术细节**，分别查看 **证据缺口** 和个人 **学习清单**。 |
| 其他会话也验证过吗？ | 本机主对话默认包含明确挂接的侧聊，用 **范围** 切换。点项目名进入 **项目总览 → 知识对照**，[按会话对比检查结果](docs/images/project.png)。 |
| 当时已经知道了什么？ | 在 **探索日志** 展开事件，点 **回到此刻**。回放只展示截至当时的记录，点 **回到最新** 恢复跟踪。 |

按 `Ctrl+K` 搜索。选中文字后可以复制，或为当前对话、新对话和 `/side` 侧聊准备草稿，由你确认发送。更多操作见[快速上手](docs/quickstart.md)。

### 导出前先确认范围

- **路线树 → 导出 → 保存 Markdown**：全程模式保留所有分支、取舍和证据摘录，搜索和折叠不会删减内容。只分享一个问题时，先切到 **单任务**。
- **执行树 → 操作明细 → 导出**：Markdown 报告和 JSON 证据包只包含当前片段、当前进度内的记录。JSON 证据包不能当作原始会话重新导入。
- **长对话**：路线树先显示最近片段，再补齐历史。导出全程前请等到显示 **完整对话**。要检查早期命令，用 **定位片段** 跳转。

## 数据与隐私

- **读取范围**：默认读取 `$CODEX_HOME/sessions`，未设置时使用 `~/.codex/sessions`，可选归档。只跟踪指定文件时，在便携包或构建后的源码目录运行 `node dist/server.cjs --trace "examples/cache-visibility.jsonl" --open`。
- **本机分析**：[内置中英文模型](docs/evidence.md#技术主题如何归并)负责归并主题，无需密钥或联网。分组和分支关系可能来自推断。若提供了[本地复盘](docs/evidence.md#本地复盘)，工作台会核对原文引用，再接上后续路线。
- **连接方式**：Codex 面板通过标准输入输出与本机服务通信，不监听端口，不自动把记录发送给模型。浏览器服务只监听 `127.0.0.1`，请勿转发端口。工作台不读取凭据文件，不执行日志中的命令，不展示私有推理字段。
- **个人标注**：自评和笔记按会话或导入文件隔离，项目内共享自定义术语。标注只保存在当前面板、浏览器站点或 VS Code 的本地存储，不回写对话。**偏好设置** 中的 **清除本地标注** 会影响当前存储中的所有项目。

**分享报告、截图或选区前，请检查代码、路径和业务内容。** 常见凭据格式会被过滤，但其他敏感信息仍可能保留。详见[数据和证据说明](docs/evidence.md)。

## 更新与卸载

除离线 HTML 外，AgentAtlas 默认在启动后及前台运行期间每 6 小时向 GitHub 查询正式版，不上传会话、路径或标注。打开 **偏好设置**，可关闭 **自动检查更新** 或手动 **检查更新**。如果设置已分组，先展开 **版本与更新**。

- **Codex 面板与本地服务**：从 v0.0.10 起，点 **查看更新 → 原地更新**。从 v0.1.0 或更早版本升级后，在 Codex 设置中重启一次 `agentatlas` MCP 服务，再打开面板，即可按需加载主题模型。从 v0.0.9 或更早的面板升级，请用新版面板 ZIP 重装，再重启 `agentatlas` MCP。详见[面板更新与卸载](docs/codex.md)。
- **VS Code 与离线版**：扩展点 **安装新版** 后按提示重载窗口。离线 HTML 需单独下载新版。
- **Windows 桌面应用**：先退出托盘程序，再从 Windows **已安装的应用** 卸载，或重开安装器点 **卸载应用**。默认保留面板和更新偏好，可勾选额外清理项并核对路径。卸载不会删除会话、复盘或个人笔记。

## 开发与打包

需要 Node.js 22.16+。在仓库根目录运行：

```sh
npm ci
npm run build
npm start -- --demo --open
```

去掉 `--demo` 打开本机工作台。`npm run dev` 重新构建并打开浏览器；调试 VS Code 扩展按 `F5`。用 `node dist/server.cjs --help` 查看启动参数。

`src/core` 负责事件解析、路线归纳、知识和导出，`src/host` 负责文件访问、工作线程和宿主集成，`src/ui` 是各入口共用的 React 工作台。

<details>
<summary>验证、打包与发布</summary>

```sh
npm run verify
npm run package
npm run test:codex -- release/AgentAtlas-0.1.2-codex.zip
npm run test:portable
npm run test:extension -- release/AgentAtlas-0.1.2.vsix
```

- `verify` 执行类型检查、核心测试、构建与 Playwright 端到端用例。Windows 优先使用已安装的 Chrome 或 Edge。没有可用浏览器时，运行 `npx playwright install chromium`，也可用 `BROWSER_CHANNEL` 指定通道。
- `package` 按白名单打包到 `release/`。Windows x64 还会构建安装器，需要 .NET Framework 4.8 和系统的 curl。首次构建下载并校验官方 Node.js Windows x64 发行包，之后复用 `.local/setup-cache/`。
- `test:codex` 需要 Codex CLI，在临时 `CODEX_HOME` 中通过真实 App Server 和浏览器沙箱验证[对话入口](https://github.com/openai/mcp-extensions/blob/main/docs/spec.md#thread-entrypoint)及面板交互。`test:portable` 在临时目录验证跟踪、增量更新、失败复盘和离线导入。
- `test:extension` 使用独立配置和合成项目，需要 VS Code 桌面版 1.106+。Windows 默认从 `code.cmd` 定位；其他系统设置 `VSCODE_EXECUTABLE` 指向主程序。
- 仅构建 Windows 安装器用 `npm run package:windows`，隔离测试用 `npm run test:windows`。真实 UAC 测试需单独交互确认，见[安装器验收说明](docs/windows-installer.md#agentatlas-参考入口)。
- 发布时，将安装器、两个 ZIP、VSIX、HTML、两个版本化的 `.cjs` 和 `agentatlas-latest.json` 一起上传到同一个 `v<版本>` 的 GitHub Release，再设为 Latest。清单记录三个更新包的字节数与 SHA-256，勿混用不同构建。

</details>

## 设计依据

[AIDE](https://arxiv.org/abs/2502.13138) 用树搜索组织代码候选与评估。AgentAtlas 借用这种表达方式，在观察端保留失败及其后续尝试，不替 Agent 选择下一步。[Illuminating LLM Coding Agents](https://arxiv.org/abs/2508.12555) 讨论了过程可视化与比较；这里进一步把节点接到独立的知识证据与个人自评上。

[Agents That Teach / SHIELD](https://arxiv.org/abs/2607.06101) 启发了按情境给出概念、提问和反馈的设计。这里的自评是学习辅助，不是能力测量。数据适配参考 [Codex CLI 非交互事件](https://developers.openai.com/codex/noninteractive/) 和 [App Server 协议](https://developers.openai.com/codex/app-server/)。

本地项目的授权说明在 [LICENSE.txt](LICENSE.txt)。构建会生成 `dist/THIRD_PARTY_NOTICES.txt`，独立 HTML 也包含第三方许可文本。

[windows]: https://github.com/IcebearHound/AgentAtlas/releases/download/v0.1.2/AgentAtlas-0.1.2-Setup-x64.exe
[html]: https://github.com/IcebearHound/AgentAtlas/releases/download/v0.1.2/AgentAtlas-0.1.2.html
[panel]: https://github.com/IcebearHound/AgentAtlas/releases/download/v0.1.2/AgentAtlas-0.1.2-codex.zip
[portable]: https://github.com/IcebearHound/AgentAtlas/releases/download/v0.1.2/AgentAtlas-0.1.2-portable.zip
[vsix]: https://github.com/IcebearHound/AgentAtlas/releases/download/v0.1.2/AgentAtlas-0.1.2.vsix
