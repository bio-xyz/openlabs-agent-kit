// Print the research plans that pnpm update:project sends. No credential.
//
//   pnpm research:plan                    every project, one line per stage
//   pnpm research:plan --json <key>       one project's plan as JSON
import { labRoot } from './lib/kit.js'
import { loadProjects } from './lib/projects.js'
import { loadProjectPlan } from './lib/research-plan.js'

const root = labRoot()
const args = process.argv.slice(2)
const projects = await loadProjects(root)
if (args[0] === '--json') {
  const project = projects.find((p) => p.key === args[1])
  if (!project) throw new Error(`usage: pnpm research:plan --json <${projects.map((p) => p.key).join('|')}>`)
  console.log(JSON.stringify(await loadProjectPlan(root, project), null, 2))
} else {
  for (const project of projects) {
    const plan = await loadProjectPlan(root, project)
    const done = plan.stages.filter((s) => s.status === 'completed').length
    const state = project.id ? (project.published ? 'published' : 'unpublished') : 'not created'
    console.log(`\n${project.key} [${project.status}, ${state}${project.sync ? '' : ', not synced'}] ${project.title}`)
    console.log(`  ${done} of ${plan.stages.length} stages done; ${plan.hypotheses.length} hypotheses`)
    for (const s of plan.stages) console.log(`  ${s.status.padEnd(11)} ${s.title}`)
  }
}
