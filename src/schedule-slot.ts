// Print the next valid scheduled_date for a new item.
//
//   pnpm schedule:slot new        a new post (claim, discussion, update, vote)
//   pnpm schedule:slot edit       an in-place edit (content/post-edits/)
//   pnpm schedule:slot comment    a correction comment (content/update-comments/)
//   ... --after YYYY-MM-DD        start looking after this date (default: today)
//
// Rules: one item a day; new posts at least newPostIntervalDays apart
// (config/schedule.json). Times are always 17:00:00 Europe/Berlin.
import { labRoot } from './lib/kit.js'
import { resolve } from 'node:path'
import { type PostedState, readJsonFile, readMarkdownDirectory } from './lib/content.js'
import { type SlotKind, nextSlot } from './lib/schedule.js'

const root = labRoot()
const args = process.argv.slice(2)
const kind = args[0] as SlotKind
if (!['new', 'edit', 'comment'].includes(kind)) {
  throw new Error('usage: pnpm schedule:slot new|edit|comment [--after YYYY-MM-DD]')
}
const afterIndex = args.indexOf('--after')
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date())
const after = afterIndex >= 0 ? args[afterIndex + 1] : today

const schedule = await readJsonFile<{ newPostIntervalDays?: number }>(resolve(root, 'config/schedule.json'))
const state = await readJsonFile<PostedState>(resolve(root, 'state/posted.json'))

const dirs: Array<{ dir: string; bucket: keyof PostedState; isNew: boolean }> = [
  { dir: 'content/project-updates', bucket: 'projectUpdates', isNew: true },
  { dir: 'content/project-discussions', bucket: 'projectDiscussions', isNew: true },
  { dir: 'content/project-claims', bucket: 'projectClaims', isNew: true },
  { dir: 'content/project-votes', bucket: 'projectVotes', isNew: true },
  { dir: 'content/post-edits', bucket: 'postEdits', isNew: false },
  { dir: 'content/update-comments', bucket: 'updateComments', isNew: false },
]

const occupiedDates: string[] = []
const newPostDates: string[] = []
for (const { dir, bucket, isNew } of dirs) {
  const rows = state[bucket] ?? []
  const posted = new Set(rows.map((r) => r.slug))
  if (isNew) newPostDates.push(...rows.map((r) => r.postedAt?.slice(0, 10)).filter((d): d is string => Boolean(d)))
  for (const file of await readMarkdownDirectory(resolve(root, dir)).catch(() => [])) {
    const date = file.metadata.scheduled_date
    if (!date || posted.has(file.metadata.slug ?? '')) continue
    occupiedDates.push(date)
    if (isNew) newPostDates.push(date)
  }
}

const date = nextSlot({
  after,
  kind,
  newPostDates,
  newPostIntervalDays: schedule.newPostIntervalDays ?? 1,
  occupiedDates,
})
console.log(`scheduled_date: ${date}\nscheduled_time: 17:00:00\ntimezone: Europe/Berlin`)
