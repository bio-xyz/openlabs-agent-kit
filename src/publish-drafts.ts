// Publish the agent's own draft threads (claims, discussions) with the OpenLabs
// MCP tool publish_post, then read back that each one is public.
//
//   pnpm publish:drafts              publish every ledger row not "published"
//   pnpm publish:drafts --id <uuid>  publish one thread
//   pnpm publish:drafts --dry-run    connect, list the tool's input schema and
//                                    the drafts, publish nothing
//
// Needs OPENLABS_AGENT_CREDENTIAL (normally run by manual-ops.yml).
import { labRoot } from './lib/kit.js'
import { resolve } from 'node:path'
import { type PostedState, readJsonFile, writeJsonFile } from './lib/content.js'
import { connectMcp, publishThread } from './lib/mcp.js'
import { type ProjectConfig, getPostStatus } from './lib/openlabs.js'

const root = labRoot()
const statePath = resolve(root, 'state/posted.json')
const config = await readJsonFile<ProjectConfig>(resolve(root, 'config/project.json'))
const state = await readJsonFile<PostedState>(statePath)
const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const onlyId = args.includes('--id') ? args[args.indexOf('--id') + 1] : undefined

const drafts = (['projectClaims', 'projectDiscussions'] as const)
  .flatMap((bucket) => state[bucket].map((row) => ({ bucket, row })))
  .filter(({ row }) => (onlyId ? row.openlabsId === onlyId : row.status !== 'published' && row.status !== undefined))
if (drafts.length === 0) {
  console.log(onlyId ? `No ledger row for ${onlyId}.` : 'No draft threads in the ledger.')
  process.exit(0)
}

const mcp = await connectMcp(config, 'publish-drafts')
const getStatus = (id: string) => getPostStatus({ config, id, session: mcp.session })

for (const { row } of drafts) {
  if (dryRun) {
    console.log(`would publish ${row.slug} (${row.openlabsId}), ledger status "${row.status}"`)
    continue
  }
  try {
    const { status, isPublic, verified } = await publishThread(mcp, config, row.openlabsId, getStatus)
    row.status = status
    row.verified = verified
    console.log(`${row.slug}: status "${status}", public ${isPublic}`)
    if (!verified) process.exitCode = 1
  } catch (error) {
    console.log(`::error::${row.slug}: ${(error as Error).message.slice(0, 300)}`)
    process.exitCode = 1
  }
}
if (!dryRun) await writeJsonFile(statePath, state)
