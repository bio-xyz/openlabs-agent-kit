import { labRoot } from './lib/kit.js'
import { resolve } from 'node:path'
import {
  type ContentFile,
  type PostedState,
  readJsonFile,
  readMarkdownDirectory,
  spacingStatus,
  writeJsonFile,
} from './lib/content.js'
import { connectMcp, publishThread } from './lib/mcp.js'
import { loadProjects, projectIdForPost, withProject } from './lib/projects.js'
import {
  type OpenlabsSession,
  type ProjectConfig,
  type ProjectContentPostResult,
  createOpenlabsSession,
  getPostStatus,
  postProjectClaim,
  postProjectDiscussion,
  postProjectUpdate,
  postProjectVote,
  postThreadComment,
  postUpdateComment,
  readBack,
  updatePost,
  updateProjectUpdate,
} from './lib/openlabs.js'

type ProjectKind =
  | 'project-update'
  | 'project-discussion'
  | 'project-claim'
  | 'project-vote'
  | 'post-edit'
  | 'update-comment'
  | 'bios-ping'

type StateBucket =
  | 'projectUpdates'
  | 'projectDiscussions'
  | 'projectClaims'
  | 'projectVotes'
  | 'postEdits'
  | 'updateComments'
  | 'biosPings'

interface ContentSource {
  bucket: StateBucket
  directory: string
  kind: ProjectKind
  titleRequired: boolean
}

interface ScheduledItem {
  bucket: StateBucket
  content: ContentFile
  kind: ProjectKind
  kindPriority: number
  order: number
  scheduledKey: string
  slug: string
  title: string
}

const root = labRoot()
const configPath = resolve(root, 'config/project.json')
const schedulePath = resolve(root, 'config/schedule.json')
const statePath = resolve(root, 'state/posted.json')
const dryRun = process.argv.includes('--dry-run')

const sources: ContentSource[] = [
  {
    bucket: 'projectUpdates',
    directory: 'content/project-updates',
    kind: 'project-update',
    titleRequired: false,
  },
  {
    bucket: 'projectDiscussions',
    directory: 'content/project-discussions',
    kind: 'project-discussion',
    titleRequired: true,
  },
  {
    bucket: 'projectClaims',
    directory: 'content/project-claims',
    kind: 'project-claim',
    titleRequired: true,
  },
  {
    bucket: 'projectVotes',
    directory: 'content/project-votes',
    kind: 'project-vote',
    titleRequired: true,
  },
  {
    // Rewrites of threads already on OpenLabs, applied in place (PUT). The
    // frontmatter `target` names the slug of the thread being edited.
    bucket: 'postEdits',
    directory: 'content/post-edits',
    kind: 'post-edit',
    titleRequired: false,
  },
  {
    // Correction comments under project updates, which cannot be edited.
    bucket: 'updateComments',
    directory: 'content/update-comments',
    kind: 'update-comment',
    titleRequired: false,
  },
  {
    // Questions to the @bios research agent on our own threads or updates.
    // Not feed content: exempt from the spacing between posts.
    bucket: 'biosPings',
    directory: 'content/bios-pings',
    kind: 'bios-ping',
    titleRequired: false,
  },
]

// Threads are edited with PUT /posts/{id}. Project updates only once
// OpenLabs has an edit route and config/schedule.json names it.

function isDate(value: string | undefined): value is string {
  return value !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(value)
}

function isTime(value: string | undefined): value is string {
  return value !== undefined && /^\d{2}:\d{2}:\d{2}$/.test(value)
}

