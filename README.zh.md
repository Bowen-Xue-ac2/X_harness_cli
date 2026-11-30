# DS_CLI

![DS_CLI 横幅，两道光带在终端窗口处重新汇合](assets/ds-cli-banner.png)

[English](README.md) · 简体中文

DS_CLI 基于 DeepSeek Harness `0.2.2-rc.5`。在项目中启动，选好 Agent 和权限，就能从 PowerShell 或 Git Bash 重新打开已保存的会话。

[快速开始](#quick-start) · [常用操作](#everyday-commands) · [文档](#learn-more)

<a id="quick-start"></a>

## 快速开始

使用 Node.js 24.9+ 和 pnpm 11.7.0，从源码构建 DS_CLI。

```sh
git clone https://github.com/Bowen-Xue-ac2/DS_CLI.git
cd DS_CLI
pnpm install --frozen-lockfile
pnpm --dir apps/cli/runtime install --frozen-lockfile
pnpm run build:lib
node apps/cli/lib/bin.js --build-info
node apps/cli/lib/bin.js --choose
```

如使用默认 DeepSeek 提供方，请在启动 Host 前在当前环境中设置 `DEEPSEEK_API_KEY`。在选择器用 **Tab** 切换工作区、Agent 和权限字段，**↑ / ↓** 切选项，**Enter** 确认。第一次可选 `read-only`，发一条理解项目文件的请求。

下表用 `dsh` 表示已安装的入口。在源码目录运行时，可以用 `node apps/cli/lib/bin.js` 替代。

## Host 生命周期

普通 `dsh` 由当前终端管理 Host。退出会结束正在执行的任务，会话记录会保留，可用 `dsh --resume` 重开。每个 `DSH_HOME` 同时只运行一个 Host。

需要关窗后继续运行任务时，用 `dsh --shared-host`。用 `dsh host restart` 重启共享 Host 并等待就绪。重启会结束正在执行的任务。脚本可用 `dsh host restart --yes`。

<a id="everyday-commands"></a>

## 常用操作

| 想做什么 | 怎么操作 |
| --- | --- |
| 在指定目录工作 | 进入已登记项目后运行 `dsh`，或用 `dsh --choose` 自选。在聊天里用 `/workspace` 切项目、`/cd` 切工具工作目录。 |
| 关窗后接着做 | 在原项目运行 `dsh --resume`，恢复已保存的会话和未发送的文字。需要关窗后继续运行任务时，先用 `dsh --shared-host` 启动。 |
| 打开命令或添加上下文 | 输入 `/` 选命令，`@` 选文件、目录、会话或插件，`$` 选技能或 MCP 连接器。`/status` 可查 DeepSeek 账户余额。输入符号后菜单立即弹出。 |
| 跟随实时进度 | Agent 运行中按 **Ctrl+T**，新活动出现时旧行自动上移。向上回看会暂停跟随，按 **End** 恢复。按 **Ctrl+O** 展开工具输出，按 **Esc** 返回聊天。 |
| 调整正在执行的任务 | 用 `/steer <指令>` 给 Agent 的下一步追加指令。用 `/ps` 查看运行中的任务和 Shell。 |
| 查看 Agent 做了什么 | `/activity` 查看工具调用及耗时，`/agents` 查看委派工作，`/diff` 查看 Host 最近一次改动摘要。用 `/permission` 调整会话权限。 |
| 保持 Shell 运行 | 在 `dsh --shared-host` 中用 `/terminal new` 开 Shell，键入 `~.` 返回聊天，再用 `/terminal` 接回。共享 Host 可用 `dsh host restart` 重启。 |
| 记住项目约定 | 输入 `/memory save procedure verification = pnpm test`。下次聊天可用 `/memory why 怎么跑回归` 查看召回这条命令的原因。 |
| 核实哪些检查通过 | 用 `/evidence` 看实际命令、退出码及后续文件改动，用 `/activity find <调用编号> <关键词>` 查工具的原始输出。 |
| 自动运行并收集证据 | 执行 `dsh --profile headless --json --evidence "跑测试"` 生成机器可读的验收记录。Headless 模式会按需加载大型 MCP 目录中的工具定义。 |

可以先输入 `@`，选中 `README.md`，再写 **「解释启动步骤，并指出哪些命令会写入磁盘。」** 补全列表随活动工作区和 Agent 变化。在聊天中输入 `/help` 可查看更多命令。

<a id="learn-more"></a>

## 文档

- [交互式 CLI 指南](docs/user/guide/cli.md)（[中文](docs/user/guide/cli.zh.md)）涵盖配置、按键和会话管理。
- [能力与平台支持](docs/user/guide/cli-capabilities.md)（[中文](docs/user/guide/cli-capabilities.zh.md)）涵盖 MCP、插件、定时任务、工作树和浏览器接续。
- [开发指南](docs/development.md)（[中文](docs/development.zh.md)）涵盖贡献流程和本地检查。

本项目 fork 自 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)，使用 [MIT 许可证](LICENSE)。

— Bowen 😄🤝
