# Windows 安装器

新建、修改或评审安装、修复、迁移、卸载界面时，先读 [Windows 液态玻璃安装器制作规范](../docs/windows-installer.md)。按本次改动选择验收场景，区分规范目标和当前实现；单独的界面或文案调整不授权改动系统权限。

从仓库根目录用 `npm run package:windows` 构建，用 `npm run test:windows` 验证实际 EXE。测试用独立的 Codex 配置、注册表项和快捷方式，不改当前用户的日常安装。
