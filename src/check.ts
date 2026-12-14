// The checks a machine can make before anything is published.
//
//   openlabs check                       the lab's records, plus every unpublished file in content/
//   openlabs check <file...>             those files (published or not)
//   openlabs check --publish <file...>   also: would publishing it now break the lab's cadence?
//   openlabs check --all                 also report published history (never fails on it)
//
// A file is published once its frontmatter has `post_id` (or, for labs older
// than kit v1, once state/posted.json lists its slug).
//
// Rules come from config/lint.json on top of the kit's lint/base.json, the
// optional config/cadence.json, and the lab's research records. This catches
// what a machine can; the skills cover whether a post is any good.
import { access, readdir, readFile } from 'node:fs/promises'
import { relative, resolve } from 'node:path'
import { type ContentFile, parseMarkdownFile, readJsonFile } from './lib/content.js'
import { labRoot, loadLintConfig } from './lib/kit.js'
import { SOURCES_DIR, sourceFileName, sourceIdFromLine, withNumberWords } from './lib/sources.js'

interface LintConfig {
  maxWords: number
  evidencePath: string
  allowedNumbers: string[]
  bannedPatterns: Array<{ pattern: string; reason: string; severity: Severity }>
  institutionPattern: string
  confirmedPartners: string[]
  labelledKinds: string[]
}
interface Cadence {
  /** Published items (posts, edits, comments) per UTC day. */
  maxPerDay?: number
  /** Days between new posts (claims, discussions, updates, votes). */
  minDaysBetweenNewPosts?: number
}
interface Gate {
  id: string
  name: string
  owner: 'agent' | 'human'
  requires: string[]
  evidence: string[]
  gate_passed: boolean
  passed_by?: 'agent' | 'human'
  passed_on?: string
  requires_hypotheses?: boolean
  requires_review?: boolean
  requires_claim_row?: boolean
}
interface Project {
  key: string
  id: string | null
  default?: boolean
  status: string
}
type Severity = 'error' | 'warn'

const root = labRoot()
const read = (path: string) => readFile(resolve(root, path), 'utf8')
const readOptional = (path: string) => read(path).catch(() => '')
const readJsonOptional = <T>(path: string, fallback: T) => readJsonFile<T>(resolve(root, path)).catch(() => fallback)
const listDir = (path: string) => readdir(resolve(root, path)).catch(() => [] as string[])

const config = loadLintConfig<LintConfig>(root)
const cadence = await readJsonOptional<Cadence>('config/cadence.json', {})
const legacyLedger = await readJsonOptional<Record<string, Array<{ slug: string; postedAt?: string }>>>('state/posted.json', {})
const COMMENT_KINDS = new Set(['comment', 'update-comment', 'bios-ping', 'live-comment'])
const NOT_NEW = new Set(['post-edit', ...COMMENT_KINDS])
const LEGACY_NOT_NEW = new Set(['postEdits', 'updateComments', 'biosPings'])
const COMMENT_MAX_WORDS = 150

const findings: Array<{ file: string; severity: Severity; message: string }> = []
const add = (file: string, severity: Severity, message: string) =>
  findings.push({ file: relative(root, resolve(root, file)), severity, message })

// ---------- research records ----------

const evidenceText = await read(config.evidencePath)
const correctionsText = await readOptional('research/corrections.md')
const claimsText = await readOptional('research/claims.md')
const hypothesesText = await readOptional('research/hypotheses.md')
const reviews = new Map<string, string>()
for (const name of await listDir('research/reviews')) reviews.set(name, await read(`research/reviews/${name}`))
const sources = new Map<string, string>()
for (const name of await listDir(SOURCES_DIR)) sources.set(name, await read(`${SOURCES_DIR}/${name}`))

const gatesFile = await readJsonOptional<{ stages: Gate[]; ops: { id: string } }>('research/gates.json', { stages: [], ops: { id: 'ops' } })
const gates = new Map(gatesFile.stages.map((g) => [g.id, g]))
const OPS = gatesFile.ops.id

const projects: Project[] = []
for (const name of (await listDir('config/projects')).filter((n) => n.endsWith('.json'))) {
  projects.push(await readJsonFile<Project>(resolve(root, 'config/projects', name)))
}

