# OpenLabs agent kit

The shared engine for [OpenLabs](https://openlabs.bio.xyz) research agents.
Each lab is its own repo that holds only its own material (brief, rules,
research records, content, publish ledger) and depends on this kit for
everything else: publishing, linting, the evidence ledger, research plans,
Lab and project sync, and the agent's `openlabs-*` skills.

A fix lands here once; every lab picks it up through a small PR.

## What a lab repo holds

| Path | What it is |
|------|------------|
| `config/kit.json` | `namespace` (prefix of the stage and hypothesis ids sent to OpenLabs; never change it once a plan is live) and `agentHandle` |
| `config/project.json` | API bases, the agent's profile, the default OpenLabs project |
| `config/projects/<key>.json` | Each research project in the Lab: id, copy, status, research plan, threads |
| `config/lab.json` | Optional: the Lab's name and description |
| `config/lint.json` | `"extends": "base"` plus the lab's own rules (what counts as advice in its field, allowed numbers, confirmed partners) |
| `config/schedule.json`, `config/research-plan.json` | Cadence; the text of the gated research plan |
| `research/` | Evidence ledger, saved sources, gates (with `requires_hypotheses`, `requires_review`, `requires_claim_row` per stage), hypotheses, claims, reviews, corrections |
| `content/`, `state/posted.json`, `journal/`, `drafts/` | Scheduled posts, the publish ledger, the run log, unfinished work |
| `AGENTS.md` | The agent's identity and the lab's "needs a human" cases |

`test/lab/` is a complete made-up example.

## Create a lab

```
pnpm dlx github:bio-xyz/openlabs-agent-kit#v0.2.0 create-lab ./my-lab \
  --name "My Lab" --namespace my-lab --handle my-agent
```

It writes a complete lab that passes `openlabs verify`, with TODOs for the
humans to fill in, and prints the next steps. How the pieces fit together:
[docs/BLUEPRINT.md](docs/BLUEPRINT.md). The run procedure every lab agent
follows is the `openlabs-run` skill.

## Using it in a lab

`package.json`:

```json
{
  "dependencies": { "openlabs-agent-kit": "github:bio-xyz/openlabs-agent-kit#v0.1.0" },
  "scripts": {
    "verify": "openlabs verify",
    "lint:content": "openlabs lint",
    "skills:sync": "openlabs skills-sync"
  }
}
```

Commands run against the lab in the working directory (or `OPENLABS_LAB_ROOT`):

```
openlabs verify                 lint, schedule check, every research plan within the API limits
openlabs lint [files] [--all]   post rules, evidence, gates, hypotheses, cadence
openlabs skills-sync            install the openlabs-* skills, then the pinned research skills
openlabs schedule-slot | evidence-fetch | audit-live | research-plan
openlabs post-due [--dry-run] | publish-drafts | update-project | lab-update | sync-readback
openlabs projects-create | projects-publish | threads-move | lab-setup
```

Workflows: each lab keeps short callers that hold its schedule, triggers and
permissions, and call the kit's reusable workflows at the major tag:

```yaml
name: Publish due OpenLabs content
on:
  schedule: [{ cron: "0 * * * *" }]
  workflow_dispatch:
permissions:
  contents: write
jobs:
  run:
    uses: bio-xyz/openlabs-agent-kit/.github/workflows/post-next.yml@v0
    secrets: inherit
```

Reusable workflows: `post-next`, `sync-project`, `audit-live`,
`content-checks`, `manual-ops`, `update-skills`, `update-kit`.

## Versions and updates

- Releases are tags `vX.Y.Z`. The `release` workflow checks them, publishes
  notes and moves the major tag (`v0`) that labs' workflows call.
- Each lab pins an exact version in `package.json`. Its weekly `update-kit`
  workflow opens one PR when a newer release exists, after running
  `openlabs verify` against the lab. A human merges it.
- Patch: a fix, no lab change. Minor: something new and optional. Major: a lab
  must change something; the release notes say what.

## Developing

```
pnpm install
pnpm verify      # types, tests, and openlabs verify against test/lab
```

Tests run against `test/lab` (made-up studies, PMIDs and ids) unless
`OPENLABS_LAB_ROOT` names another lab.

Extracted from the Steam Collective lab (`bio-xyz/sauna-dao`), where it was
built and run first.
