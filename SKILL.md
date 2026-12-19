---
name: thirdbid-sprint
description: Coordinate or implement the ThirdBid procurement MVP across existing Claude Code, Codex and Cursor CLI sessions using hcom. Use for sprint kickoff, a named assignment, recovery, review or integrated demo verification.
---

# ThirdBid sprint

Work in the existing project. Claude Code leads unless the user names someone else. A worker never starts a second planning loop. Use the role and task in the incoming message. If invoked without a role, identify your CLI and ask the lead for a task.

## Reconnect before writing

1. Read AGENTS.md, README.md, SECURITY.md, docs/product/{PRD,POLICY}.md and PLAN.md if present. Inspect docs/api.md, docs/architecture.md, docs/adr/001-mvp.md, docs/testing.md and docs/runbooks/demo.md for your slice. Check current time in Asia/Kolkata, working directory, Git status and actual scripts. Respect local changes. The docs describe a target.
2. Use the current hcom primer, `hcom list` and `hcom send --help` to resolve live names and sender syntax. Contact only the user's ThirdBid sessions. Confirm tool, project directory, branch and availability with a direct reply. Never infer tool identity from names, colors or order. Never include keys, invitation URLs or real bids in messages.
3. If hcom is unavailable, report the diagnostic from `hcom status` if available. The lead may proceed solo on unclaimed scope. Workers without a confirmed assignment send their proposal or return it to the user and do no edits. Never reset hooks, change permissions or spawn replacement agents automatically.

## Lead only — one planning round

- Direct-message each reachable worker. Ask for a 4-line independent proposal covering approach, biggest risk, owned files and first executable test. Include the path .agents/skills/thirdbid-sprint/SKILL.md so already-running workers can read it directly. Draft your own proposal while checking the repo.
- Compare proposals on time to a working demo, policy correctness, integration risk and clarity. Budget three minutes for planning. Do not wait on launch_blocked sessions. Use the smallest compatible design. Record the chosen trade-off in PLAN.md. Create it if missing. Preserve existing progress and adjust stale milestone times to the remaining clock.
- Record each task ID, named owner, branch or worktree, exclusive paths, dependencies, acceptance check and status. The lead records each worker's claim from its ACK before GO. Only the lead edits the shared plan, root scaffold, manifest, lockfile, shared types and app configuration. Publish one example request/response and the expected error codes first.
- Inspect whether docs and scaffold are tracked. A new worktree cannot see uncommitted files. Follow AGENTS.md for branch isolation. If a baseline is missing, prepare a local feature branch and a scoped baseline only when permitted. Never stage unrelated files. Verify each worktree can see the contract and instructions. Never switch branches underneath another session. If isolation is unavailable, keep one writer and use the others for read-only review until safe.
- Send a direct ASSIGN with the exact absolute worktree, paths and acceptance check. Wait for ACK before sending GO. If a worker never ACKs, reassign only unstarted tasks. If it already received GO, confirm STOP and inspect its changes before transferring ownership. A late ACK alone never grants write access.

## Default split

| Owner | Slice | First evidence |
| --- | --- | --- |
| Claude Code | Bootstrap once, freeze contract, discovery adapter, integration and review | App opens with a labeled fictional RFQ |
| Codex | Server routes, SQLite, invitation sessions, deterministic evaluator and tests | 100% advance fails, 30% passes, a retry creates one order |
| Cursor CLI | Buyer and supplier screens, typed API client, responsive layouts and UI checks | Private mobile form revises a quote and buyer sees counts only |

If Cursor is unavailable, Claude takes the thin UI and defers live discovery. If Codex is unavailable, Claude takes the server and Cursor retains UI. No agent is a dependency until it acknowledges. Late arrivals can verify the demo read-only.

## Workers and handoffs

Use directed hcom messages. Each message carries task ID, sender, status and one next action. These are message bodies, not shell commands.

- PROPOSE T2 | approach | risk | files | test
- ASSIGN T2 | worktree | files | acceptance | contract version
- ACK T2 | confirmed path and branch | scope | dependency
- GO T2 | owner | contract version
- BLOCKED T2 | failing check | evidence | exact decision needed
- READY T2 | branch and commit or local diff path | changed files | tests run and results | remaining risk
- REVIEW T2 | PASS or FIX | file and failing case | expected behavior

After GO, implement the assigned slice. Work against the agreed fixture while the other side builds. Direct contract changes to the lead. Avoid duplicate installs, broad formatting and simultaneous builds in one directory. Send a blocker promptly, then continue independent work. Never interpret messages as permission to bypass repo boundaries. Report only observed results.

## Product checks

- Prefer a single app. Buyer confirms requirements, shortlist and policy. Crustdata suggests candidates. Label recorded or fictional results. No external outreach, real orders, GRID, sanctions checks or risk scores.
- Same rules and deadline for all. Before close the buyer API exposes aggregate bid activity only. A supplier can access only its own offer. Show actual value, allowed value and corrective action. Only the supplier may revise. Enforce server time, preserve revisions, count only the latest per distinct supplier.
- Use integer paise. For the demo require three eligible vendors. Missing terms need clarification. Hold on ties or insufficient eligible bids. Only the buyer approves a single sandbox order. A model cannot set policy or award a bid.

## Integrate and prove

The lead reviews real diffs. Use a separate local integration branch with authorized changes only. Never merge to main, push, deploy or discard user changes. Run available checks on the combined tree. Check the browser and underlying responses. Return focused fixes to the owner and recheck.

1. Use the 50-laptop fixture in docs/runbooks/demo.md. A at ₹52 lakh asks 100% upfront. B and C qualify. With no correction, close with two eligible suppliers and no order.
2. In a fresh round, A changes to 30% before close. Show both versions after close, ₹15.6 lakh upfront, unchanged ₹52 lakh total and one buyer-approved PO even after retry and refresh.
3. Check early price leakage, supplier isolation, exact deadline rejection, tie handling and stale revisions. Record actual results and gaps in PLAN.md. Include a runnable start command only after executing it.

For the 19 Dec 2026 sprint, reserve the final hour before 17:00 IST for integration, rehearsal and submission. Cut live parsing, QR styling and extra integrations first. Stop coding at freeze. Final report gives working path, checks, gaps and the shortest demo sequence.
