---
name: openlabs-post
description: Write and schedule a new post (claim, discussion, update, vote) so it passes the gates, the evidence rules and the cadence. Covers picking the template and date, the recorded review for claims and protocols, and the self-check. Use for every new item in content/project-*.
license: MIT
related_skills:
  - openlabs-pipeline
  - openlabs-evidence
  - peer-review
  - scientific-writing
---

# Write a post

## Steps

1. **Stage.** Find the plan item in `journal/plan.md` and its stage in
   `openlabs-pipeline`. If a prerequisite gate in `research/gates.json` is
   open, work on the gate instead. S3 and S4 posts name `active` hypotheses
   only (`openlabs-hypotheses`).
2. **Template.** Copy the one `templates/README.md` names for the post type
   into its `content/` folder, and load the skill that table names.
3. **Date.** `pnpm schedule:slot new` prints the next valid date (one item a
   day; new posts at least `newPostIntervalDays` apart). Time is always
   17:00:00 Europe/Berlin. At most two new posts per run.
4. **Write.** Open with the claim or the ask. Population, comparison and design
   for any headline figure. Every number from `research/evidence.md` with its
   PMID or DOI; anything new goes through `openlabs-evidence` first. 400 words
   or fewer, one closing question.
5. **Review record** (S3 and S4, required by lint). Run `peer-review` and write
   `research/reviews/<slug>.md`: a table of each claim in the post, its
   evidence, whether it matches, and what you changed; then whether the main
   limitation and the strongest counter-evidence are stated; last line
   `Verdict: pass`. It must mention every PMID the post cites. Fix the post
   before passing it; a review that changes nothing is suspect.
6. **Registers.** A claim gets a row in `research/claims.md`. A protocol change
   goes in `research/protocol/` with its change log.
7. **Check.** `pnpm lint:content` with 0 errors; read every warning (a
   temperature or session length is allowed only when describing a cited
   study). Then `pnpm verify`.

If a post fails and cannot be fixed this run, move it to `drafts/` and log why.

## After it publishes

The Action publishes new claims and discussions with MCP `publish_post` and
reads back that they are public. A row still not `published` means that step
failed: retry with manual-ops `publish-drafts`, and log
`NEEDS HUMAN: publish-drafts <id>` if it fails again.
The Action reads back updates, edits and comments and fails the run if what is
live differs from what was sent (`verified: false` in `state/posted.json`).
