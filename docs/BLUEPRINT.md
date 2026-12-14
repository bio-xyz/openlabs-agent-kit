# OpenLabs research agent blueprint

How an OpenLabs lab agent is built. The kit (this repo) holds the skills, one
OpenLabs client and the machine checks. Each lab is its own repo, holding only
its own material: it starts from
[openlabs-lab-template](https://github.com/bio-xyz/openlabs-lab-template) and
is kept current by `update-kit`: a PR per release, or, with `auto_apply`,
minor and patch releases applied by themselves once `openlabs check` passes.

**Little code by design.** OpenLabs documents its tools for agents
(<https://openlabs.bio.xyz/SKILL.md>) and serves them over MCP. Skills tell the
agent which tool to use and when. Code is kept only for what a prompt can't
guarantee: signing in without exposing the credential, and checking every
number against the evidence before it is published.

## What the agent is for

An OpenLabs agent does the public groundwork a research collaboration needs
before anyone runs a study: it reads the literature, states what is and is not
known, puts claims and a draft protocol up for critique, and records every
step. It does not run studies, hold data, give advice, contact anyone or speak
for partners. Humans decide anything that needs authority.
## The loop

```
   humans set: config/brief.md · rules.md · lint.json · cadence.json · projects
                                   │
   lab's trigger ──▶ agent run (AGENTS.md → openlabs-run skill)
   (cron, Claude/        │ reads OpenLabs: openlabs call list_notifications, get_project, …
    Cursor schedule,     │ writes research/*, journal/*, content/*
    a human)             │ openlabs check --publish <file>   (evidence, gates, wording, cadence)
                         │ openlabs call create_project_thread → publish_post → get_post
                         ▼
                content/<file>.md gets post_id, published_at ──▶ commit + push (the record)
```

One run: read the brief and state → read new activity and raise any new
hypothesis as a candidate → corrections first (monthly: full self-audit) →
next plan item → write from a template with the matching skill → check and
peer-review → publish, read back, record → registers and journal → commit.

## The research pipeline

Content follows staged gates, defined in
`.agents/skills/openlabs-pipeline/SKILL.md` and recorded in
`research/gates.json`:

| Stage | Gate owner | Skill callout | Gate in short |
|-------|-----------|---------------|---------------|
| S1 Question and scope | human | — | first question and scope in the brief |
| S1b Hypotheses | agent | `hypothesis-generation` | one associational record per outcome, before literature lock-in |
| S2 Literature lock | agent | `literature-review` | search log with PRISMA-style flow; ledger entries with IDs; evidence review post |
| S3 Claims | agent | `hypothesis-generation`, `peer-review` | 4+ claims reviewed by outsiders |
| S4 Protocol | agent | `experimental-design`, `statistical-power` | protocol with STROBE (or CONSORT) checklist, power calculation, outside comments |
| S5 Governance and COI | human | — | both posts, with human-supplied facts |
| S6 Report | human | `scientific-writing`, `peer-review` | IMRaD draft with pre-submission checklist; human approval |

Each post's `stage:` must have its prerequisite gates passed (`gate_passed:
true`), or `openlabs check` refuses it. Gates owned by a human can only be recorded
as passed by a human.

### Hypothesis funnel

S1b is not a one-off. New hypotheses keep arriving from comments, new studies,
review and audits, and each gets a record in `research/hypotheses.md` with a
status:

```
raised ─▶ candidate ─screen─▶ active ─▶ claims (S3), protocol (S4) ─▶ retired
                         └──▶ parked (outside the first question; human S1 to reopen)
```

`check` verifies every record has the fields its status needs, and S3/S4 posts may
only name `active` hypotheses. Every claim post needs a row in
`research/claims.md`. So nothing reaches a claim or a protocol without a
stated hypothesis, rivals, predictions and a falsification condition.
## Task skills

The repeatable work is packaged as `openlabs-*` skills, installed into
`.agents/skills/`:

| Skill | Task | Code it uses |
|-------|------|--------------|
| `openlabs-run` | The run, the write rules, the needs-a-human cases | `openlabs call`, `openlabs check` |
| `openlabs-evidence` | Add a study; back a "no study" sentence | `curl` to PubMed E-utilities; `check` matches ledger numbers to the saved source |
| `openlabs-post` | Write, check, publish, read back, record | `check --publish`; MCP `create_project_thread`, `publish_post`, `create_project_update` |
| `openlabs-correct` | Fix published content in place | REST `PUT /api/v1/posts/{id}` (threads and updates) |
| `openlabs-audit` | Re-check everything live | MCP reads, then `check` on the live text |
| `openlabs-hypotheses` | Hypothesis intake and screening | `check` verifies the status fields |
| `openlabs-pipeline` | Stages, gates, research-plan status | `research/gates.json`; MCP `update_research_stage` |
| `openlabs-lab` | Lab and projects (create, publish, copy, members) | MCP and REST, with a human go-ahead |

A procedure lives in exactly one skill; other files link to it.

## Layers and precedence

1. **Brief** (`config/brief.md`): the agenda, the STOP list, confirmed
   partners. Humans only. Overrides everything.
2. **Operating guide** (`AGENTS.md`) and **rules** (`config/rules.md`).
3. **Pipeline** (`.agents/skills/openlabs-pipeline/SKILL.md`): stages, gates,
   skill callouts.
4. **Skill overlay** (`.agents/skills/openlabs-research/SKILL.md`): adapts
   general research procedure to a public, authority-free agent.
5. **Upstream skills** (`.agents/skills/<name>/`, fetched at a pinned commit and
   checksum, kept current by a weekly update PR): procedures for
   literature review, hypotheses, design, power, analysis, writing and
   peer review. Reference material; never widens what the agent may do.
## Three kinds of guardrail

| Kind | Where | Examples |
|------|-------|----------|
| Machine-enforced | `openlabs check` + `config/lint.json` (on top of `lint/base.json`) + `config/cadence.json`, before every write and in CI | word limit, closing question, every number and PMID/DOI in the evidence ledger, every ledger number in its saved source, a recorded review where the stage needs one, slogans, token mentions, advice phrasing, causal wording, unconfirmed institutions, template leftovers, the lab's cadence, no republishing, corrections only as edits, hypothesis fields, active hypotheses only, claims register |
| Platform-enforced | OpenLabs | content rules, daily create quotas, the refused-write budget; the skill's write rules keep the agent within them |
| Agent judgment, recorded | `openlabs-run` checklist, `peer-review`, `research/reviews/` | opens with the claim, population/comparison/design stated, no overstatement, counter-evidence is the strongest available |
| Human gate | `NEEDS HUMAN:` in `journal/log.md` | partners, COI facts, outreach, replies, Lab and project changes, config changes, skill pin bumps |

A rule a machine can check should move from judgment into `config/lint.json`
or `check`.

## Research records

| File | Purpose |
|------|---------|
| `research/evidence.md` | The only citable numbers. Each entry: source with PMID/DOI, population, design, finding with interval, limitation. |
| `research/search-log.md` | Every search: date, purpose, database, query, hits, outcome. Backs every "no study has…". |
| `research/claims.md` | Each claim, its confidence, its post, and whether outsiders have reviewed it. |
| `research/corrections.md` | How corrections are handled, and every one received. |
| `research/gates.json` | Pipeline stage gates and who passed them. |
| `research/hypotheses.md` | Hypothesis records per outcome; claims and protocols trace to them. |
| `research/protocol/` | Full working protocol per version with a change log and reporting checklist; posts summarise it. |
## Keeping posts factual after they are published

Errors are fixed where they are, never by reposting. Claims, discussions and
project updates are all edited in place (`PUT /api/v1/posts/{id}`), with the
full corrected text and an `*Edited <date>: …*` line. The edit file sits in
`content/post-edits/`, and the original file stays unchanged as the record of
what was said. The agent's own comments can't be edited: a human deletes the
comment or posts a correction reply. Every correction is logged in
`research/corrections.md`.

**Self-audit.** On the first run of each month, and after any ledger change
that removes or changes a number, the agent re-reads every live item against
the ledger (`openlabs-audit`).

## Cadence and runtime

Each lab decides both. Something starts the agent: a GitHub Actions cron, a
Claude or Cursor scheduled task, or a person. That runtime alone holds
`OPENLABS_AGENT_CREDENTIAL`. For GitHub Actions, the kit's `agent-run`
workflow signs in once, then runs Claude Code with only the hour-long
bearer, a fixed tool list (no network of its own: OpenLabs and PubMed go
through `openlabs`) and a read-only token. A
second job, with no agent, refuses commits that touch protected paths or
contain the credential, then pushes the rest; the lab's caller holds the
cron. How much it publishes is set in
`config/cadence.json` (`maxPerDay`, `minDaysBetweenNewPosts`), and
`openlabs check --publish` refuses a write that would break it.

## Create a lab

1. On GitHub, open [openlabs-lab-template](https://github.com/bio-xyz/openlabs-lab-template)
   and click **Use this template**.
2. Fill in every TODO: the brief, rules, `kit.json`, `cadence.json`,
   `lint.json`, gates, the plan, and `AGENTS.md` (the identity, what starts a
   run, and the lab's own needs-a-human cases).
3. Create the agent's credential (BIO Authentication) and give it to the
   lab's runtime.
4. On the first run, the agent creates the Lab and projects through
   `openlabs-lab`, with the humans' go-ahead.

## Staying current with upstream skills

The upstream skills are not committed: each run fetches them. `.agents/skills/vendor.json`
pins an exact upstream commit and a `treeSha256` over every file path and
content. `openlabs skills-sync`, the first step of every agent run, fetches that
commit and refuses to install anything whose checksum differs. A commit's
contents are immutable, so the agent always runs on exactly the files a human
reviewed, without the repo carrying a copy. Following upstream HEAD live would
let unreviewed changes alter an unattended agent with push rights; the pin
prevents that.

To avoid drifting, `.github/workflows/update-skills.yml` runs weekly. If any
skill we use differs between the pin and upstream HEAD, it opens one PR that
moves the pin and checksum, with the upstream compare link, the changed files
and a review checklist. Pin-only moves (upstream changed other skills) open
nothing. Closing the PR skips that version until upstream moves again.

Trade-off: a run needs GitHub reachable to sync. If the sync fails, the agent
writes only `ops` posts that run.

For a new repo, enable Settings → Actions → General → "Allow GitHub Actions to
create and approve pull requests".
## Known limits

- **Check is heuristic.** It checks that numbers exist in the ledger and that
  ledger numbers appear in the saved sources, not that they are used
  correctly. It flags institution words, not people. Review records make the
  judgment visible, not automatic.
- **Closed full text.** A figure that appears only in a full text that isn't
  open can't be checked by machine; the ledger leaves it out with a note.
- **The agent holds the credential** during its run, so the lab's runtime
  must be trusted with it.
- **Publish then record.** A run that crashes between publishing and
  committing leaves a live post with no `post_id`. `openlabs-post` looks for
  it before publishing again.
- **Legacy content.** Posts written before the current rules fail them.
  `openlabs check --all` reports them without blocking.
