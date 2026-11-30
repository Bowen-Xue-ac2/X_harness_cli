# Agent Note: Terminal-owned Host by default

Status: implemented

English | [中文](2026-11-30-terminal-host-ownership.zh.md)

## Problem

A reboot left shared Host metadata on disk. Ordinary terminal launches depended on that metadata and failed until someone ran recovery.

## Decision

A normal terminal owns an official Host child over private IPC. The Host holds a SQLite write transaction in a dedicated ownership file for the profile until it exits. The kernel releases the lock when the child exits. The session files and their directory stay separate from ownership metadata. A shared Host still requires `--shared-host`. The `dsh host restart` command replaces an authenticated shared generation and waits for readiness.

## Alternatives considered

Repairing the shared supervisor for every ordinary startup would retain handoff between terminals and leave routine launch coupled to shared process state.

## Consequences

Each profile supports one Host at a time. Closing a terminal ends work owned by its foreground Host. Shared mode supports additional clients and requires explicit lifecycle management.

## Verification

[Host lifecycle acceptance](../../../../apps/cli/tests/terminal-host-lifecycle.e2e.ts) exercises stale metadata, concurrent starts, session resume, abrupt parent exit and a shared restart.
