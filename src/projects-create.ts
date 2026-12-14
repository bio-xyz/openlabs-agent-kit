// Create the Lab's projects that have no id yet (config/projects/), with
// their summary and research plan, and write each new id back to its file.
// Agent-created projects start unpublished; pnpm projects:publish publishes.
//
//   pnpm projects:create            create every project with "id": null
//   pnpm projects:create --dry-run  print what would be created
//
// A rerun never duplicates: a project in the Lab with the same title is
// reused. Needs OPENLABS_AGENT_CREDENTIAL (manual-ops projects-create).
import { labRoot } from './lib/kit.js'
import { resolve } from 'node:path'
import { readJsonFile } from './lib/content.js'
import { connectMcp } from './lib/mcp.js'
import { type ProjectConfig, updateProject } from './lib/openlabs.js'
import { loadProjects, saveProject, withProject } from './lib/projects.js'
import { loadProjectPlan } from './lib/research-plan.js'

const root = labRoot()
const config = await readJsonFile<ProjectConfig>(resolve(root, 'config/project.json'))
const lab = await readJsonFile<{ id: string }>(resolve(root, 'config/lab.json'))
const dryRun = process.argv.includes('--dry-run')
const todo = (await loadProjects(root)).filter((p) => !p.id)
if (todo.length === 0) {
  console.log('Every project already has an id.')
  process.exit(0)
}

const mcp = await connectMcp(config, 'projects-create')
const getLab = mcp.tools.find((t) => t.name.endsWith('get_lab'))
const existing: Array<{ id: string; title: string }> = getLab
  ? ((await mcp.call(getLab.name, { id: lab.id }))?.projects ?? [])
  : []

for (const project of todo) {
  const research = await loadProjectPlan(root, project)
  const body = {
    lab_id: lab.id,
    research,
    status: 'draft',
    summary: project.summary.join('\n'),
    tags: project.tags ?? [],
    title: project.title,
    topic: project.topic ?? null,
  }
  const found = existing.find((p) => p.title === project.title)
  if (dryRun) {
    console.log(`${project.key}: ${found ? `exists as ${found.id}, would reuse` : 'would create'} "${project.title}" (${research.stages.length} stages)`)
    continue
  }
  let id = found?.id
  if (!id) {
    const response = await fetch(`${config.openlabsApiBaseUrl}/api/v1/projects`, {
      body: JSON.stringify(body),
      headers: { Authorization: `Bearer ${mcp.session.bearer}`, 'Content-Type': 'application/json' },
      method: 'POST',
    })
    const text = await response.text()
    if (!response.ok) throw new Error(`${project.key}: create failed (${response.status}): ${text.slice(0, 300)}`)
    const created = JSON.parse(text)
    id = (created.data ?? created).id as string
  }
  project.id = id
  await saveProject(root, project)
  // Every project is created as draft; set the configured status.
  if (project.status !== 'draft') {
    await updateProject({ config: withProject(config, id), session: mcp.session, status: project.status })
  }
  console.log(`${project.key}: ${found ? 'reused' : 'created'} ${id} "${project.title}" (unpublished, ${project.status})`)
}
