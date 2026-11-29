# Agent Note: CLI 对话中的项目记忆与工作证据

Status: implemented

[English](2026-11-29-project-memory-and-work-evidence.md) | 中文

## Problem

新会话会丢失项目约定。长工具目录占用请求空间，聊天正常退出也无法说明测试实际跑过。

## Decision

交互终端与 headless 共用受用户控制的项目记忆，并从同一轮已提交的工具事件生成验证摘要。用户可明确保存事实。受支持的前台命令成功后生成待审核候选，记录会话和事件序号。检查之后再改文件，会使先前的验证对新文件状态失效。修复基准要求原失败测试和相邻回归均有成功记录。

源码运行时在同一个 Agent 作用域内按需加载大 MCP 目录的 schema。固定版本的交互 Host 保留原生声明，在用户选择大连接器时给出按意图排序的候选。执行前仍会检查权限。

## Alternatives considered

完整工具声明方便发现，但增加首轮请求体积。完全隐藏连接器名称曾让远端工单查询退化，因此搜索工具会列出可见供应方。聊天可能正常结束而任务仍未完成，所以验收还需核对工具事件。

## Consequences

已确认记忆带来源和召回预算，遗忘会保留旧对话。摘要中的文件改动来自原生文件工具。旧事件缺少有效退出证据时显示未验证。固定响应夹具验证协议与执行，真实模型验收记录抽样成绩。终端已提交回复和验收驱动的退出码分别计数。

## Verification

Windows 运行 `node apps/cli/tests/round-two-benchmark.mjs apps/cli/lib/bin.js mock`。通过 `DS_CLI_BENCH_SURFACE` 选择 `pwsh` 或 `bash`；真实模式使用显式提供的 `DEEPSEEK_API_KEY`。各题见[样本结果表](../../../../apps/cli/tests/fixtures/round-two-results.csv)。在 DeepSeek Flash 关闭思考的条件下，旧版和新版 headless 分别为 14/21 和 21/21。首次完整盲跑按终端已提交回复评分，PowerShell 为 21/21，Git Bash 为 20/21。一条 Git Bash 回答没有证实台账缺失。两种终端针对性复测共 9/9。安装包在三个入口的固定响应验收为 63/63。

同一批文件聚合中，原生路径用了 4 次请求、159770 输入字节，Code Mode 用了 2 次、84943 字节，保留两条来源并标出缺失文件。100 个工具的 headless 夹具中，首轮 schema 从 53394 字节降到 29533 字节。
