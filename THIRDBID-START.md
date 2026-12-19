# Start ThirdBid

Extract the archive at the project root next to AGENTS.md. Keep the hidden directories. This pack adds instructions only. It does not install tools, alter hooks or launch agents.

## In an ordinary terminal

Run `hcom list` and `hcom status`. Confirm which sessions belong to this project. A blocked session needs a successful reply before assignment. If Cursor is absent and its CLI is installed, the documented launch command is `hcom cursor-agent`. Avoid launching duplicates. Inspect any hook errors in the affected session with its own diagnostics.

## Paste into Claude Code once

> Read .agents/skills/thirdbid-sprint/SKILL.md and act as lead. Use hcom to collect one independent proposal each from the existing ThirdBid Codex and Cursor workers. Create or update PLAN.md, assign exclusive tasks, build your own slice and integrate the results. Start with available workers. Verify the hold and successful order flows before reporting. Respect the 5 PM IST freeze.

Alternatively invoke `/thirdbid-lead` if listed. The direct file prompt also works in sessions opened before extraction.

## Only if a worker needs a manual prompt

> Read .agents/skills/thirdbid-sprint/SKILL.md as a worker. Identify your CLI, project path and branch to the confirmed ThirdBid lead via hcom. Send one proposal and wait for your specific GO before edits. Resume any assignment already received.

Codex can use `$thirdbid-sprint`. Cursor can read the same project file directly. The .grok entry is for a CLI using Grok skill discovery. Do not run an additional worker if one is already active.

## Files

- .agents/skills/thirdbid-sprint/SKILL.md is the one shared workflow. Edit this file for team changes.
- .claude/skills/thirdbid-lead/SKILL.md loads it as lead.
- .grok/skills/thirdbid-ui/SKILL.md loads it as UI worker on Grok CLI.

Keep the original project docs. No extra orchestration framework is required.