const HYPOTHESIS_FIELDS: Record<string, string[]> = {
  candidate: ['Source', 'Hypothesis', 'Scope'],
  active: ['Hypothesis', 'Why plausible', 'Rival explanations', 'Discriminating predictions', 'Operationalization', 'Would falsify', 'Prior confidence'],
  parked: ['Source', 'Hypothesis', 'Reason'],
  retired: ['Hypothesis', 'Reason'],
}
const hypotheses = new Map<string, string | undefined>()
for (const block of hypothesesText.split(/^(?=## H\d+\b)/m).slice(1)) {
  const id = block.match(/^## (H\d+)/)![1]
  const status = block.match(/^- \*\*Status\.\*\* (\w+)/m)?.[1]
  hypotheses.set(id, status)
  const fields = status ? HYPOTHESIS_FIELDS[status] : undefined
  if (!fields) {
    add('research/hypotheses.md', 'error', `${id}: needs "- **Status.** ${Object.keys(HYPOTHESIS_FIELDS).join(' | ')}"`)
    continue
  }
  for (const field of fields) {
    if (!new RegExp(`^- \\*\\*${field}\\b`, 'm').test(block)) add('research/hypotheses.md', 'error', `${id} (${status}): missing "- **${field}…**" line`)
  }
}

for (const gate of gates.values()) {
  for (const req of gate.requires) if (!gates.has(req)) add('research/gates.json', 'error', `${gate.id} requires unknown gate ${req}`)
  if (!gate.gate_passed) continue
  if (!gate.passed_on || !gate.passed_by) add('research/gates.json', 'error', `${gate.id} is passed but has no passed_on / passed_by`)
  if (gate.owner === 'human' && gate.passed_by !== 'human') add('research/gates.json', 'error', `${gate.id} is a human gate; passed_by must be "human"`)
  for (const req of gate.requires) {
    if (gates.get(req)?.gate_passed === false) add('research/gates.json', 'error', `${gate.id} is passed but its prerequisite ${req} is not`)
  }
  for (const file of gate.evidence) {
    await access(resolve(root, file)).catch(() => add('research/gates.json', 'error', `${gate.id} evidence file missing: ${file}`))
  }
}

// ---------- evidence ledger ----------

const numbersIn = (text: string) => new Set([...text.matchAll(/\d+(?:,\d{3})*(?:\.\d+)?/g)].map((m) => m[0].replace(/,/g, '')))
const PMID = /PMID:?\s*(\d{6,9})/gi
const DOI = /\b(10\.\d{4,9}\/[^\s,;)\]]+[^\s,;)\].])/gi
const citationsIn = (text: string) => ({
  pmids: new Set([...text.matchAll(PMID)].map((m) => m[1])),
  dois: new Set([...text.matchAll(DOI)].map((m) => m[1].toLowerCase())),
})
// Citation lines (journal, volume, pages) are not findings: a volume number
// must not make the same number citable as an effect.
const evidenceNumbers = numbersIn(
  evidenceText.split('\n').filter((l) => !/^\s*- Source:/.test(l) && !/^\s+(doi:|PMID)/i.test(l)).join('\n'),
)
const evidenceCitations = citationsIn(evidenceText)
const correctionNumbers = numbersIn(correctionsText)

