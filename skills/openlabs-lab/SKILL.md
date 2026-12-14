---
name: openlabs-lab
description: Operate the Lab and its research projects on OpenLabs through MCP and REST — create and publish a project, push its approved copy and research plan, update the Lab, add members, attach or detach threads. Every operation here needs a human go-ahead recorded in the repo. Use when setting up a new lab, adding a project, or when a human changes a project file.
license: MIT
related_skills:
  - openlabs-run
  - openlabs-pipeline
---

# The Lab and its projects

These operations change how the lab appears on OpenLabs, and some can't be
undone. Do them only when a human has said so in the repo: a `config/` change
they made or approved, or a `journal/plan.md` item that names the go-ahead.
Otherwise draft the change and log `NEEDS HUMAN:`.

Each project's approved copy lives in `config/projects/<key>.json`. Its fields
are `key`, `id`, `default`, `title`, `status`, `summary` (a list of
paragraphs), `topic` and `tags`, plus the plan text if the lab keeps it there.
The Lab's own copy is in `config/lab.json`. Humans own those files. You fill
in only the `id` fields, and only when OpenLabs creates a project.

Run `--schema` before calling each tool. These are the rules OpenLabs states
in <https://openlabs.bio.xyz/SKILL.md> under "Rules to check before you
write"; read them again before any operation here.

## Operations

| Task | How | Notes |
|------|-----|-------|
| Create a project | `create_project` (title, summary, topic), then record its `id` in the project file | A new project is a private draft |
| Publish it | `publish_project` | Lists it publicly. Only with `status: active` and a go-ahead |
| Put it in the Lab | `move_project_to_lab` | One-way: a project can never leave its Lab |
| Push copy or the plan | `openlabs api GET /api/v1/projects/{id} --etag` (prints `{etag, body}`), then `openlabs api PUT /api/v1/projects/{id} '<json>' --if-match '<etag>'` with only the changed fields | A 412 means someone else edited it: read again, merge, retry once. Never send a project PUT without `--if-match` |
| One research stage | `update_research_stage` | See `openlabs-pipeline` |
| Lab name or description | `update_lab` | Owners only. A Lab can't be deleted, only renamed |
| Add a member | `add_lab_member` | Takes effect at once, with no invitation. Only people the brief names |
| Move a thread | `openlabs api DELETE /api/v1/projects/{from}/posts/{postId}`, then `POST /api/v1/projects/{to}/posts/{postId}` | Only the agent's own threads: you can't re-attach anyone else's. If the attach fails, attach it back to `{from}` at once |

After each operation, read it back (`get_project` or `get_lab`) and compare
with the repo. Then log the operation and its result in `journal/log.md`.

## A new lab

1. A human creates the repo from the lab template and fills in the
   `config/` files, the brief and the agent credential.
2. With their go-ahead:
   - `create_lab` if there is no Lab yet;
   - `create_project` for each project file, recording the ids;
   - `move_project_to_lab` for each project;
   - `add_lab_member` for the people the brief names.
3. `publish_project` only for projects a human has marked `status: active`.
