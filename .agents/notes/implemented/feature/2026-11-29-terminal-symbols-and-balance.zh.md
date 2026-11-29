# Agent Note: 终端符号菜单与账户余额

Status: implemented

[English](2026-11-29-terminal-symbols-and-balance.md) | 中文

## Problem

命令别名重复出现，技能要经过二级菜单才能选择。会话用量也没有显示账户余额。

## Decision

`/` 选择命令，`@` 引用工作区内容、会话和插件，`$` 调用技能和已连接的 MCP 服务。同名技能和连接器分别绑定到各自的来源。只有执行 `/status` 时，Host 才解析 DeepSeek 官方接口对应的凭据并查询余额。

## Alternatives considered

Codex CLI 0.172.0 的通用提及菜单也能找到独立技能。按本机的去重要求，DSH 把技能统一放在 `$`。

## Consequences

余额保留原币种与小数精度。自定义接口、缺少密钥和余额服务异常各有状态提示，凭据只在 Host 内使用。

## Verification

[终端技能测试](../../../../apps/cli/tests/terminal-skills.e2e.ts)覆盖两种 shell。[余额测试](../../../../apps/cli/tests/terminal-balance.spec.ts)覆盖多币种、零余额、查询失败和凭据作用域。
