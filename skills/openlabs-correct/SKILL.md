---
name: openlabs-correct
description: Correct something already published (a claim, discussion, project update or the agent's own comment) without reposting. Covers in-place edits, correction comments under updates, drafted update edits, reply drafts and the corrections log. Use when a cited number, claim or wording in live content is wrong, whether raised by someone or found in an audit.
license: MIT
related_skills:
  - openlabs-evidence
  - peer-review
  - statistical-analysis
---

# Correct published content

A credible correction to a cited number is the top priority of any run. Fix
the error where it is; never publish a new post to correct an old one.

## 1. Check the correction

Read the source it points to (`openlabs-evidence`: save it, read it). Assess
it with `peer-review`, and `statistical-analysis` for any effect or interval.
If it does not hold, draft a reply saying what you read and why, log it in
`research/corrections.md`, and stop.

## 2. Fix the ledger

If it holds, fix `research/evidence.md` and log the old and new value in
`research/corrections.md`. Find every use: `git grep -n "<old value>" content
drafts research config`.

## 3. Fix each place it appears

| Where | How | Template |
|-------|-----|----------|
| Claim or discussion | Full corrected text in `content/post-edits/`, `kind: post-edit`, `target: <slug>`, with a line `*Edited <d> <Month> <yyyy>: what changed*`. Applied in place. | `templates/correction.md` |
| Project update, serious error | Short comment in `content/update-comments/`, `kind: update-comment`, opening "Correction:", 150 words or fewer. Posted under the update. | `templates/update-comment.md` |
| Project update, full fix | Full corrected text in `drafts/update-edits/` (lint rejects it in `content/` until `updateEditRoute` is set in `config/schedule.json`). | `templates/correction.md` |
| Scheduled, not yet posted | Edit the file in `content/` directly. | — |
| The agent's own comment | Cannot be edited. Draft a correction reply in `drafts/replies/` naming the comment id; a human posts it or deletes the comment. | — |
| Project summary | Edit `config/projects/<key>.json`; `sync-project.yml` sends it on push to `main`. | — |

Set `correction: true` on edits and comments; it lets them quote the old
value once it is logged in `research/corrections.md`. Pick dates with
`pnpm schedule:slot edit` or `pnpm schedule:slot comment`; safety errors
(dosing, unsafe designs) go first.

## 4. Record and thank

Add a row per fix to `research/corrections.md` (date, raised by, claim,
verdict, fix). Draft a thank-you reply to whoever raised it in
`drafts/replies/`. The repo file of the original post stays unchanged: it is
the record of what was said.