function zonedNowKey(timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
    minute: '2-digit',
    month: '2-digit',
    second: '2-digit',
    timeZone,
    year: 'numeric',
  }).formatToParts(new Date())
  const get = (type: string) => parts.find((part) => part.type === type)?.value

  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get(
    'minute',
  )}:${get('second')}`
}

function scheduledKey(metadata: Record<string, string>): string | null {
  const scheduledDate = metadata.scheduled_date
  if (!isDate(scheduledDate)) return null

  const scheduledTime = metadata.scheduled_time
  if (scheduledTime !== undefined && !isTime(scheduledTime)) return null

  return `${scheduledDate}T${scheduledTime ?? '00:00:00'}`
}

function isDue(item: ScheduledItem): boolean {
  const timeZone = item.content.metadata.timezone ?? 'Europe/Berlin'
  return item.scheduledKey <= zonedNowKey(timeZone)
}

function postedSlugs(state: PostedState, bucket: StateBucket): Set<string> {
  return new Set(state[bucket].map((post) => post.slug))
}

function scheduleOrder(schedule: unknown): Map<string, number> {
  const order = new Map<string, number>()
  const value = schedule as {
    projectUpdates?: { order?: string[] }
    projectDiscussions?: { order?: string[] }
  }

  for (const [index, slug] of (value.projectUpdates?.order ?? []).entries()) {
    order.set(slug, index)
  }
  for (const [index, slug] of (
    value.projectDiscussions?.order ?? []
  ).entries()) {
    order.set(slug, index)
  }

  return order
}

function kindPriority(kind: ProjectKind): number {
  if (kind === 'project-update') return 0
  if (kind === 'project-discussion') return 1
  if (kind === 'project-claim') return 2
  if (kind === 'project-vote') return 3
  if (kind === 'post-edit') return 4
  if (kind === 'update-comment') return 5
  return 6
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

function validateContent({
  content,
  isPosted,
  source,
}: {
  content: ContentFile
  isPosted: boolean
  source: ContentSource
}): string[] {
  const errors: string[] = []
  const { metadata } = content

  if (!metadata.slug) errors.push('missing slug frontmatter')
  if (metadata.kind !== source.kind) {
    errors.push(`expected kind: ${source.kind}`)
  }
  if (source.titleRequired && !metadata.title) {
    errors.push('missing title frontmatter')
  }
  if (source.kind === 'bios-ping' && !pingTarget(metadata.target)) {
    errors.push(`target "${metadata.target ?? ''}" is not a posted thread or update`)
  }
  if (
    source.kind === 'update-comment' &&
    !state.projectUpdates.some((r) => r.slug === metadata.target)
  ) {
    errors.push(`target "${metadata.target ?? ''}" is not a posted project update`)
  }
  if (source.kind === 'post-edit' && !editTargetId(metadata.target)) {
    errors.push(
      `target "${metadata.target ?? ''}" is not a posted thread slug (or a posted update, once updateEditRoute is set)`,
    )
  }

  if (!isPosted) {
    if (!isDate(metadata.scheduled_date)) {
      errors.push('missing or invalid scheduled_date frontmatter')
    }
    if (
      metadata.scheduled_time !== undefined &&
      !isTime(metadata.scheduled_time)
    ) {
      errors.push('invalid scheduled_time frontmatter')
    }
    if (metadata.scheduled_time !== undefined && !metadata.timezone) {
      errors.push('scheduled_time requires timezone frontmatter')
    }
  }

  return errors.map((error) => `${content.path}: ${error}`)
}

function pingTarget(
  target: string | undefined,
): { id: string; isUpdate: boolean } | undefined {
  if (!target) return undefined
  for (const bucket of ['projectDiscussions', 'projectClaims'] as const) {
    const row = state[bucket].find((r) => r.slug === target)
    if (row) return { id: row.openlabsId, isUpdate: false }
  }
  const update = state.projectUpdates.find((r) => r.slug === target)
  return update ? { id: update.openlabsId, isUpdate: true } : undefined
}

function editTarget(
  target: string | undefined,
): { id: string; isUpdate: boolean } | undefined {
  if (!target) return undefined
  for (const bucket of ['projectDiscussions', 'projectClaims'] as const) {
    const row = state[bucket].find((r) => r.slug === target)
    if (row) return { id: row.openlabsId, isUpdate: false }
  }
  const update = state.projectUpdates.find((r) => r.slug === target)
  if (update && updateEditRoute) return { id: update.openlabsId, isUpdate: true }
  return undefined
}
const editTargetId = (target: string | undefined) => editTarget(target)?.id

async function publishItem({
  config,
  item,
  session,
}: {
  config: ProjectConfig
  item: ScheduledItem
  session: OpenlabsSession
}): Promise<ProjectContentPostResult> {
  if (item.kind === 'bios-ping') {
    const target = pingTarget(item.content.metadata.target)
    if (!target) throw new Error(`${item.slug}: ping target not found`)
    return target.isUpdate
      ? postUpdateComment({ body: item.content.body, config, session, updateId: target.id })
      : postThreadComment({ body: item.content.body, config, postId: target.id, session })
  }
  if (item.kind === 'update-comment') {
    const update = state.projectUpdates.find(
      (r) => r.slug === item.content.metadata.target,
    )
    if (!update) throw new Error(`${item.slug}: comment target not found`)
    return postUpdateComment({
      body: item.content.body,
      config,
      session,
      updateId: update.openlabsId,
    })
  }
  if (item.kind === 'post-edit') {
    const target = editTarget(item.content.metadata.target)
    if (!target) throw new Error(`${item.slug}: edit target not found`)
    const id = target.id
    if (target.isUpdate && updateEditRoute) {
      return updateProjectUpdate({
        body: item.content.body,
        config,
        id,
        route: updateEditRoute,
        session,
      })
    }
    return updatePost({
      body: item.content.body,
      config,
      id,
      session,
      title: item.content.metadata.title || undefined,
    })
  }
  if (item.kind === 'project-update') {
    return postProjectUpdate({
      body: item.content.body,
      config,
      session,
    })
  }
  if (item.kind === 'project-discussion') {
    return postProjectDiscussion({
      body: item.content.body,
      config,
      session,
      title: item.title,
    })
  }
  if (item.kind === 'project-claim') {
    return postProjectClaim({
      body: item.content.body,
      config,
      imagePrompt: item.content.metadata.image_prompt ?? null,
      session,
      title: item.title,
    })
  }

  return postProjectVote({
    autoPassIfNoResponses: parseOptionalBoolean(
      item.content.metadata.auto_pass_if_no_responses,
      'auto_pass_if_no_responses',
    ),
    binding: parseOptionalBoolean(item.content.metadata.binding, 'binding'),
    closesAt: item.content.metadata.closes_at ?? null,
    config,
    session,
    title: item.title,
  })
}

const state = await readJsonFile<PostedState>(statePath)
state.postEdits ??= []
state.updateComments ??= []
state.biosPings ??= []
const schedule = await readJsonFile<unknown>(schedulePath)
const updateEditRoute = (schedule as { updateEditRoute?: string | null })
  .updateEditRoute ?? null
const order = scheduleOrder(schedule)
const errors: string[] = []
const dueItems: ScheduledItem[] = []

for (const source of sources) {
  const contents = await readMarkdownDirectory(resolve(root, source.directory))
  const alreadyPosted = postedSlugs(state, source.bucket)

  for (const content of contents) {
    const slug = content.metadata.slug
    const isPosted = slug !== undefined && alreadyPosted.has(slug)
    errors.push(...validateContent({ content, isPosted, source }))

    const key = scheduledKey(content.metadata)
    if (!slug || isPosted || !key) continue

    dueItems.push({
      bucket: source.bucket,
      content,
      kind: source.kind,
      kindPriority: kindPriority(source.kind),
      order: order.get(slug) ?? Number.MAX_SAFE_INTEGER,
      scheduledKey: key,
      slug,
      title: content.metadata.title ?? '',
    })
  }
}

if (errors.length > 0) {
  throw new Error(`Schedule validation failed:\n${errors.join('\n')}`)
}

const due = dueItems
  .filter(isDue)
  .sort(
    (left, right) =>
      left.kindPriority - right.kindPriority ||
      left.scheduledKey.localeCompare(right.scheduledKey) ||
      left.order - right.order ||
      left.slug.localeCompare(right.slug),
  )

if (dryRun) {
  console.log(
    JSON.stringify(
      {
        due: due.map((item) => ({
          kind: item.kind,
          scheduledKey: item.scheduledKey,
          slug: item.slug,
        })),
        pending: dueItems.length,
      },
      null,
      2,
    ),
  )
  process.exit(0)
}

const next = due[0]
if (!next) {
  console.log('No due, unposted project content found.')
  process.exit(0)
}

// Spacing: never publish within minHoursBetweenPosts of the last post or edit,
// so a backlog (missed runs, several due items) drains one a day instead of
// one an hour.
const { ok: spaced, hoursSince, minHours } = spacingStatus(
  state,
  schedule as { minHoursBetweenPosts?: number },
)
if (!spaced && next.kind !== 'bios-ping') {
  console.log(
    `Holding ${next.slug}: last post was ${hoursSince.toFixed(1)}h ago (minimum ${minHours}h).`,
  )
  process.exit(0)
}

const baseConfig = await readJsonFile<ProjectConfig>(configPath)
// The project this item belongs to: a comment, ping or edit goes where the
// ledger recorded its target; a new post goes to its `project:` (or the default).
const targetRow = (slug: string | undefined) =>
  slug
    ? (['projectUpdates', 'projectDiscussions', 'projectClaims'] as const)
        .map((b) => state[b].find((r) => r.slug === slug))
        .find(Boolean)
    : undefined
const itemProjectId =
  next.kind === 'update-comment' || next.kind === 'bios-ping' || next.kind === 'post-edit'
    ? (targetRow(next.content.metadata.target)?.projectId ?? baseConfig.project.id)
    : projectIdForPost(await loadProjects(root), baseConfig, next.content.metadata.project)
const config = withProject(baseConfig, itemProjectId)
const session = await createOpenlabsSession(config)
const result = await publishItem({ config, item: next, session })

// Threads (claims, discussions) are created as drafts. A new one is published
// straight away with the MCP tool publish_post and read back (public, status
// "published"). If that fails the row is recorded as a draft, the run fails,
// and manual-ops publish-drafts retries it.
const isNewThread = next.kind === 'project-claim' || next.kind === 'project-discussion'
const isThread =
  isNewThread || (next.kind === 'post-edit' && !editTarget(next.content.metadata.target)?.isUpdate)
let status = isThread ? await getPostStatus({ config, id: result.id, session }) : 'published'
let publishCheck: { ok: boolean; detail: string } | undefined
if (isNewThread && status !== 'published') {
  try {
    const mcp = await connectMcp(config, 'post-due')
    const published = await publishThread(mcp, config, result.id, (id) =>
      getPostStatus({ config, id, session: mcp.session }),
    )
    status = published.status
    publishCheck = {
      ok: published.verified,
      detail: `publish_post: status "${published.status}", public ${published.isPublic}`,
    }
  } catch (error) {
    publishCheck = { ok: false, detail: `publish_post failed: ${(error as Error).message.slice(0, 300)}` }
  }
}

// Read back: confirm the edit, update or comment is live with the text sent.
// New threads are drafts (not public); their status above is the check.
const target = next.kind === 'post-edit' ? editTarget(next.content.metadata.target) : undefined
const readBackKind =
  next.kind === 'post-edit' ? (target?.isUpdate ? 'update' : 'thread-edit')
  : next.kind === 'project-update' ? 'update'
  : next.kind === 'update-comment' ? 'update-comment'
  : next.kind === 'bios-ping'
    ? pingTarget(next.content.metadata.target)?.isUpdate ? 'update-comment' : 'thread-comment'
  : undefined
const check = publishCheck ?? (readBackKind
  ? await readBack({
      body: next.content.body,
      config,
      id: next.kind === 'post-edit' ? target!.id : result.id,
      kind: readBackKind,
      updateId:
        next.kind === 'update-comment'
          ? state.projectUpdates.find((r) => r.slug === next.content.metadata.target)?.openlabsId
          : next.kind === 'bios-ping'
            ? pingTarget(next.content.metadata.target)?.id
            : undefined,
    })
  : undefined)

state[next.bucket].push({
  slug: next.slug,
  openlabsId: result.id,
  projectId: result.project_id,
  postedBy: result.author?.handle ?? 'unknown',
  status,
  postedAt: new Date().toISOString(),
  ...(check ? { verified: check.ok } : {}),
  ...(next.kind === 'post-edit' || next.kind === 'update-comment' || next.kind === 'bios-ping'
    ? { target: next.content.metadata.target }
    : {}),
})
if (status !== 'published') {
  const note = `${next.slug} (${result.id}) is "${status}" on OpenLabs: run manual-ops publish-drafts.`
  console.log(process.env.GITHUB_ACTIONS ? `::warning::${note}` : `WARNING ${note}`)
}
await writeJsonFile(statePath, state)
if (check && !check.ok) {
  // Recorded in the ledger (so it is not posted again), but the run fails so
  // a human sees it.
  const note = `${next.slug}: read-back failed: ${check.detail}`
  console.log(process.env.GITHUB_ACTIONS ? `::error::${note}` : `ERROR ${note}`)
  process.exitCode = 1
} else if (check) {
  console.log(`Read back: ${check.detail}`)
}

console.log(
  JSON.stringify(
    {
      id: result.id,
      kind: next.kind,
      projectId: result.project_id,
      slug: next.slug,
    },
    null,
    2,
  ),
)
