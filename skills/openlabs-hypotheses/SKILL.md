---
name: openlabs-hypotheses
description: Raise, screen, activate, park and retire hypotheses in research/hypotheses.md, so that claims and protocols only build on fully specified, in-scope hypotheses. Use when activity, a new study, a review or an audit raises a new question, rival explanation or prediction, and to screen open candidates each run.
license: MIT
related_skills:
  - openlabs-pipeline
  - hypothesis-generation
  - openlabs-evidence
---

# Hypothesis intake

Statuses and the fields each needs are in the table at the top of
`research/hypotheses.md`; `pnpm lint:content` enforces them, and S3/S4 posts
may only name `active` ids.

## Steps

1. **Raise.** Add a `## H<n> — <topic>` record with `Status. candidate`, its
   `Source` (post, comment id, PMID or audit) and a one-line `Scope` check
   against `config/brief.md`'s first question. Log it in `journal/log.md`.
2. **Screen** in the run after it is raised, with `hypothesis-generation`:
   - outside the first question → `parked`, with the `Reason`; widening scope
     is a human S1 decision (`NEEDS HUMAN: gate S1`);
   - a duplicate or a modifier of an active record → `retired` with
     "merged into H<n>", and the point added to that record;
   - in scope and distinct → step 3.
3. **Activate.** Fill every active field: associational wording (the design is
   observational), why plausible, rival explanations, discriminating
   predictions, operationalization, what would falsify it, prior confidence.
   Every cited study goes through `openlabs-evidence` first. Then set
   `active`. Plan new searches from the record, not the other way round.
4. **Test.** Claims (S3) and protocol versions (S4) name active ids in
   `hypotheses:`; updates may name the ids they moved.
5. **Retire.** Never delete a record. Set `retired` with the reason and date,
   and update `research/claims.md` if a claim's confidence moves.

Screening is record-keeping. Choosing which active hypothesis the project
pursues first is the community's call: present the options and ask.
