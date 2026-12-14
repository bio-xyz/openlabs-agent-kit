// Turn the project into an OpenLabs Lab and add a co-owner, with the MCP
// tools, acting as the lab's agent. One-off; run from manual-ops.yml.
//
//   pnpm lab:setup --dry-run        read-only: tool schemas, get_project,
//                                   search_profiles; creates nothing
//   pnpm lab:setup                  steps 1-6 below
//   --co-owner <handle> (or LAB_CO_OWNER) names the human co-owner; required
//   pnpm lab:setup --lab-id <uuid>  resume with a Lab already created (skips
//                                   create_lab, so a rerun never makes two)
//
// 1 get_project: the agent must lead it and lab_id must be empty (stop otherwise)
// 2 create_lab   3 move_project_to_lab
// 4 search_profiles: exact handle match (stop otherwise)
// 5 add_lab_member as owner   6 get_lab: project listed, both owners
import { kitConfig, labRoot } from './lib/kit.js'
import { resolve } from 'node:path'
import { readJsonFile } from './lib/content.js'
import { type McpTool, connectMcp } from './lib/mcp.js'
import type { ProjectConfig } from './lib/openlabs.js'


const root = labRoot()
const config = await readJsonFile<ProjectConfig & { agent?: { profileUrl?: string } }>(
  resolve(root, 'config/project.json'),
)
const labConfig = await readJsonFile<{ name: string; description: string[] }>(resolve(root, 'config/lab.json'))
const LAB_NAME = labConfig.name
const LAB_DESCRIPTION = labConfig.description.join('\n')
const agentHandle = kitConfig().agentHandle
const projectId = config.project.id
const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const resumeLabId = args.includes('--lab-id') ? args[args.indexOf('--lab-id') + 1] : undefined
/** The human co-owner's handle: --co-owner <handle>, or LAB_CO_OWNER (manual-ops passes the repo variable). */
const CO_OWNER = (args.includes('--co-owner') ? args[args.indexOf('--co-owner') + 1] : process.env.LAB_CO_OWNER) ?? ''
if (!CO_OWNER) throw new Error('Give the human co-owner: --co-owner <handle> or LAB_CO_OWNER')

const mcp = await connectMcp(config, 'lab-setup')
const NAMES = ['get_project', 'create_lab', 'move_project_to_lab', 'search_profiles', 'add_lab_member', 'get_lab']
const tool = (name: string): McpTool => {
  const t = mcp.tools.find((x) => x.name === name || x.name.endsWith(name))
  if (!t) throw new Error(`No ${name} tool. Tools: ${mcp.tools.map((x) => x.name).join(', ')}`)
  return t
}
/** The first of `candidates` that the tool's input schema has. */
const key = (t: McpTool, candidates: string[]) => {
  const props = Object.keys(t.inputSchema?.properties ?? {})
  const k = candidates.find((c) => props.includes(c))
  if (!k) throw new Error(`${t.name}: none of ${candidates.join('/')} in ${props.join(', ')}`)
  return k
}
const call = async (name: string, input: Record<string, unknown>) => {
  const t = tool(name)
  const out = await mcp.call(t.name, input)
  console.log(`\n== ${t.name} ${JSON.stringify(input)}\n${JSON.stringify(out, null, 2).slice(0, 4000)}`)
  return out
}
const unwrap = (v: any) => (v && typeof v === 'object' && 'data' in v ? v.data : v)
const handleOf = (p: any): string | undefined => p?.handle ?? p?.profile?.handle ?? p?.username
const idOf = (p: any): string | undefined => p?.id ?? p?.profile_id ?? p?.profileId

if (dryRun) {
  for (const name of NAMES) {
    const t = tool(name)
    console.log(`tool ${t.name}: ${JSON.stringify(t.inputSchema)}`)
  }
  console.log(`\nOther lab tools: ${mcp.tools.filter((t) => /lab/i.test(t.name) && !NAMES.some((n) => t.name.endsWith(n))).map((t) => t.name).join(', ') || 'none'}`)
}

