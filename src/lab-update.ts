// Send the Lab's name and description (config/lab.json) to OpenLabs with the
// MCP tool update_lab, acting as the lab's agent, then read them back from the public API.
//
//   pnpm lab:update            update and read back
//   pnpm lab:update --dry-run  print the tool schema and the text; change nothing
//
// Needs OPENLABS_AGENT_CREDENTIAL (sync-project.yml, or manual-ops lab-update).
import { labRoot } from './lib/kit.js'
import { resolve } from 'node:path'
import { readJsonFile } from './lib/content.js'
import { connectMcp } from './lib/mcp.js'
import type { ProjectConfig } from './lib/openlabs.js'

interface LabConfig {
  id: string
  name: string
  description: string[]
}

const root = labRoot()
const config = await readJsonFile<ProjectConfig>(resolve(root, 'config/project.json'))
const lab = await readJsonFile<LabConfig>(resolve(root, 'config/lab.json'))
const description = lab.description.join('\n')
if (description.length > 20000) throw new Error(`Lab description is ${description.length} characters (max 20000)`)
const dryRun = process.argv.includes('--dry-run')

const mcp = await connectMcp(config, 'lab-update')
const tool = mcp.tools.find((t) => t.name === 'update_lab' || t.name.endsWith('update_lab'))
if (!tool) throw new Error(`No update_lab tool. Tools: ${mcp.tools.map((t) => t.name).join(', ')}`)
const props = Object.keys(tool.inputSchema?.properties ?? {})
const idKey = ['id', 'lab_id', 'labId'].find((k) => props.includes(k))
if (!idKey || !props.includes('description')) {
  throw new Error(`update_lab schema not as expected: ${JSON.stringify(tool.inputSchema)}`)
}
console.log(`Tool ${tool.name}; input ${JSON.stringify(tool.inputSchema)}`)
if (dryRun) {
  console.log(`\nWould set "${lab.name}" (${lab.id}), ${description.length} characters:\n\n${description}`)
  process.exit(0)
}

await mcp.call(tool.name, {
  [idKey]: lab.id,
  ...(props.includes('name') ? { name: lab.name } : {}),
  description,
})

const response = await fetch(`${config.openlabsApiBaseUrl}/api/v1/labs/${lab.id}?t=${Date.now()}`)
const body = (await response.json()) as { data?: { name: string; description: string }; name?: string; description?: string }
const live = body.data ?? (body as { name: string; description: string })
const ok = live.name === lab.name && live.description === description
console.log(ok ? `Read back: "${live.name}" and its description match.` : `::error::read-back mismatch for Lab ${lab.id}`)
if (!ok) process.exitCode = 1
