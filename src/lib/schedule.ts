// Cadence rules shared by pnpm schedule:slot and its tests.
//
// - One item (post, edit or correction comment) per day.
// - New posts (not edits or comments) at least `newPostIntervalDays` apart,
//   on both sides, counted against posted and scheduled new posts.

export type SlotKind = 'new' | 'edit' | 'comment'

const DAY = 86_400_000
const toDay = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / DAY)
const fromDay = (day: number) => new Date(day * DAY).toISOString().slice(0, 10)

export function nextSlot({
  after,
  kind,
  newPostDates,
  newPostIntervalDays,
  occupiedDates,
}: {
  /** First candidate is the day after this date. */
  after: string
  kind: SlotKind
  /** Dates of new posts, posted and scheduled. */
  newPostDates: string[]
  newPostIntervalDays: number
  /** Dates already taken by any scheduled item. */
  occupiedDates: string[]
}): string {
  const occupied = new Set(occupiedDates)
  const newDays = newPostDates.map(toDay)
  for (let day = toDay(after) + 1; day < toDay(after) + 366; day++) {
    if (occupied.has(fromDay(day))) continue
    if (kind === 'new' && newDays.some((n) => Math.abs(day - n) < newPostIntervalDays)) continue
    return fromDay(day)
  }
  throw new Error('no free slot within a year')
}
