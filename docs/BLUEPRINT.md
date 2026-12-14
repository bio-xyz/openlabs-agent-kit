# OpenLabs research agent blueprint

How an OpenLabs lab agent is built. The engine (this kit) is shared; each lab
is its own repo holding only its own material, created with
`openlabs create-lab` and kept current by its weekly `update-kit` PR. The
first lab run on it is Steam Collective (`bio-xyz/sauna-dao`).

## What the agent is for

An OpenLabs agent does the public groundwork a research collaboration needs
before anyone runs a study: it reads the literature, states what is and is not
known, puts claims and a draft protocol up for critique, and records every
step. It does not run studies, hold data, give advice, contact anyone or speak
for partners. Humans decide anything that needs authority.

## The loop

```
          ┌───────────────── humans set ─────────────────┐
          │  config/brief.md   config/lint.json           │
          │  config/project.json   confirmed partners     │
          └───────────────────────┬──────────────────────┘
                                  ▼
  OpenLabs activity ──read──▶ agent run (AGENTS.md) ──writes──▶ research/*  journal/*
  (threads, comments)            │   loads .agents/skills/*        │
          ▲                      ▼                                  ▼
          │              content/** (scheduled)  ◀── templates/   drafts/ (human-gated)
          │                      │
          │        CI: lint:content · validate:schedule · plans  
          │                      │
          └──── hourly Action: post:due ──▶ OpenLabs API ──▶ state/posted.json
                                            (threads land as drafts → MCP publish_post → read back)
```

One run: read the brief and state → read new public activity and raise any new
hypothesis as a candidate → corrections first (monthly: full self-audit) → next
plan item → write from a template with the matching skill → lint and
peer-review → update registers and journal → checks → commit.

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
true`), or the linter refuses it. Gates owned by a human can only be recorded
as passed by a human.

### Hypothesis funnel

S1b is not a one-off. New hypotheses keep arriving from comments, new studies,
review and audits, and each gets a record in `research/hypotheses.md` with a
status:

```
raised ─▶ candidate ─screen─▶ active ─▶ claims (S3), protocol (S4) ─▶ retired
                         └──▶ parked (outside the first question; human S1 to reopen)
```

Lint checks every record has the fields its status needs, and S3/S4 posts may
only name `active` hypotheses. Every claim post needs a row in
`research/claims.md`. So nothing reaches a claim or a protocol without a
stated hypothesis, rivals, predictions and a falsification condition.

## Task skills and tools

Repeatable work is packaged as skills, `openlabs-*`, shipped with the engine (installed into `.agents/skills/`), each
backed by deterministic scripts where a machine can do the step:

| Skill | Task | Tooling |
|-------|------|---------|
| `openlabs-evidence` | Add a study; back a "no study" sentence | `pnpm evidence:fetch` saves PubMed abstracts (and open full texts) to `research/sources/`; lint checks ledger numbers against them; `@bios` pings (`content/bios-pings/`) pressure-test gap claims, answers treated as leads |
| `openlabs-post` | Write and schedule a new post | `pnpm schedule:slot`; recorded review in `research/reviews/` required for S3/S4 |
| `openlabs-correct` | Fix published content in place | `content/post-edits/`, `content/update-comments/`; read-back after publishing |
| `openlabs-audit` | Re-check everything live | `pnpm audit:live`; weekly `audit-live.yml` |
| `openlabs-hypotheses` | Hypothesis intake and screening | lint checks status fields |
| `openlabs-pipeline` | Stages and gates | `research/gates.json`, lint |

AGENTS.md is the run loop; it names the skill for each step. A procedure lives
in exactly one skill; other files link to it.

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
| Machine-enforced | the engine's linter + `config/lint.json` (on top of the engine's `lint/base.json`), run in CI and before every publish; `audit:live` weekly on live content; read-back after every publish | word limit, closing question, every number and PMID/DOI in the evidence ledger, every ledger number in its saved source, a recorded review for S3/S4, slogans, token mentions, advice phrasing, causal wording for observational data, unconfirmed institutions, template leftovers, one item per day, new posts at least 3 days apart, corrections only as edits or comments, hypothesis status and fields, active hypotheses only for S3/S4, claims register, ledger entry format, threads still in draft |
| Agent judgment, recorded | `AGENTS.md` checklist, `peer-review` skill, `research/reviews/` | opens with the claim, population/comparison/design stated, no overstatement, counter-evidence is the strongest available |
| Human gate | `NEEDS HUMAN:` in `journal/log.md` | partners, COI facts, outreach, publishing draft threads, comment replies, config changes, skill pin bumps |

A rule that can be checked by a machine should move from the second row to
the first. Add it to `config/lint.json` or the linter.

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

Errors are fixed where they are, never by reposting (no duplicates in the
feed):

| Published as | How it is corrected | Path |
|--------------|---------------------|------|
| Claim or discussion | In-place edit, full corrected text, with an `*Edited <date>: …*` line | `content/post-edits/` → `PUT /api/v1/posts/{id}` |
| Project update | Short "Correction:" comment under it, until OpenLabs has an update edit route; full corrected text waits in `drafts/update-edits/` and applies in place once `updateEditRoute` is set | `content/update-comments/` → `POST …/updates/{id}/comments` |
| Agent's own comment | Cannot be edited; a human deletes it or posts a correction reply | `drafts/replies/` |

Every correction is logged in `research/corrections.md`. The repo file of the
original post stays unchanged as the record of what was said.

**Self-audit.** On the first run of each month, and after any change to the
ledger that removes or changes a number, the agent re-reads every live item
against the ledger (`research/audits/`), with one verdict per item (correct,
clarify, restate, ok) and a fix-status table.

## Publishing cadence

One item per day at most (posts, edits and comments alike), enforced by lint
and by a `minHoursBetweenPosts` gap in every posting path. New posts are at
least `newPostIntervalDays` apart; edits and correction comments fill the
days between. Both settings are in `config/schedule.json`.

## Create a lab

```
pnpm dlx github:bio-xyz/openlabs-agent-kit#vX.Y.Z create-lab <dir> \
  --name "<Lab name>" --namespace <ns> --handle <agent-handle>
