---
name: openlabs-audit
description: Re-check everything live on OpenLabs (threads, updates and the agent's own comments) against today's rules and evidence ledger, and turn the findings into corrections. Run on the first run of each month, after any ledger change that removes or changes a number, and when the weekly audit-live workflow fails.
license: MIT
related_skills:
  - openlabs-correct
  - openlabs-evidence
  - peer-review
---

# Audit live content

## Steps

1. **Machine pass.** `pnpm audit:live --out research/audits/live-<YYYY-MM-DD>.md`.
   It lints every live thread, update and agent comment, and marks each item
   ok, covered (a correction is applied, scheduled or drafted), check
   (warnings only) or NEEDS FIX. It exits 1 if anything needs a fix.
2. **Judgment pass.** Lint checks that numbers exist in the ledger, not that
   they are used correctly. For each item that is not ok, and for a sample of
   the ok ones, read the live text against its sources with `peer-review`:
   - causal wording for observational data;
   - population, comparison and design missing from a headline figure;
   - "no study" sentences without a search-log row;
   - advice in any form, including inside comments;
   - governance or funding described as existing when it is a proposal;
   - a claim that has gone stale because the ledger changed.
3. **Verdicts.** Write `research/audits/<YYYY-MM-DD>-content-audit.md`: one row
   per item with a verdict (correct, clarify, restate, ok) and the main issue,
   then a fix-status table. Keep it factual; it is the record.
4. **Fix.** Hand each item to `openlabs-correct`, safety first.
5. **Log.** A `journal/log.md` entry with counts and every `NEEDS HUMAN:` line
   (reply posts, profile, update edit route).

The weekly workflow (`.github/workflows/audit-live.yml`) runs step 1 only and
fails when something needs a fix; that run is a signal to do this skill.