// 1. The project: the agent leads it, no Lab yet.
const gp = tool('get_project')
const project = unwrap(await call('get_project', { [key(gp, ['project_id', 'projectId', 'id'])]: projectId }))
const leadHandle = handleOf(project?.lead) ?? project?.lead_handle ?? handleOf(project?.owner)
const labId0 = project?.lab_id ?? project?.labId ?? project?.lab?.id ?? null
console.log(`\nStep 1: lead "${leadHandle}", lab_id ${JSON.stringify(labId0)}`)
if (!dryRun && !resumeLabId) {
  if (leadHandle !== agentHandle) throw new Error(`STOP: project lead is "${leadHandle}", not ${agentHandle}`)
  if (labId0) throw new Error(`STOP: project already has lab_id ${labId0}`)
}

// 4 (checked up front, so nothing is created if the profile is missing).
// The MCP search_profiles schema (4 Dec 2026) takes only `limit`; fall back to
// the REST search it wraps when it has no query field.
const sp = tool('search_profiles')
const queryKey = ['query', 'q', 'search', 'term'].find((k) => k in (sp.inputSchema?.properties ?? {}))
const found = queryKey
  ? unwrap(await call('search_profiles', { [queryKey]: CO_OWNER }))
  : unwrap(
      await (
        await fetch(`${config.openlabsApiBaseUrl}/api/v1/profiles?search=${encodeURIComponent(CO_OWNER)}&limit=20`)
      ).json(),
    )
if (!queryKey) console.log(`\nsearch_profiles has no query field; used GET /api/v1/profiles?search=${CO_OWNER}`)
const profiles: any[] = Array.isArray(found) ? found : (found?.profiles ?? found?.results ?? [])
const coOwner = profiles.find((p) => handleOf(p) === CO_OWNER)
console.log(`\nStep 4: exact match for "${CO_OWNER}": ${coOwner ? idOf(coOwner) : 'none'}`)
if (!coOwner) throw new Error(`STOP: no profile with handle exactly "${CO_OWNER}"`)

if (dryRun) {
  console.log(`\nDry run: would create Lab "${LAB_NAME}" with description:\n${LAB_DESCRIPTION}`)
  process.exit(0)
}

// 2. Create the Lab (unless resuming).
let labId = resumeLabId
if (!labId) {
  const cl = tool('create_lab')
  const lab = unwrap(await call('create_lab', {
    [key(cl, ['name', 'title'])]: LAB_NAME,
    [key(cl, ['description', 'summary', 'bio'])]: LAB_DESCRIPTION,
  }))
  labId = lab?.id ?? lab?.lab_id ?? lab?.lab?.id
  if (!labId) throw new Error('create_lab returned no id')
  console.log(`\nStep 2: Lab ${labId}`)
}

// 3. Move the project into it.
const mv = tool('move_project_to_lab')
if (labId0 !== labId) {
  await call('move_project_to_lab', {
    [key(mv, ['project_id', 'projectId'])]: projectId,
    [key(mv, ['lab_id', 'labId'])]: labId,
  })
}

// 5. Add the co-owner.
const am = tool('add_lab_member')
await call('add_lab_member', {
  [key(am, ['lab_id', 'labId'])]: labId,
  [key(am, ['profile_id', 'profileId', 'member_id'])]: idOf(coOwner),
  [key(am, ['role'])]: 'owner',
})

// 6. Read back.
const gl = tool('get_lab')
const lab = unwrap(await call('get_lab', { [key(gl, ['lab_id', 'labId', 'id'])]: labId }))
const text = JSON.stringify(lab)
const members: any[] = lab?.people ?? lab?.members ?? []
const owners = members.filter((m) => String(m.role).toLowerCase() === 'owner').map((m) => handleOf(m))
const projectListed = text.includes(projectId)
console.log(`\nStep 6: project listed ${projectListed}; owners ${owners.join(', ')}`)
console.log(`Lab ${labId}: https://openlabs.bio.xyz/lab/${labId}`)
if (!projectListed || !owners.includes(agentHandle) || !owners.includes(CO_OWNER)) process.exitCode = 1
