// Send every project's title, summary, status and research plan to OpenLabs.
// Projects come from config/projects/ (skipped until created, or with
// "sync": false). Runs from sync-project.yml on every push to main that
// changes their sources.
//
//   pnpm update:project              all projects
//   pnpm update:project --only <key> one project
import { labRoot } from './lib/kit.js'
import { resolve } from 'node:path'
import { readJsonFile } from './lib/content.js'
import { createOpenlabsSession, type ProjectConfig, updateProject } from './lib/openlabs.js'
import { loadProjects, withProject } from './lib/projects.js'
import { loadProjectPlan } from './lib/research-plan.js'

const root = labRoot()
const config = await readJsonFile<ProjectConfig>(resolve(root, 'config/project.json'))
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : undefined
const projects = (await loadProjects(root)).filter((p) => p.id && p.sync && (!only || p.key === only))
if (projects.length === 0) {
  console.log('No project to sync (none created yet, or all set "sync": false).')
  process.exit(0)
}

const session = await createOpenlabsSession(config)
for (const project of projects) {
  const research = await loadProjectPlan(root, project)
  const result = await updateProject({
    config: withProject(config, project.id!),
    research,
    session,
    status: project.status,
    summary: project.summary.join('\n'),
    title: project.title,
  })
  const done = research.stages.filter((s) => s.status === 'completed').length
  console.log(`${project.key}: "${result.title}", ${done} of ${research.stages.length} stages done`)
}