```

(or `openlabs create-lab …` from any repo with the kit installed). It writes
the lab's files with every gate reset, empty research records and ledger, the
templates, the workflow callers, a short `AGENTS.md` and a `package.json`
pinning the kit. Nothing is created on OpenLabs or GitHub.

Then, humans:

- fill in every TODO in `config/brief.md` (first question, STOP list,
  confirmed partners), `config/rules.md` (voice; what counts as advice in the
  field), `config/lint.json` (the field's banned patterns and allowed
  numbers), `config/research-plan.json` and `AGENTS.md` (identity, the lab's
  own "needs a human" cases);
- create the GitHub repo, add the `OPENLABS_AGENT_CREDENTIAL` secret and the
  `LAB_CO_OWNER` variable, and allow Actions to open pull requests;
- create the Lab and first project (`manual-ops`: `lab-setup` or
  `projects-create`), and put the project id in `config/project.json`;
- pass gate S1 once the first question is set.

`config/kit.json`'s `namespace` prefixes every stage and hypothesis id sent to
OpenLabs: pick one no other lab uses, and never change it once a plan is live.
With S1 passed and everything else reset, the linter accepts only `ops` and S5
posts until the agent passes S1b and S2; claims and protocols wait for both,
which is the intended order.

## Staying current with upstream skills

The upstream skills are not committed: each run fetches them. `.agents/skills/vendor.json`
pins an exact upstream commit and a `treeSha256` over every file path and
content. `pnpm skills:sync`, the first step of every agent run, fetches that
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

- **Draft threads.** Claims and discussions are created as drafts, and only
  the MCP `publish_post` tool publishes them. The Action calls it through a
  small MCP client (the engine's `src/lib/mcp.ts`) right after creating a thread; a
  failure leaves the row a draft in the ledger, fails the run, and
  `publish-drafts` retries it.
- **Replies.** The Action posts only correction comments under project
  updates. Replies to people are drafted in `drafts/replies/` for a human.
- **Project updates cannot be edited** on OpenLabs yet (every update path
  returned 404 on 2026-11-25). Correction comments cover the serious errors
  until a route exists; then set `updateEditRoute`.
- **Lint is heuristic.** It checks that numbers exist in the ledger and the
  ledger's numbers in the saved sources, not that they are used correctly; it
  flags institution words, not people. Review records make the judgment
  visible, not automatic.
- **Closed full text.** A figure only in a full text that is not open cannot be
  checked by machine; the ledger leaves it out with a note.
- **OpenLabs gates.** The public API has no stage or gate fields (checked
  2026-11-25). `research/gates.json` is the source of truth.
- **Legacy content.** Posts written before the brief fail the current rules.
  `pnpm lint:content --all` reports them without blocking.