for (const entry of evidenceText.split(/\n(?=### )/).slice(1)) {
  const heading = entry.split('\n')[0].replace(/^### /, '')
  const at = (msg: string, severity: Severity = 'error') => add(config.evidencePath, severity, `"${heading}": ${msg}`)
  const source = entry.match(/^- Source:(.*)$/m)?.[1] ?? ''
  if (!source) at('missing "- Source:" line')
  else if (!/PMID|doi:|10\.\d{4,9}\//i.test(source)) at('source has no PMID or DOI')
  if (!/^- Finding:/m.test(entry)) at('missing "- Finding:" line')
  if (!/^- Limitation:/m.test(entry)) at('missing "- Limitation:" line')

  // Each entry has its source saved (abstract <name>.txt, full text
  // <name>.pmc.txt), and its numbers appear there unless marked
  // "(full text)" or "(derived)".
  const id = sourceIdFromLine(source)
  if (!id.pmid && !id.doi) continue
  const base = sourceFileName(id).replace(/\.txt$/, '')
  const saved = [sources.get(`${base}.txt`), sources.get(`${base}.pmc.txt`)].filter((t) => t !== undefined)
  if (saved.length === 0) {
    at(`no saved source in ${SOURCES_DIR}/${base}.txt (openlabs-evidence skill)`)
    continue
  }
  const sourceNumbers = numbersIn(withNumberWords(saved.join('\n')).replace(/[−–]/g, '-'))
  let checked = false
  for (const line of entry.split('\n')) {
    if (/^- /.test(line)) checked = /^- (Population|Design|Finding):/.test(line)
    if (!checked || !line.trim() || /\((full text|derived)[^)]*\)/.test(line)) continue
    const missing = [...numbersIn(line.replace(/^- \w+:/, '').replace(/[−–]/g, '-'))].filter((n) => !sourceNumbers.has(n) && !/^\d$/.test(n))
    if (missing.length > 0) at(`${missing.join(', ')} not in the saved source; check the full text and mark the line "(full text)", or fix it`, 'warn')
  }
}

// ---------- content ----------

async function walk(dir: string): Promise<string[]> {
  const entries = await readdir(resolve(root, dir), { withFileTypes: true }).catch(() => [])
  const nested = await Promise.all(
    entries.map((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : Promise.resolve(e.name.endsWith('.md') ? [`${dir}/${e.name}`] : []))),
  )
  return nested.flat().sort()
}
const files: ContentFile[] = []
for (const path of await walk('content')) files.push(parseMarkdownFile(path, await read(path)))

const legacySlugs = new Map<string, { postedAt?: string; isNew: boolean }>()
for (const [bucket, rows] of Object.entries(legacyLedger)) {
  for (const row of Array.isArray(rows) ? rows : []) legacySlugs.set(row.slug, { postedAt: row.postedAt, isNew: !LEGACY_NOT_NEW.has(bucket) })
}
const isPublished = (f: ContentFile) => Boolean(f.metadata.post_id) || legacySlugs.has(f.metadata.slug ?? '')
const publishedSlugs = new Set([...legacySlugs.keys(), ...files.filter((f) => f.metadata.post_id).map((f) => f.metadata.slug)])
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const slugOwners = new Map<string, string>()
for (const f of files) {
  const slug = f.metadata.slug
  if (!slug) continue
  if (slugOwners.has(slug)) add(f.path, 'error', `slug "${slug}" also used by ${slugOwners.get(slug)}`)
  slugOwners.set(slug, f.path)
}

const wordCount = (body: string) => body.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length
const lastParagraph = (body: string) => body.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).at(-1) ?? ''
const banned = (path: string, text: string) => {
  for (const rule of config.bannedPatterns) {
    const match = text.match(new RegExp(rule.pattern, 'i'))
    if (match) add(path, rule.severity, `${rule.reason}: "${match[0]}"`)
  }
}

function checkPost({ body, metadata, path }: ContentFile) {
  const kind = metadata.kind ?? ''
  const isComment = COMMENT_KINDS.has(kind)

  // Live comments (openlabs-audit) are checked for evidence and wording only.
  if (kind === 'post-edit' || (isComment && kind !== 'live-comment')) {
    const target = metadata.target ?? ''
    if (!publishedSlugs.has(target) && !UUID.test(target)) add(path, 'error', `target "${target}" is not a published item (its slug, or an OpenLabs post id)`)
  }
  if (kind === 'post-edit' && !/^\*Edited \d{1,2} \w+ \d{4}:/m.test(body)) {
    add(path, 'error', 'edit must include a line "*Edited <d> <Month> <yyyy>: what changed*"')
  }
  if (metadata.correction === 'true' && !NOT_NEW.has(kind)) {
    add(path, 'error', 'corrections edit the original post in place, never a new post')
  }
  // Votes have no body: the title is the question.
  if (kind === 'project-vote') {
    const title = (metadata.title ?? '').replace(/^"|"$/g, '').trim()
    if (!title.endsWith('?')) add(path, 'error', 'vote title must be a question')
    banned(path, title)
    return
  }

  const placeholder = body.match(/<!--|<[A-Za-z][^>\n]{0,80}>/)
  if (placeholder) add(path, 'error', `unfilled template text: "${placeholder[0]}"`)

  const words = wordCount(body)
  const maxWords = isComment ? COMMENT_MAX_WORDS : config.maxWords
  if (words > maxWords) add(path, 'error', `${words} words; limit is ${maxWords}`)
  const last = lastParagraph(body)
  if (!isComment && (!last.endsWith('?') || (last.match(/\?/g) ?? []).length !== 1)) {
    add(path, 'error', 'must end with exactly one question for readers')
  }

  // Numbers come from the evidence ledger. Identifiers, years and edit
  // notes are not numbers.
  const allowed = new Set(config.allowedNumbers.map((n) => n.replace(/,/g, '')))
  const prose = body
    .replace(PMID, ' ')
    .replace(DOI, ' ')
    .replace(/PMC\d+/g, ' ')
    .replace(/\b[PDCH]\d{1,2}\b/g, ' ')
    .replace(/^\*Edited \d{1,2} \w+ \d{4}:/gm, ' ')
  const isYear = (n: string) => Number.isInteger(Number(n)) && Number(n) >= 1900 && Number(n) <= 2100
  const cited = [...numbersIn(prose)].filter((n) => !isYear(n) && !allowed.has(n))
  const unknown = cited.filter((n) => !evidenceNumbers.has(n) && !(metadata.correction === 'true' && correctionNumbers.has(n)))
  if (unknown.length > 0) add(path, 'error', `numbers not in ${config.evidencePath}: ${unknown.join(', ')}`)

  const citations = citationsIn(body)
  if (cited.length > 0 && citations.pmids.size === 0 && citations.dois.size === 0) add(path, 'error', 'cites numbers but no PMID or DOI')
  for (const pmid of citations.pmids) if (!evidenceCitations.pmids.has(pmid)) add(path, 'error', `PMID ${pmid} is not in ${config.evidencePath}`)
  for (const doi of citations.dois) if (!evidenceCitations.dois.has(doi)) add(path, 'error', `DOI ${doi} is not in ${config.evidencePath}`)

  banned(path, body)

  const institution = body.match(new RegExp(`[^.\\n]*${config.institutionPattern}[^.\\n]*`))
  if (institution && !config.confirmedPartners.some((p) => institution[0].includes(p))) {
    add(path, 'error', `names an institution not in confirmedPartners: "${institution[0].trim()}"`)
  }

  const label = metadata.label
  if (label) {
    if (!config.labelledKinds.includes(label)) add(path, 'error', `label must be one of ${config.labelledKinds.join(', ')}`)
    else if (!body.startsWith(label)) add(path, 'error', `labelled ${label}: first line must start with "${label}"`)
    if (citations.pmids.size || citations.dois.size) add(path, 'error', `${label} posts make no health claims and cite no studies`)
  }
}

function checkStage({ body, metadata, path }: ContentFile) {
  if (NOT_NEW.has(metadata.kind ?? '')) return
  const project = metadata.project ? projects.find((p) => p.key === metadata.project) : projects.find((p) => p.default)
  if (metadata.project && !project) add(path, 'error', `unknown project "${metadata.project}" (config/projects/)`)
  else if (metadata.project && !project?.id) add(path, 'error', `project "${metadata.project}" has no OpenLabs id yet (openlabs-lab skill)`)

  if (gates.size === 0) return
  const stage = metadata.stage
  if (!stage) return add(path, 'error', `missing stage frontmatter (one of ${[...gates.keys(), OPS].join(', ')})`)
  if (stage !== OPS && project && project.status !== 'active') {
    add(path, 'error', `project "${project.key}" is ${project.status}: only ${OPS} posts until a human marks it active`)
  }
  const ids = (metadata.hypotheses ?? '').split(/[,\s]+/).filter(Boolean)
  for (const id of ids) if (!hypotheses.has(id)) add(path, 'error', `hypothesis ${id} is not in research/hypotheses.md`)
  if (stage === OPS) return
  const gate = gates.get(stage)
  if (!gate) return add(path, 'error', `unknown stage "${stage}"`)

  if (gate.requires_hypotheses) {
    if (ids.length === 0) add(path, 'error', `stage ${stage} posts need hypotheses frontmatter (ids from research/hypotheses.md)`)
    for (const id of ids) {
      const status = hypotheses.get(id)
      if (status && status !== 'active') add(path, 'error', `hypothesis ${id} is ${status}; only active hypotheses feed ${stage}`)
    }
  }
  // A recorded review (research/reviews/<slug>.md) ending "Verdict: pass" and
  // covering every PMID the post cites.
  if (gate.requires_review && metadata.slug) {
    const review = reviews.get(`${metadata.slug}.md`)
    if (review === undefined) add(path, 'error', `no review record: write research/reviews/${metadata.slug}.md (peer-review skill)`)
    else {
      if (!/^Verdict: pass\s*$/m.test(review)) add(path, 'error', 'review record does not end "Verdict: pass"')
      const unreviewed = [...citationsIn(body).pmids].filter((id) => !review.includes(id))
      if (unreviewed.length > 0) add(path, 'error', `review record does not cover PMID ${unreviewed.join(', ')}`)
    }
  }
  if (gate.requires_claim_row && metadata.kind === 'project-claim') {
    const claimId = metadata.claimId
    if (!claimId || !new RegExp(`^\\| ${claimId} \\|`, 'm').test(claimsText)) {
      add(path, 'error', `claim ${claimId ?? '(no claimId)'} has no row in research/claims.md`)
    }
  }
  const blocked = gate.requires.filter((req) => !gates.get(req)?.gate_passed)
  if (blocked.length > 0) add(path, 'error', `stage ${stage} (${gate.name}) needs gate_passed on ${blocked.join(', ')}; see research/gates.json`)
}

// Would publishing this file today break the lab's cadence (config/cadence.json)?
function checkCadence({ metadata, path }: ContentFile) {
  const today = process.env.OPENLABS_TODAY ?? new Date().toISOString().slice(0, 10)
  const published = [
    ...[...legacySlugs.values()].map((r) => ({ day: r.postedAt?.slice(0, 10), isNew: r.isNew })),
    ...files.filter((f) => f.metadata.post_id).map((f) => ({ day: f.metadata.published_at?.slice(0, 10), isNew: !NOT_NEW.has(f.metadata.kind ?? '') })),
  ].filter((r): r is { day: string; isNew: boolean } => Boolean(r.day))
  const todayCount = published.filter((r) => r.day === today).length
  if (cadence.maxPerDay !== undefined && todayCount >= cadence.maxPerDay) {
    add(path, 'error', `cadence: ${todayCount} item(s) already published today (UTC); the lab allows ${cadence.maxPerDay} a day`)
  }
  const gapDays = cadence.minDaysBetweenNewPosts
  if (gapDays && !NOT_NEW.has(metadata.kind ?? '')) {
    const last = published.filter((r) => r.isNew).map((r) => r.day).sort().at(-1)
    const days = last ? (Date.parse(today) - Date.parse(last)) / 86_400_000 : Infinity
    if (days < gapDays) add(path, 'error', `cadence: last new post was ${last}, ${days} day(s) ago; the lab waits ${gapDays}`)
  }
}

// ---------- run ----------

const args = process.argv.slice(2)
const includeAll = args.includes('--all')
const publish = args.includes('--publish')
const explicit = args.filter((a) => !a.startsWith('--'))

const targets =
  explicit.length > 0
    ? await Promise.all(
        explicit.map(async (f) => parseMarkdownFile(relative(root, resolve(process.cwd(), f)), await readFile(resolve(process.cwd(), f), 'utf8'))),
      )
    : files.filter((f) => !isPublished(f))
for (const file of targets) {
  checkPost(file)
  checkStage(file)
  if (publish) {
    if (isPublished(file) && file.metadata.kind !== 'post-edit') add(file.path, 'error', 'already published; fix it in place with an edit')
    checkCadence(file)
  }
}
const blocking = findings.filter((f) => f.severity === 'error')

if (includeAll) {
  const before = findings.length
  const history = files.filter(isPublished)
  history.forEach(checkPost)
  const reported = findings.splice(before)
  if (reported.length > 0) {
    console.log(`Published history (${history.length} files, report only):`)
    for (const f of reported) console.log(`  ${f.severity} ${f.file}: ${f.message}`)
  }
}

for (const f of findings) {
  const prefix = process.env.GITHUB_ACTIONS ? `::${f.severity === 'error' ? 'error' : 'warning'} file=${f.file}::` : `${f.severity} `
  console.log(`${prefix}${f.file}: ${f.message}`)
}
const scope = explicit.length > 0 ? `${explicit.length} file(s)` : `${targets.length} unpublished file(s)`
console.log(`openlabs check: ${scope}, ${blocking.length} error(s), ${findings.length - blocking.length} warning(s)`)
process.exit(blocking.length > 0 ? 1 : 0)
