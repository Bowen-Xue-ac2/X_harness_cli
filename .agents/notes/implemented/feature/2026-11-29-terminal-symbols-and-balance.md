# Agent Note: Terminal symbol menus and account balance

Status: implemented

English | [中文](2026-11-29-terminal-symbols-and-balance.zh.md)

## Problem

The terminal repeated command aliases and required a second menu to see skills. Session usage had no account balance.

## Decision

The composer shows commands under `/`, workspace and plugin references under `@`, and skills and connected MCP servers under `$`. A skill and a connector sharing a name keep distinct selections. The terminal Host resolves its official DeepSeek credential and queries the balance endpoint only when the user runs `/status`.

## Alternatives considered

Codex CLI 0.172.0 also exposes standalone skills through its general mention search. DSH gives those skills one menu as requested.

## Consequences

Account amounts preserve their reported currency and decimal precision. Custom endpoints, missing credentials and account service errors have explicit status text. Billing keys stay on the Host.

## Verification

[Terminal skill tests](../../../../apps/cli/tests/terminal-skills.e2e.ts) exercise both shells. [Balance tests](../../../../apps/cli/tests/terminal-balance.spec.ts) cover currency totals, zero credit, service errors and credential scope.
