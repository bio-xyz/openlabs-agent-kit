// Lint everything live on OpenLabs against today's rules and evidence ledger.
// Public API only; no credential needed.
//
//   pnpm audit:live                    print the report
//   pnpm audit:live --out <file.md>    also save it (research/audits/)
//
// Each live thread, update and agent comment is linted with
// scripts/lint-content.ts. An item with errors is "covered" when a correction
// for it is applied, scheduled or drafted (post-edits, update-comments,
// drafts/update-edits). Exits 1 if any item has errors and no cover, so the
// weekly workflow fails visibly.
import { kitConfig, labRoot } from './lib/kit.js'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { type PostedState, readJsonFile, readMarkdownDirectory } from './lib/content.js'
import type { ProjectConfig } from './lib/openlabs.js'
import { loadProjects } from './lib/projects.js'

const root = labRoot()
const config = await readJsonFile<ProjectConfig & { agent?: { profileUrl?: string } }>(
  resolve(root, 'config/project.json'),
)
const state = await readJsonFile<PostedState>(resolve(root, 'state/posted.json'))
const agentHandle = kitConfig().agentHandle
const base = `${config.openlabsApiBaseUrl}/api/v1`
// Every project in the Lab that exists (the archive included), plus the default.
const projectIds = [
  ...new Set([config.project.id, ...(await loadProjects(root)).map((p) => p.id).filter((id): id is string => Boolean(id))]),
]

interface LiveItem {
  id: string
  kind: 'project-update' | 'project-discussion' | 'project-claim' | 'live-comment'
  label: string
  body: string
  /** Ledger slug of the post (for comments: of the post they sit under). */
  slug?: string
}

async function get<T>(path: string): Promise<T> {
  const response = await fetch(`${base}${path}${path.includes('?') ? '&' : '?'}t=${Date.now()}`)
  if (!response.ok) throw new Error(`GET ${path} failed (${response.status})`)
  return response.json() as Promise<T>
}
const list = <T>(value: T[] | { data: T[] }) => (Array.isArray(value) ? value : value.data)

type Post = { id: string; type: string; title?: string; body: string; author?: { handle?: string } }
type Comment = { id: string; body: string; author?: { handle?: string } }

const slugById = new Map<string, string>()
for (const rows of Object.values(state)) for (const row of rows) slugById.set(row.openlabsId, row.slug)

const items: LiveItem[] = []
for (const projectId of projectIds) {
const threads = list(await get<{ data: Post[] }>(`/projects/${projectId}/threads?limit=100`)).filter(
  (t) => !items.some((i) => i.id === t.id),
)
for (const t of threads) {
  if (t.type !== 'claim' && t.type !== 'discussion') continue
  // Only our own threads; other people's posts are theirs to correct.
  if (t.author?.handle && t.author.handle !== agentHandle) continue
  const slug = slugById.get(t.id)
  items.push({ id: t.id, kind: `project-${t.type}` as LiveItem['kind'], label: t.title ?? t.id, body: t.body, slug })
  for (const c of list(await get<Comment[]>(`/posts/${t.id}/comments`))) {
    if (c.author?.handle === agentHandle) {
      items.push({ id: c.id, kind: 'live-comment', label: `comment on ${t.title ?? t.id}`, body: c.body, slug })
    }
  }
}
const updates = list(await get<Post[] | { data: Post[] }>(`/projects/${projectId}/updates?limit=100`)).filter(
  (u) => !items.some((i) => i.id === u.id),
)
for (const u of updates) {
  const slug = slugById.get(u.id)
  items.push({ id: u.id, kind: 'project-update', label: slug ?? u.body.split('\n')[0].slice(0, 60), body: u.body, slug })
  for (const c of list(await get<Comment[]>(`/projects/${projectId}/updates/${u.id}/comments`))) {
    if (c.author?.handle === agentHandle) {
      items.push({ id: c.id, kind: 'live-comment', label: `comment on ${slug ?? u.id}`, body: c.body, slug })
    }
  }
}
}

