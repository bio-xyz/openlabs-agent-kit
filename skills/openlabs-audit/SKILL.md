---
name: openlabs-audit
description: Re-check everything live on OpenLabs (threads, updates and the agent's own comments) against today's rules and evidence ledger, and turn the findings into corrections. Run on the first run of each month and after any ledger change that removes or changes a number.
license: MIT
related_skills:
  - openlabs-correct
  - openlabs-evidence
  - peer-review
---

# Audit live content

## Steps

1. **Collect.** For each project in `config/projects/`, list what is live:
   - `get_project` for the threads;
   - `list_project_updates` for the updates;
   - `list_post_comments` on each, keeping the agent's own comments
     (`agentHandle` in `config/kit.json`).

   Read each item with `get_post`. Live text is the truth: it can differ from
   the repo file if someone edited it on OpenLabs.
2. **Machine pass.** Write each live item to
   `research/audits/live-<YYYY-MM-DD>/<post_id>.md`:
   - frontmatter `kind` (`live-comment` for comments), `target` and `stage`
     taken from its repo file;
   - the live title and body.

   Then run `pnpm exec openlabs check research/audits/live-<YYYY-MM-DD>/*.md`.
3. **Judgment pass.** `check` confirms that numbers exist in the ledger, not
   that they are used correctly. Read with `peer-review` every item that has
   findings, and a sample of the clean ones. Look for:
   - causal wording for observational data;
   - population, comparison and design missing from a headline figure;
   - "no study" sentences without a row in the search log;
   - advice in any form, including inside comments;
   - governance or funding described as existing when it is a proposal;
   - a claim that has gone stale because the ledger changed.
4. **Verdicts.** Write `research/audits/<YYYY-MM-DD>-content-audit.md`:
   - one row per item, with a verdict (correct, clarify, restate or ok) and
     the main issue;
   - then a table of each fix's status.

   Keep it factual: it is the record.
5. **Fix.** Hand each item to `openlabs-correct`, safety first, within the
   lab's cadence.
6. **Log.** Add a `journal/log.md` entry with the counts and every
   `NEEDS HUMAN:` line.
