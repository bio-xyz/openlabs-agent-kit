import { labRoot } from './lib/kit.js'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import {
  type PostedState,
  parseMarkdownFile,
  readJsonFile,
  writeJsonFile,
  spacingStatus,
} from './lib/content.js'
import {
  type ProjectConfig,
  createOpenlabsSession,
  getPostStatus,
  postProjectClaim,
} from './lib/openlabs.js'

const root = labRoot()
const claimPath = process.env.PROJECT_CLAIM_PATH

if (!claimPath) {
  throw new Error(
    'Missing PROJECT_CLAIM_PATH, for example content/project-claims/foo.md',
  )
}

const config = await readJsonFile<ProjectConfig>(
  resolve(root, 'config/project.json'),
)
const statePath = resolve(root, 'state/posted.json')
const state = await readJsonFile<PostedState>(statePath)
const absolutePath = resolve(root, claimPath)
const claim = parseMarkdownFile(absolutePath, await readFile(absolutePath, 'utf8'))
const slug = claim.metadata.slug
const title = claim.metadata.title

if (!slug) {
  throw new Error(`Missing slug frontmatter in ${claimPath}`)
}
if (!title) {
  throw new Error(`Missing title frontmatter in ${claimPath}`)
}
if (claim.metadata.kind !== 'project-claim') {
  throw new Error(`${claimPath} is not marked kind: project-claim`)
}
if (claim.metadata.status !== 'approved') {
  throw new Error(`${claimPath} is not approved`)
}
if (state.projectClaims.some((post) => post.slug === slug)) {
  console.log(`${slug} is already recorded in state/posted.json`)
  process.exit(0)
}

// Manual posts obey the same spacing as the scheduled Action.
const spacing = spacingStatus(
  state,
  await readJsonFile<{ minHoursBetweenPosts?: number }>(
    resolve(root, 'config/schedule.json'),
  ),
)
if (!spacing.ok) {
  throw new Error(
    `Last post was ${spacing.hoursSince.toFixed(1)}h ago; minimum is ${spacing.minHours}h. Try again later.`,
  )
}

const session = await createOpenlabsSession(config)
const result = await postProjectClaim({
  body: claim.body,
  config,
  imagePrompt: claim.metadata.image_prompt ?? null,
  session,
  title,
})

// Threads are created as drafts; record what OpenLabs reports.
const status = await getPostStatus({ config, id: result.id, session })
state.projectClaims.push({
  slug,
  openlabsId: result.id,
  projectId: result.project_id,
  postedBy: result.author?.handle ?? 'unknown',
  status,
  postedAt: new Date().toISOString(),
})
if (status !== 'published') {
  console.log(
    `::warning::${slug} (${result.id}) is "${status}": call MCP publish_post before treating it as live.`,
  )
}
await writeJsonFile(statePath, state)

console.log(JSON.stringify(result, null, 2))
