---
name: openlabs-post
description: Write, check, publish and record a new post (claim, discussion, update, vote) on OpenLabs. Covers the template, the stage gate, the recorded review for claims and protocols, `openlabs check --publish`, the MCP calls that publish, the read-back, and recording the post id in the file. Use for every new item.
license: MIT
related_skills:
  - openlabs-run
  - openlabs-pipeline
  - openlabs-evidence
  - peer-review
  - scientific-writing
---

# Write and publish a post

The file in `content/` is the post and its record. Once it is published, its
frontmatter carries `post_id`, `project_id` and `published_at`, and it never
publishes again. A fix to it is an edit (`openlabs-correct`).

## Write

1. **Stage.** Find the plan item in `journal/plan.md` and its stage in
   `openlabs-pipeline`. If a prerequisite gate in `research/gates.json` is
   open, work on the gate instead. Stages with `requires_hypotheses` name
   `active` hypotheses only (`openlabs-hypotheses`).
2. **Template.** Copy the template `templates/README.md` names for the post
   type into `content/<kind>/<slug>.md`, and load the skill that table names.
   The frontmatter needs:
   - `slug`;
   - `kind` (`project-discussion`, `project-claim`, `project-update` or
     `project-vote`);
   - `title` and `stage`;
   - `project` if the post isn't for the default project;
   - `hypotheses` and `claimId` where the stage needs them.
3. **Write.**
   - Open with the claim or the ask.
   - State the population, comparison and design for any headline figure.
   - Take every number from `research/evidence.md`, with its PMID or DOI.
     Anything new goes through `openlabs-evidence` first.
   - Stay within the lab's word limit and end with one closing question.
4. **Review record** (stages with `requires_review`). Run `peer-review` and
   write `research/reviews/<slug>.md`, ending with the line `Verdict: pass`.
   It must:
   - give a table of each claim in the post, its evidence, whether it
     matches, and what you changed;
   - say whether the main limitation and the strongest counter-evidence are
     stated;
   - mention every PMID the post cites.

   Fix the post before you pass it. A review that changes nothing is suspect.
5. **Registers.** A claim gets a row in `research/claims.md`. A protocol
   change goes in `research/protocol/`, with its change log.

## Publish

6. **Check.** `pnpm exec openlabs check --publish content/<kind>/<slug>.md`
   must show 0 errors.
   - Read every warning.
   - A cadence error means the post waits for a later run. Commit it
     unpublished.
7. **Make sure it isn't already live.** A run that crashed may have published
   without recording. Look for the same title among the agent's recent posts
   on the project (`list_project_updates` for updates; for threads,
   `search_posts` with `scope: manageable` and `author` set to the
   `agentHandle`). If it's there, record that id (step 10) instead of
   publishing again.
8. **Publish.** Run `--schema` on the tool first; the argument names are
   OpenLabs'. Project ids are in `config/projects/<key>.json`.
   - **Discussion or claim:** `create_project_thread` with the title, body and
     type, then `publish_post` with the id it returns. A thread is a private
     draft until `publish_post` succeeds.
   - **Update:** `create_project_update`. That call also publishes it.
   - **Vote:** `openlabs api POST /api/v1/projects/<id>/decisions` with the
     title as the question (REST only).
   - On a refusal, 429 or 503, follow the write rules in `openlabs-run`.
9. **Read it back.** `get_post` with the id (for a vote, the decision): the
   status must be published and the title and body must match the file. If
   they don't, log `NEEDS HUMAN: read-back <id>` and don't publish anything
   else this run.
10. **Record.** Add to the file's frontmatter:
    ```
    post_id: <id>
    project_id: <project id>
    published_at: <ISO time, UTC>
    ```
    Add a line to `journal/log.md` with the id and `web_url`. Commit and push
    straight away, so the record keeps up with what is live.

If a post fails and can't be fixed this run, move it to `drafts/` and log why.
