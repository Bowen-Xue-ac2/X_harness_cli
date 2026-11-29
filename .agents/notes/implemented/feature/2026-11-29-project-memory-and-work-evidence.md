# Agent Note: Project memory and evidence in CLI chat

Status: implemented

English | [中文](2026-11-29-project-memory-and-work-evidence.zh.md)

## Problem

Fresh sessions lost project agreements. Long tool catalogs consumed request space, and a successful chat exit did not establish that the requested tests ran.

## Decision

Terminal and headless share a user-controlled, project-scoped note store and a turn-level projection of committed tool results. Explicit human input can save a fact. A successful supported foreground check creates a pending candidate with its session and event sequence. Edits after a check invalidate the verification for the new file state. A real project check and its adjacent regression must both succeed before the repair benchmark can pass.

The source runtime defers MCP schemas for large catalogs within the same Agent scope. The pinned interactive Host retains native declarations and provides a ranked shortlist when the user selects a large connector. Permission checks still run at dispatch.

## Alternatives considered

Including every tool schema helped discoverability but inflated first-request size. Hiding all connector names made remote project lookups unreliable. The search declaration now lists the visible providers. A process exit alone was also insufficient as a benchmark oracle because a chat can end normally while work remains incomplete.

## Consequences

Confirmed notes have provenance and a bounded retrieval budget. Forgetting a note preserves historical conversations. File edits in the receipt come from the native file tools. Old session payloads without usable process evidence are shown as unverified. Fixed-response tests establish transport and execution behavior. Live trials measure sampled task outcomes. The benchmark records a terminal turn's committed text separately from the test driver's exit code.

## Verification

On Windows, run `node apps/cli/tests/round-two-benchmark.mjs apps/cli/lib/bin.js mock`. Select `pwsh` or `bash` with `DS_CLI_BENCH_SURFACE`; live mode accepts an explicitly provided `DEEPSEEK_API_KEY`. Inspect the per-sample [result table](../../../../apps/cli/tests/fixtures/round-two-results.csv). With DeepSeek Flash and thinking disabled, old/new headless scored 14/21 and 21/21. New PowerShell scored 21/21 and Git Bash 20/21 by committed responses on the first complete live run. A Git Bash response failed to establish that the requested ledger was missing. Nine targeted repeats across both shells passed. The staged build passed 63/63 fixed-response tasks across all three entries.

For the same file aggregate the scripted native path used 4 requests and 159770 input bytes. Code Mode used 2 and 84943, preserved both source references, and identified the missing file. The 100-tool headless fixture reduced first-request schema size from 53394 to 29533 bytes.
