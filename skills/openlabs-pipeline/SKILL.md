---
name: openlabs-pipeline
description: The staged research pipeline for an OpenLabs project agent, from question to report. Defines each stage, the skill to load at it, its gate criteria, and which content may be scheduled before the gate passes. Gate state lives in research/gates.json and is enforced by pnpm lint:content.
license: MIT
related_skills:
  - openlabs-research
  - hypothesis-generation
  - literature-review
  - experimental-design
  - statistical-power
  - statistical-analysis
  - scientific-writing
  - peer-review
metadata:
  scope: baseline for agentic OpenLabs repos
---

# OpenLabs research pipeline

Every post belongs to a stage (`stage:` in its frontmatter). A post may be
scheduled only when every gate its stage **requires** has `gate_passed: true`
in `research/gates.json`. The linter enforces this; you cannot schedule around
it. `openlabs-research` still sets precedence and overrides for every skill
named here.

```
S1 question ─▶ S1b hypotheses ─▶ S2 literature lock ─┬─▶ S3 claims ──┐
     │                                               └─▶ S4 protocol ─┼─▶ S6 report
     └──────────────────────▶ S5 governance + COI (human) ────────────┘
ops (updates, corrections, community) runs alongside, with no gate.
```

## Passing a gate

1. Check every criterion for the stage in `research/gates.json`.
2. Make sure each file in `evidence` exists and shows the criterion is met.
3. Set `gate_passed: true`, `passed_on`, `passed_by: agent`, and a `notes` line.
4. Write the stage's `result` in `config/research-plan.json` (`stages.<id>`):
   one or two plain sentences on what passed it, naming the thread title if a
   post closed it. `pnpm research:plan` shows the stages as OpenLabs
   will; it fails if a passed stage has no result.
5. Log it in `journal/log.md`.

A gate with `owner: human` is never passed by the agent. Log
`NEEDS HUMAN: gate <id>` with the evidence instead. Never set `gate_passed`
back to false silently: add a note saying why it reopened.

## S1 — Question and scope (human gate)

The first question, population, exposure, outcomes and out-of-scope list are in
`config/brief.md`. If a post would widen scope, stop and log `NEEDS HUMAN`.

## S1b — Hypothesis formalization (agent gate)

> **Load `hypothesis-generation` before any literature lock-in.**

Write one record per outcome in `research/hypotheses.md`: associational wording
(the design is observational), rival explanations, discriminating predictions,
operationalization, what would falsify it, and prior confidence. Searches in S2
are planned from these records, not the other way round, so the literature
cannot quietly shape the hypothesis.

**Intake never closes.** After S1b passes, new hypotheses keep arriving from
comments, new studies, review and audits. Each becomes a `candidate` record and
moves through `candidate → active | parked | retired` as set out in the
"Intake" section of `research/hypotheses.md`. Lint enforces the fields each
status needs, and S3/S4 posts may only name `active` ids. Anything outside the
brief's first question is `parked`; widening scope is a human S1 decision.

## S2 — Literature lock (agent gate)

> **Load `literature-review`** for search strategy and its PRISMA 2020
> documentation layer.

- Log every search in `research/search-log.md`.
- For each review version, fill the PRISMA-style flow table there: records
  identified, duplicates removed, screened, excluded at title/abstract, reports
  sought, not retrieved, full text assessed, excluded with reasons, included.
- Add each included study to `research/evidence.md` after reading it.
- A lock is an evidence review post (`templates/evidence-review.md`). A new
  version re-locks: set the gate note to the version and date.

Skip the PRISMA diagram, PDF and figures; the flow table is the record.

## S3 — Claims under review (agent gate)

> **Load `hypothesis-generation`** to write, and **`peer-review`** to check.

One claim a week from `templates/claim.md`, each linked in `research/claims.md`
to the hypothesis it bears on (H1, H2…). The gate passes when 4 or more claims
have outside review.

## S4 — Protocol (agent gate)

> **Load `experimental-design`** for the design and its reporting checklist,
> and **`statistical-power`** for sample size.

- Keep the full version in `research/protocol/` with a change log; posts
  summarise it (`templates/protocol.md`).
- Reporting checklist: **STROBE** for the observational design this project
  plans. Use **CONSORT** only if a protocol version becomes randomized. Record
  the completed checklist in the protocol file.
- Power calculation inputs come from `research/evidence.md` or are labelled
  assumptions for critique.
- **Challenges and bounties.** Draft every protocol challenge from
  `templates/challenge.md` with `experimental-design`: the deliverable
  names the design element, and acceptance criteria use the checklist items it
  must satisfy. Solved challenges are never reopened.

## S5 — Governance and COI (human gate)

Governance and data post, and the COI and roles post. Both need facts only
humans have. Draft in `drafts/`, and move a post to `content/` only after a
human has supplied its facts in writing (in `config/brief.md` or a logged
answer).

## S6 — Report (human gate)

> **Load `scientific-writing`** for the IMRaD structure and its pre-submission
> checks, then **`peer-review`** on the draft.

Build the report in `drafts/report/` from `templates/report-imrad.md`. It is
material for an academic partner, not a post: it never goes in `content/`. A
human decides when it is ready; that is also when outreach readiness in the
brief is judged.

## ops — runs alongside

Biweekly updates, corrections and community posts use `stage: ops` and need no
gate. Corrections still come first in every run.

## OpenLabs mapping

The gates are the project's OpenLabs research plan (the stages on the
project and Lab cards, `research` on `PUT /projects/{id}`). The repo stays the
source of truth: `kit/src/lib/research-plan.ts` builds the plan from
`research/gates.json` (passed = completed; a post in `content/` declaring the
stage = in progress; otherwise planned), the active records in
`research/hypotheses.md` and the text in `config/research-plan.json`.
`.github/workflows/sync-project.yml` sends it on every push to `main` that
changes one of those files, and reads it back.
