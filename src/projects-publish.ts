// Publish projects created by the agent (MCP publish_project) and read back that
// each is public.
//
//   pnpm projects:publish --only <key>   one project
//   pnpm projects:publish --all          every created, unpublished project
//   pnpm projects:publish --dry-run      the tool's schema and the list
//
// Needs OPENLABS_AGENT_CREDENTIAL (manual-ops projects-publish).
import { labRoot } from './lib/kit.js'
import { resolve } from 'node:path'
import { readJsonFile } from './lib/content.js'
import { connectMcp } from './lib/mcp.js'
import type { ProjectConfig } from './lib/openlabs.js'
import { loadProjects, saveProject } from './lib/projects.js'

const root = labRoot()
const config = await readJsonFile<ProjectConfig>(resolve(root, 'config/project.json'))
const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : undefined
if (!dryRun && !only && !args.includes('--all')) throw new Error('usage: pnpm projects:publish --only <key> | --all | --dry-run')
const todo = (await loadProjects(root)).filter((p) => p.id && !p.published && (!only || p.key === only))
if (todo.length === 0) {
  console.log('Nothing to publish.')
  process.exit(0)
}

const mcp = await connectMcp(config, 'projects-publish')
const tool = mcp.tools.find((t) => t.name === 'publish_project' || t.name.endsWith('publish_project'))
if (!tool) throw new Error(`No publish_project tool. Tools: ${mcp.tools.map((t) => t.name).join(', ')}`)
const props = Object.keys(tool.inputSchema?.properties ?? {})
const idKey = ['id', 'project_id', 'projectId'].find((k) => props.includes(k))
console.log(`Tool ${tool.name}; input ${JSON.stringify(tool.inputSchema)}`)
if (!idKey) throw new Error('Cannot tell which publish_project field takes the project id')

for (const project of todo) {
  if (dryRun) {
    console.log(`would publish ${project.key} (${project.id}) "${project.title}"`)
    continue
  }
  await mcp.call(tool.name, { [idKey]: project.id })
  const response = await fetch(`${config.openlabsApiBaseUrl}/api/v1/projects/${project.id}?t=${Date.now()}`)
  const live = response.ok ? ((await response.json()) as { data?: { visibility?: string }; visibility?: string }) : undefined
  const visibility = (live?.data ?? live)?.visibility
  project.published = response.ok && visibility === 'public'
  await saveProject(root, project)
  console.log(`${project.key}: public read ${response.status}, visibility "${visibility}"`)
  if (!project.published) process.exitCode = 1
}
