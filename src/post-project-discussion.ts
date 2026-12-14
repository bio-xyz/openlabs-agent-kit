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
  postProjectDiscussion,
} from './lib/openlabs.js'

const root = labRoot()
const discussionPath = process.env.PROJECT_DISCUSSION_PATH

if (!discussionPath) {
  throw new Error(
    'Missing PROJECT_DISCUSSION_PATH, for example content/project-discussions/foo.md',
  )
}

const config = await readJsonFile<ProjectConfig>(
  resolve(root, 'config/project.json'),
)
const statePath = resolve(root, 'state/posted.json')
const state = await readJsonFile<PostedState>(statePath)
const absolutePath = resolve(root, discussionPath)
const discussion = parseMarkdownFile(
  absolutePath,
  await readFile(absolutePath, 'utf8'),
)
const slug = discussion.metadata.slug
const title = discussion.metadata.title

if (!slug) {
  throw new Error(`Missing slug frontmatter in ${discussionPath}`)
}
if (!title) {
  throw new Error(`Missing title frontmatter in ${discussionPath}`)
}
if (discussion.metadata.kind !== 'project-discussion') {
  throw new Error(`${discussionPath} is not marked kind: project-discussion`)
}
if (discussion.metadata.status !== 'approved') {
  throw new Error(`${discussionPath} is not approved`)
}
if (state.projectDiscussions.some((post) => post.slug === slug)) {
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
const result = await postProjectDiscussion({
  body: discussion.body,
  config,
  session,
  title,
})

// Threads are created as drafts; record what OpenLabs reports.
const status = await getPostStatus({ config, id: result.id, session })
state.projectDiscussions.push({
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