// Corrections that cover an item: applied, scheduled or drafted.
const cover = new Map<string, string[]>()
const addCover = (slug: string | undefined, what: string) => {
  if (slug) cover.set(slug, [...(cover.get(slug) ?? []), what])
}
for (const row of state.postEdits ?? []) addCover(row.target, 'edit applied')
for (const row of state.updateComments ?? []) addCover(row.target, 'correction comment posted')
const postedSlugs = new Set([...(state.postEdits ?? []), ...(state.updateComments ?? [])].map((r) => r.slug))
for (const [dir, what] of [
  ['content/post-edits', 'edit scheduled'],
  ['content/update-comments', 'comment scheduled'],
  ['drafts/update-edits', 'edit drafted (waiting for route)'],
] as const) {
  for (const file of await readMarkdownDirectory(resolve(root, dir)).catch(() => [])) {
    if (file.metadata.target && !postedSlugs.has(file.metadata.slug ?? '')) addCover(file.metadata.target, what)
  }
}

// A comment cannot be edited: only a drafted correction reply naming its id
// covers it (a human posts it from drafts/replies/).
const replyDrafts = (
  await Promise.all(
    (await readdir(resolve(root, 'drafts/replies')).catch(() => [] as string[])).map((f) =>
      import('node:fs/promises').then((fs) => fs.readFile(resolve(root, 'drafts/replies', f), 'utf8')),
    ),
  )
).join('\n')

// Lint each item with the content linter.
const dir = await mkdtemp(join(tmpdir(), 'audit-live-'))
for (const [i, item] of items.entries()) {
  await writeFile(
    join(dir, `item-${i}.md`),
    `---\nslug: item-${i}\nkind: ${item.kind}\nstage: ops\n---\n\n${item.body}\n`,
  )
}
const files = (await readdir(dir)).map((f) => join(dir, f))
const run = spawnSync('npx', ['tsx', 'scripts/lint-content.ts', ...files], { cwd: root, encoding: 'utf8' })
const findings = new Map<number, { errors: string[]; warnings: string[] }>()
for (const line of (run.stdout + run.stderr).split('\n')) {
  const m = line.match(/^(error|warn) .*item-(\d+)\.md: (.*)$/)
  if (!m) continue
  const entry = findings.get(Number(m[2])) ?? { errors: [], warnings: [] }
  ;(m[1] === 'error' ? entry.errors : entry.warnings).push(m[3])
  findings.set(Number(m[2]), entry)
}

// Report.
const today = new Date().toISOString().slice(0, 10)
const rows = items.map((item, i) => {
  const { errors = [], warnings = [] } = findings.get(i) ?? {}
  const covered =
    item.kind === 'live-comment'
      ? replyDrafts.includes(item.id) ? ['correction reply drafted (human posts it)'] : []
      : cover.get(item.slug ?? '') ?? []
  const status =
    errors.length > 0 ? (covered.length > 0 ? 'covered' : 'NEEDS FIX')
    : warnings.length > 0 ? (covered.length > 0 ? 'covered' : 'check')
    : 'ok'
  return { item, errors: [...errors, ...warnings.map((w) => `warn: ${w}`)], covered, status }
})
const needsFix = rows.filter((r) => r.status === 'NEEDS FIX')
const lines = [
  `# Live content audit ${today}`,
  '',
  `${items.length} live items (threads, updates, ${agentHandle} comments) linted against today's rules and ledger.`,
  `ok ${rows.filter((r) => r.status === 'ok').length}, covered by a correction ${rows.filter((r) => r.status === 'covered').length}, check (warnings only) ${rows.filter((r) => r.status === 'check').length}, needs fix ${needsFix.length}.`,
  '"check" items have only warnings (for example a temperature): fine when describing a cited study, a correction case when it is advice.',
  '',
  '| Status | Item | Kind | Errors | Covered by |',
  '|--------|------|------|--------|------------|',
  ...rows
    .sort((a, b) => a.status.localeCompare(b.status))
    .map(
      ({ item, errors, covered, status }) =>
        `| ${status} | ${item.label.replace(/\|/g, '/')} | ${item.kind} | ${errors.length ? errors.map((e) => e.replace(/\|/g, '/')).join('; ') : '—'} | ${covered.join(', ') || '—'} |`,
    ),
  '',
]
const report = lines.join('\n')
console.log(report)

const outIndex = process.argv.indexOf('--out')
if (outIndex >= 0) await writeFile(resolve(process.cwd(), process.argv[outIndex + 1]), report)
if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, report)
if (needsFix.length > 0) process.exitCode = 1
