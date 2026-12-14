// Move threads (claims, discussions, challenges) into the project they belong
// to, as listed under "threads" in config/projects/<key>.json. A thread sits in
// one project at a time, so each move detaches it from its current project
// and attaches it to the new one, then reads back its project_id. Ids,
// comments and scheduled edits are unchanged; the ledger's projectId follows.
//
//   pnpm threads:move             move every listed thread not yet in place
//   pnpm threads:move --dry-run   print the moves
//
// Only into published projects. Needs OPENLABS_AGENT_CREDENTIAL.
import { labRoot } from './lib/kit.js'
import { resolve } from 'node:path'
import { type PostedState, readJsonFile, writeJsonFile } from './lib/content.js'
import { createOpenlabsSession, type ProjectConfig } from './lib/openlabs.js'
import { loadProjects } from './lib/projects.js'

const root = labRoot()
const statePath = resolve(root, 'state/posted.json')
const config = await readJsonFile<ProjectConfig>(resolve(root, 'config/project.json'))
const state = await readJsonFile<PostedState>(statePath)
const dryRun = process.argv.includes('--dry-run')
const api = `${config.openlabsApiBaseUrl}/api/v1`
const uuid = /^[0-9a-f-]{36}$/i

const projectOf = async (postId: string): Promise<string | null> => {
  const response = await fetch(`${api}/posts/${postId}?t=${Date.now()}`)
  if (!response.ok) throw new Error(`GET post ${postId} failed (${response.status})`)
  const body = (await response.json()) as { data?: { project_id?: string | null }; project_id?: string | null }
  return (body.data ?? body).project_id ?? null
}

const session = dryRun ? undefined : await createOpenlabsSession(config)
const call = async (method: 'POST' | 'DELETE', projectId: string, postId: string) => {
  const response = await fetch(`${api}/projects/${projectId}/posts/${postId}`, {
    headers: { Authorization: `Bearer ${session!.bearer}` },
    method,
  })
  return { ok: response.ok, status: response.status, text: (await response.text()).slice(0, 200) }
}

const failures: string[] = []
for (const project of await loadProjects(root)) {
  for (const ref of project.threads) {
    const row = (['projectClaims', 'projectDiscussions'] as const)
      .flatMap((b) => state[b])
      .find((r) => r.slug === ref)
    const postId = row?.openlabsId ?? (uuid.test(ref) ? ref : undefined)
    if (!postId) {
      console.log(`${project.key}: ${ref} not posted yet, skipped`)
      continue
    }
    if (!project.id || !project.published) {
      console.log(`${project.key}: not created or not published yet; ${ref} stays`)
      continue
    }
    const from = await projectOf(postId)
    if (from === project.id) {
      if (row) row.projectId = project.id
      console.log(`${project.key}: ${ref} already in place`)
      continue
    }
    if (dryRun) {
      console.log(`${project.key}: would move ${ref} (${postId}) from ${from} to ${project.id}`)
      continue
    }
    if (from) {
      const detach = await call('DELETE', from, postId)
      if (!detach.ok) {
        // Some threads (e.g. challenges) are tied to a source record and
        // cannot be moved this way. Leave them where they are, and say so.
        console.log(`::warning::${project.key}: ${ref} not moved: detach from ${from} refused (${detach.status}): ${detach.text}`)
        failures.push(ref)
        continue
      }
    }
    const attach = await call('POST', project.id, postId)
    if (!attach.ok) {
      if (from) await call('POST', from, postId) // put it back
      throw new Error(`${ref}: attach to ${project.id} failed (${attach.status}): ${attach.text}`)
    }
    const now = await projectOf(postId)
    if (now !== project.id) throw new Error(`${ref}: read back project_id ${now}, expected ${project.id}`)
    if (row) row.projectId = project.id
    console.log(`${project.key}: moved ${ref} from ${from} (read back)`)
  }
}
if (!dryRun) await writeJsonFile(statePath, state)
if (failures.length > 0) {
  console.log(`Not moved: ${failures.join(', ')}. Remove them from "threads" or move them on OpenLabs.`)
  process.exitCode = 1
}
