# Agent Note: 终端默认持有 Host

Status: implemented

[English](2026-11-30-terminal-host-ownership.md) | 中文

## Problem

机器重启后，磁盘仍保留共享 Host 的启动记录。常规终端启动依赖该记录，需手动恢复才能继续。

## Decision

普通终端通过私有 IPC 管理官方 Host 子进程。Host 在独立的 SQLite 文件中持有该配置目录的写事务，操作系统在进程退出时释放锁。会话文件和运行所有权记录分别存放。共享 Host 通过 `--shared-host` 启用。`dsh host restart` 校验并替换当前共享实例，等待新实例就绪。

## Alternatives considered

为每次常规启动修复共享监督进程，可以保留终端间接续，同时会让普通启动继续依赖共享进程状态。

## Consequences

每个配置目录同时运行一个 Host。关闭终端会结束前台 Host 的工作。共享模式允许多个客户端接入，并由用户管理生命周期。

## Verification

[Host 生命周期验收](../../../../apps/cli/tests/terminal-host-lifecycle.e2e.ts)覆盖过期记录、并发启动、会话恢复、父进程异常退出及共享 Host 重启。
