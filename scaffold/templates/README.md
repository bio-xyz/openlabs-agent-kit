# Post templates

Copy a template into the right `content/` folder, fill every `<…>`, delete the
guidance comments, and run `pnpm lint:content`. Templates live outside
`content/` so they never publish.

| Template | Folder | Kind | Stage | Skill to load |
|----------|--------|------|-------|---------------|
| `claim.md` | `content/project-claims/` | project-claim | S3 | `hypothesis-generation` |
| `evidence-review.md` | `content/project-discussions/` | project-discussion | S2 | `literature-review` |
| `protocol.md` | `content/project-discussions/` | project-discussion | S4 | `experimental-design`, `statistical-power` |
| `biweekly-update.md` | `content/project-updates/` | project-update | ops | `scientific-writing` |
| `correction.md` | `content/post-edits/` | post-edit | ops | `peer-review` |
| `update-comment.md` | `content/update-comments/` | update-comment | ops | `peer-review` |
| `community.md` | `content/project-discussions/` | project-discussion | ops | none |
| `report-imrad.md` | `drafts/report/` | not a post | S6 | `scientific-writing`, `peer-review` |

Challenges are created on OpenLabs, not from this repo; draft them with
`challenge.md` in `drafts/` for a human to post.

Every post carries `stage:` (see `.agents/skills/openlabs-pipeline/SKILL.md`).
S3 and S4 posts also carry `hypotheses:` with `active` ids from
`research/hypotheses.md`.
The linter refuses a post whose stage's prerequisite gates have not passed.
