import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export interface ContentFile {
  body: string
  metadata: Record<string, string>
  path: string
}

export interface PostedRow {
  slug: string
  openlabsId: string
  projectId: string
  postedBy: string
  /** OpenLabs status read back after create; threads start as "draft". */
  status?: string
  postedAt?: string
  /** Read back from the public API after publishing and matched what was sent. */
  verified?: boolean
  /** For postEdits and updateComments rows: the slug of the target post. */
  target?: string
}

export interface PostedState {
  projectClaims: PostedRow[]
  projectDiscussions: PostedRow[]
  projectVotes: PostedRow[]
  projectUpdates: PostedRow[]
  /** In-place edits of existing threads; openlabsId is the edited post. */
  postEdits: PostedRow[]
  /** Correction comments under project updates; openlabsId is the comment. */
  updateComments: PostedRow[]
  /** Questions to the @bios research agent, posted as comments; not feed content. */
  biosPings: PostedRow[]
}

export async function readJsonFile<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, 'utf8')) as T
}

export async function writeJsonFile(path: string, value: unknown) {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`)
}

export function parseMarkdownFile(path: string, source: string): ContentFile {
  if (!source.startsWith('---\n')) {
    return { body: source.trim(), metadata: {}, path }
  }

  const end = source.indexOf('\n---\n', 4)
  if (end === -1) {
    throw new Error(`Missing closing frontmatter in ${path}`)
  }

  const metadata: Record<string, string> = {}
  for (const line of source.slice(4, end).split('\n')) {
    const separator = line.indexOf(':')
    if (separator === -1) continue
    metadata[line.slice(0, separator).trim()] = line
      .slice(separator + 1)
      .trim()
  }

  return {
    body: source.slice(end + 5).trim(),
    metadata,
    path,
  }
}

export async function readMarkdownDirectory(path: string): Promise<ContentFile[]> {
  const names = await readdir(path)
  const markdownNames = names
    .filter((name) => name.endsWith('.md'))
    .sort((a, b) => a.localeCompare(b))

  return Promise.all(
    markdownNames.map(async (name) => {
      const filePath = join(path, name)
      return parseMarkdownFile(filePath, await readFile(filePath, 'utf8'))
    }),
  )
}

/**
 * Hours since the last post or edit in the ledger, and the minimum gap from
 * config/schedule.json. Every posting path (scheduled or manual) checks this.
 */
export function spacingStatus(
  state: PostedState,
  schedule: { minHoursBetweenPosts?: number },
  now = Date.now(),
): { ok: boolean; hoursSince: number; minHours: number } {
  const minHours = schedule.minHoursBetweenPosts ?? 0
  // @bios pings are questions to an agent, not publications: they do not
  // count toward the spacing between posts, edits and corrections.
  const last = Object.entries(state)
    .filter(([bucket]) => bucket !== 'biosPings')
    .flatMap(([, rows]) => rows as PostedRow[])
    .map((row) => (row.postedAt ? Date.parse(row.postedAt) : Number.NaN))
    .filter((t) => !Number.isNaN(t))
    .reduce((a, b) => Math.max(a, b), 0)
  const hoursSince = (now - last) / 3_600_000
  return { ok: minHours <= 0 || hoursSince >= minHours, hoursSince, minHours }
}
