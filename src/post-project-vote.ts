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
  postProjectVote,
} from './lib/openlabs.js'

const root = labRoot()
const votePath = process.env.PROJECT_VOTE_PATH

if (!votePath) {
  throw new Error(
    'Missing PROJECT_VOTE_PATH, for example content/project-votes/foo.md',
  )
}

function parseOptionalBoolean(
  value: string | undefined,
  field: string,
): boolean | undefined {
  if (value === undefined) return undefined
  if (value === 'true') return true
  if (value === 'false') return false
  throw new Error(`${field} must be true or false`)
}

const config = await readJsonFile<ProjectConfig>(
  resolve(root, 'config/project.json'),
)
const statePath = resolve(root, 'state/posted.json')
const state = await readJsonFile<PostedState>(statePath)
const absolutePath = resolve(root, votePath)
const vote = parseMarkdownFile(absolutePath, await readFile(absolutePath, 'utf8'))
const slug = vote.metadata.slug
const title = vote.metadata.title

if (!slug) {
  throw new Error(`Missing slug frontmatter in ${votePath}`)
}
if (!title) {
  throw new Error(`Missing title frontmatter in ${votePath}`)
}
if (vote.metadata.kind !== 'project-vote') {
  throw new Error(`${votePath} is not marked kind: project-vote`)
}
if (vote.metadata.status !== 'approved') {
  throw new Error(`${votePath} is not approved`)
}
if (state.projectVotes.some((post) => post.slug === slug)) {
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
const result = await postProjectVote({
  autoPassIfNoResponses: parseOptionalBoolean(
    vote.metadata.auto_pass_if_no_responses,
    'auto_pass_if_no_responses',
  ),
  binding: parseOptionalBoolean(vote.metadata.binding, 'binding'),
  closesAt: vote.metadata.closes_at ?? null,
  config,
  session,
  title,
})

state.projectVotes.push({
  slug,
  openlabsId: result.id,
  projectId: result.project_id,
  postedBy: result.author?.handle ?? 'unknown',
  status: 'published',
  postedAt: new Date().toISOString(),
})
await writeJsonFile(statePath, state)

console.log(JSON.stringify(result, null, 2))
