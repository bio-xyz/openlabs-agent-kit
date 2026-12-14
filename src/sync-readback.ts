// After a sync (update-project, lab-update), read every synced, published
// project back from the public API and check its title and status.
//
//   openlabs sync-readback
import { readJsonFile } from './lib/content.js'
import { labRoot } from './lib/kit.js'
import type { ProjectConfig } from './lib/openlabs.js'
import { loadProjects } from './lib/projects.js'

const root = labRoot()
const config = await readJsonFile<ProjectConfig>(`${root}/config/project.json`)
const bad: string[] = []
for (const p of await loadProjects(root)) {
  if (!p.id || !p.sync) continue
  const r = await fetch(`${config.openlabsApiBaseUrl}/api/v1/projects/${p.id}?t=${Date.now()}`)
  if (!r.ok) {
    if (p.published) bad.push(`${p.key}: public read ${r.status}`)
    continue
  }
  const body = (await r.json()) as { data?: { title: string; status: string }; title?: string; status?: string }
  const live = body.data ?? (body as { title: string; status: string })
  if (live.title !== p.title) bad.push(`${p.key}: title`)
  if (live.status !== p.status) bad.push(`${p.key}: status ${live.status}`)
}
if (bad.length > 0) {
  console.log(`::error::read-back mismatch: ${bad.join('; ')}`)
  process.exit(1)
}
console.log('Read back: every synced, published project matches.')
