// Enforces the brief's post rules and the evidence discipline on content/.
//
//   pnpm lint:content            lint unposted files (fails on errors)
//   pnpm lint:content --all      also report posted history (never fails on it)
//   pnpm lint:content <file...>  lint specific files, posted or not
//
// Rules come from config/lint.json on top of the engine's lint/base.json. The agent's own checklist in AGENTS.md
// still applies: this catches what a machine can, not whether a post is good.
import { labRoot, loadLintConfig } from './lib/kit.js'
import { access, readdir, readFile } from 'node:fs/promises'
import { SOURCES_DIR, sourceFileName, sourceIdFromLine, withNumberWords } from './lib/sources.js'
import { basename, relative, resolve } from 'node:path'
import {
  type ContentFile,
  type PostedState,
  parseMarkdownFile,
  readJsonFile,
  readMarkdownDirectory,
} from './lib/content.js'
import { loadProjects } from './lib/projects.js'

interface LintConfig {
  maxWords: number
  schedule: { time: string; timezone: string }
  evidencePath: string
  allowedNumbers: string[]
  bannedPatterns: Array<{
    pattern: string
    reason: string
    severity: 'error' | 'warn'
  }>
  institutionPattern: string
  confirmedPartners: string[]
  labelledKinds: string[]
}

type Severity = 'error' | 'warn'
interface Finding {
  file: string
  severity: Severity
  message: string
}

const root = labRoot()
const config = loadLintConfig<LintConfig>(root)
const state = await readJsonFile<PostedState>(resolve(root, 'state/posted.json'))
const projects = await loadProjects(root)
state.postEdits ??= []
state.updateComments ??= []
state.biosPings ??= []
const COMMENT_MAX_WORDS = 150
const updateEditRoute =
  (await readJsonFile<{ updateEditRoute?: string | null }>(resolve(root, 'config/schedule.json')))
    .updateEditRoute ?? null
const newPostIntervalDays =
  (await readJsonFile<{ newPostIntervalDays?: number }>(resolve(root, 'config/schedule.json')))
    .newPostIntervalDays ?? 1
const evidenceText = await readFile(resolve(root, config.evidencePath), 'utf8')
const sourceTexts = new Map<string, string>()
for (const name of await readdir(resolve(root, SOURCES_DIR)).catch(() => [] as string[])) {
  sourceTexts.set(resolve(root, SOURCES_DIR, name), await readFile(resolve(root, SOURCES_DIR, name), 'utf8'))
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
  /** Posts at this stage must name active hypotheses. */
  requires_hypotheses?: boolean
  /** Posts at this stage need research/reviews/<slug>.md ending "Verdict: pass". */
  requires_review?: boolean
  /** Claim posts at this stage need a row in research/claims.md. */
  requires_claim_row?: boolean
}
const gatesPath = resolve(root, 'research/gates.json')
const gatesFile = await readJsonFile<{ stages: Gate[]; ops: { id: string } }>(gatesPath)
const gates = new Map(gatesFile.stages.map((g) => [g.id, g]))
const OPS = gatesFile.ops.id
// ---------- hypothesis funnel ----------
// Every record in research/hypotheses.md has a status. Only `active` records
// may feed claims (S3) and the protocol (S4).
const HYPOTHESIS_STATUSES = ['candidate', 'active', 'parked', 'retired'] as const
type HypothesisStatus = (typeof HYPOTHESIS_STATUSES)[number]
const REQUIRED_FIELDS: Record<HypothesisStatus, string[]> = {
  candidate: ['Source', 'Hypothesis', 'Scope'],
  active: [
    'Hypothesis',
    'Why plausible',
    'Rival explanations',
    'Discriminating predictions',
    'Operationalization',
    'Would falsify',
    'Prior confidence',
  ],
  parked: ['Source', 'Hypothesis', 'Reason'],
  retired: ['Hypothesis', 'Reason'],
}
const claimsText = await readFile(resolve(root, 'research/claims.md'), 'utf8')
const reviewTexts = new Map<string, string>()
for (const name of await readdir(resolve(root, 'research/reviews')).catch(() => [] as string[])) {
  reviewTexts.set(resolve(root, 'research/reviews', name), await readFile(resolve(root, 'research/reviews', name), 'utf8'))
}
const hypothesesPath = resolve(root, 'research/hypotheses.md')
const hypothesesText = await readFile(hypothesesPath, 'utf8')
const hypotheses = new Map<string, HypothesisStatus | undefined>()
for (const block of hypothesesText.split(/^(?=## H\d+\b)/m).slice(1)) {
  const id = block.match(/^## (H\d+)/)?.[1] as string
  const status = block.match(/^- \*\*Status\.\*\* (\w+)/m)?.[1] as HypothesisStatus | undefined
  hypotheses.set(id, status)
}
const hypothesisIds = new Set(hypotheses.keys())

function lintHypotheses() {
  for (const block of hypothesesText.split(/^(?=## H\d+\b)/m).slice(1)) {
    const id = block.match(/^## (H\d+)/)?.[1] as string
    const status = hypotheses.get(id)
    if (!status || !HYPOTHESIS_STATUSES.includes(status)) {
      add(hypothesesPath, 'error', `${id}: needs "- **Status.** ${HYPOTHESIS_STATUSES.join(' | ')}"`)
      continue
    }
    for (const field of REQUIRED_FIELDS[status]) {
      if (!new RegExp(`^- \\*\\*${field}\\b`, 'm').test(block)) {
        add(hypothesesPath, 'error', `${id} (${status}): missing "- **${field}…**" line`)
      }
    }
  }
}

const contentDirs: Array<{ dir: string; bucket: keyof PostedState }> = [
  { dir: 'content/project-updates', bucket: 'projectUpdates' },
  { dir: 'content/project-discussions', bucket: 'projectDiscussions' },
  { dir: 'content/project-claims', bucket: 'projectClaims' },
  { dir: 'content/project-votes', bucket: 'projectVotes' },
  { dir: 'content/post-edits', bucket: 'postEdits' },
  { dir: 'content/update-comments', bucket: 'updateComments' },
  { dir: 'content/bios-pings', bucket: 'biosPings' },
]

const findings: Finding[] = []
const add = (file: string, severity: Severity, message: string) =>
  findings.push({ file: relative(root, file), severity, message })

// ---------- evidence ledger ----------

const NUMBER = /\d+(?:,\d{3})*(?:\.\d+)?/g
const normalizeNumber = (raw: string) => raw.replace(/,/g, '')
const numbersIn = (text: string) =>
  new Set([...text.matchAll(NUMBER)].map((m) => normalizeNumber(m[0])))

const PMID = /PMID:?\s*(\d{6,9})/gi
const DOI = /\b(10\.\d{4,9}\/[^\s,;)\]]+[^\s,;)\].])/gi
const citationsIn = (text: string) => ({
  pmids: new Set([...text.matchAll(PMID)].map((m) => m[1])),
  dois: new Set([...text.matchAll(DOI)].map((m) => m[1].toLowerCase())),
})

// Citation lines (journal, volume, pages, PMID) are not findings: a volume
// number must not make the same number citable as an effect.
const evidenceFindings = evidenceText
  .split('\n')
  .filter((line) => !/^\s*- Source:/.test(line) && !/^\s+(doi:|PMID)/i.test(line))
  .join('\n')
const evidenceNumbers = numbersIn(evidenceFindings)
// Correction posts may quote the old, wrong value; it must be logged here first.
const correctionNumbers = numbersIn(
  await readFile(resolve(root, 'research/corrections.md'), 'utf8'),
)
const evidenceCitations = citationsIn(evidenceText)

function lintEvidenceLedger() {
  const file = resolve(root, config.evidencePath)
  const entries = evidenceText.split(/\n(?=### )/).slice(1)
  for (const entry of entries) {
    const heading = entry.split('\n')[0].replace(/^### /, '')
    const source = entry.match(/^- Source:(.*)$/m)?.[1] ?? ''
    if (!source) add(file, 'error', `"${heading}": missing "- Source:" line`)
    else if (!/PMID|doi:|10\.\d{4,9}\//i.test(source)) {
      add(file, 'error', `"${heading}": source has no PMID or DOI`)
    }
    if (!/^- Finding:/m.test(entry)) {
      add(file, 'error', `"${heading}": missing "- Finding:" line`)
    }
    if (!/^- Limitation:/m.test(entry)) {
      add(file, 'error', `"${heading}": missing "- Limitation:" line`)
    }

    // Every entry has a saved copy of its source (pnpm evidence:fetch), and
    // its numbers appear in that text unless marked "(full text)".
    const id = sourceIdFromLine(source)
    if (!id.pmid && !id.doi) continue
    // The abstract (<name>.txt) plus any saved full text (<name>.pmc.txt).
    const base = resolve(root, SOURCES_DIR, sourceFileName(id)).replace(/\.txt$/, '')
    const saved = [...sourceTexts].filter(([path]) => path === `${base}.txt` || path === `${base}.pmc.txt`)
    const sourceText = saved.length > 0 ? saved.map(([, text]) => text).join('\n') : undefined
    if (sourceText === undefined) {
      add(file, 'error', `"${heading}": no saved source; run pnpm evidence:fetch ${id.pmid ?? `doi:${id.doi}`}`)
      continue
    }
    const sourceNumbers = numbersIn(withNumberWords(sourceText).replace(/[−–]/g, '-'))
    // Check Population, Design and Finding lines (and their continuations).
    // "(derived)" marks a number computed from source figures, e.g. 10 + 6.
    let checked = false
    for (const line of entry.split('\n')) {
      if (/^- /.test(line)) checked = /^- (Population|Design|Finding):/.test(line)
      if (!checked || !line.trim()) continue
      if (/\((full text|derived)[^)]*\)/.test(line)) continue
      const missing = [...numbersIn(line.replace(/^- \w+:/, '').replace(/[−–]/g, '-'))]
        .filter((n) => !sourceNumbers.has(n) && !/^\d$/.test(n))
      if (missing.length > 0) {
        add(file, 'warn', `"${heading}": ${missing.join(', ')} not in the saved source; check the full text and mark the line "(full text)", or fix it`)
      }
    }
  }
}

// ---------- posts ----------

function wordCount(body: string) {
  return body.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length
}

function lastParagraph(body: string) {
  const paragraphs = body.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
  return paragraphs.at(-1) ?? ''
}

function lintPost(content: ContentFile) {
  const { body, metadata, path } = content
  const allowed = new Set(config.allowedNumbers.map(normalizeNumber))

  if (metadata.slug && metadata.slug !== basename(path, '.md')) {
    add(path, 'warn', `slug "${metadata.slug}" differs from file name`)
  }

  // In-place edits: the target must be posted, and readers must be told what
  // changed. Update edits wait in drafts/update-edits/ until OpenLabs has an
  // edit route for project updates (config/schedule.json updateEditRoute).
  if (metadata.kind === 'post-edit') {
    const target = metadata.target ?? ''
    const isThread = [...state.projectDiscussions, ...state.projectClaims].some((row) => row.slug === target)
    const isUpdate = state.projectUpdates.some((row) => row.slug === target)
    if (!isThread && !isUpdate) {
      add(path, 'error', `edit target "${target}" is not a posted discussion, claim or update`)
    }
    if (isUpdate && !updateEditRoute && !relative(root, path).startsWith('drafts/')) {
      add(path, 'error', 'OpenLabs has no edit route for project updates yet: keep this in drafts/update-edits/ until updateEditRoute is set in config/schedule.json')
    }
    if (!/^\*Edited \d{1,2} \w+ \d{4}:/m.test(body)) {
      add(path, 'error', 'edit must include a line "*Edited <d> <Month> <yyyy>: what changed*"')
    }
  }

  // Votes have no body: the title is the question.
  if (metadata.kind === 'project-vote') {
    const title = metadata.title ?? ''
    if (!title.trim().replace(/^"|"$/g, '').endsWith('?')) {
      add(path, 'error', 'vote title must be a question')
    }
    for (const rule of config.bannedPatterns) {
      const match = title.match(new RegExp(rule.pattern, 'i'))
      if (match) add(path, rule.severity, `${rule.reason}: "${match[0]}"`)
    }
    return
  }

  const placeholder = body.match(/<!--|<[A-Za-z][^>\n]{0,80}>/)
  if (placeholder) {
    add(path, 'error', `unfilled template text: "${placeholder[0]}"`)
  }

  // Correction comments under a project update: short, open with
  // "Correction:", no closing question, target must be a posted update.
  const isUpdateComment = metadata.kind === 'update-comment'
  if (isUpdateComment) {
    if (!state.projectUpdates.some((row) => row.slug === metadata.target)) {
      add(path, 'error', `comment target "${metadata.target ?? ''}" is not a posted project update`)
    }
    if (!/^Correction:/.test(body.trim())) {
      add(path, 'error', 'a correction comment opens with "Correction:"')
    }
  }

  // Live comments (pnpm audit:live) are checked for evidence and wording, not
  // for post format.
  const isBiosPing = metadata.kind === 'bios-ping'
  const isComment = isUpdateComment || isBiosPing || metadata.kind === 'live-comment'
  // @bios pings: a question to the research agent on our own thread or update.
  if (isBiosPing) {
    const posted = [...state.projectDiscussions, ...state.projectClaims, ...state.projectUpdates]
    if (!posted.some((row) => row.slug === metadata.target)) {
      add(path, 'error', `ping target "${metadata.target ?? ''}" is not a posted thread or update of this project`)
    }
    if (!/^@bios\b/.test(body.trim())) add(path, 'error', 'a bios ping opens with "@bios"')
  }

  const words = wordCount(body)
  const maxWords = isUpdateComment || isBiosPing ? COMMENT_MAX_WORDS : config.maxWords
  if (words > maxWords) {
    add(path, 'error', `${words} words; limit is ${maxWords}`)
  }

  const last = lastParagraph(body)
  const questionMarks = (last.match(/\?/g) ?? []).length
  if (!isComment && (!last.endsWith('?') || questionMarks !== 1)) {
    add(path, 'error', 'must end with exactly one question for readers')
  }

  // Numbers must come from the evidence ledger. Identifiers are not numbers.
  const postCitations = citationsIn(body)
  // Post and hypothesis ids (P16, D5, C1, H2) are identifiers too.
  const prose = body
    .replace(PMID, ' ')
    .replace(DOI, ' ')
    .replace(/PMC\d+/g, ' ')
    .replace(/\b[PDCH]\d{1,2}\b/g, ' ')
    .replace(/^\*Edited \d{1,2} \w+ \d{4}:/gm, ' ')
  const unknownNumbers: string[] = []
  for (const n of numbersIn(prose)) {
    const year = Number(n)
    if (Number.isInteger(year) && year >= 1900 && year <= 2100) continue
    if (allowed.has(n) || evidenceNumbers.has(n)) continue
    if (metadata.correction === 'true' && correctionNumbers.has(n)) continue
    unknownNumbers.push(n)
  }
  if (unknownNumbers.length > 0) {
    add(
      path,
      'error',
      `numbers not in ${config.evidencePath}: ${unknownNumbers.join(', ')}`,
    )
  }

  const hasEvidenceNumbers = [...numbersIn(prose)].some(
    (n) => !allowed.has(n) && !(Number(n) >= 1900 && Number(n) <= 2100),
  )
  if (
    hasEvidenceNumbers &&
    postCitations.pmids.size === 0 &&
    postCitations.dois.size === 0
  ) {
    add(path, 'error', 'cites numbers but no PMID or DOI')
  }

  for (const pmid of postCitations.pmids) {
    if (!evidenceCitations.pmids.has(pmid)) {
      add(path, 'error', `PMID ${pmid} is not in ${config.evidencePath}`)
    }
  }
  for (const doi of postCitations.dois) {
    if (!evidenceCitations.dois.has(doi)) {
      add(path, 'error', `DOI ${doi} is not in ${config.evidencePath}`)
    }
  }

  for (const rule of config.bannedPatterns) {
    const match = body.match(new RegExp(rule.pattern, 'i'))
    if (match) add(path, rule.severity, `${rule.reason}: "${match[0]}"`)
  }

  const institution = new RegExp(`[^.\\n]*${config.institutionPattern}[^.\\n]*`)
  const institutionMatch = body.match(institution)
  if (
    institutionMatch &&
    !config.confirmedPartners.some((p) => institutionMatch[0].includes(p))
  ) {
    add(
      path,
      'error',
      `names an institution not in confirmedPartners: "${institutionMatch[0].trim()}"`,
    )
  }

  const label = metadata.label
  if (label) {
    if (!config.labelledKinds.includes(label)) {
      add(path, 'error', `label must be one of ${config.labelledKinds.join(', ')}`)
    } else if (!body.startsWith(label)) {
      add(path, 'error', `labelled ${label}: first line must start with "${label}"`)
    }
    if (postCitations.pmids.size || postCitations.dois.size) {
      add(path, 'error', `${label} posts make no health claims and cite no studies`)
    }
  }
}

async function lintGates() {
  for (const gate of gates.values()) {
    for (const req of gate.requires) {
      if (!gates.has(req)) add(gatesPath, 'error', `${gate.id} requires unknown gate ${req}`)
    }
    if (!gate.gate_passed) continue
    if (!gate.passed_on || !gate.passed_by) {
      add(gatesPath, 'error', `${gate.id} is passed but has no passed_on / passed_by`)
    }
    if (gate.owner === 'human' && gate.passed_by !== 'human') {
      add(gatesPath, 'error', `${gate.id} is a human gate; passed_by must be "human"`)
    }
    for (const req of gate.requires) {
      if (gates.get(req)?.gate_passed === false) {
        add(gatesPath, 'error', `${gate.id} is passed but its prerequisite ${req} is not`)
      }
    }
    for (const file of gate.evidence) {
      try {
        await access(resolve(root, file))
      } catch {
        add(gatesPath, 'error', `${gate.id} evidence file missing: ${file}`)
      }
    }
  }
}

function lintStage(content: ContentFile) {
  // No duplicates: a correction edits the original post in place.
  // (Updates cannot be edited yet, so a correction comment under one is allowed.)
  if (
    content.metadata.correction === 'true' &&
    content.metadata.kind !== 'post-edit' &&
    content.metadata.kind !== 'update-comment'
  ) {
    add(content.path, 'error', 'corrections edit the original post (content/post-edits/), never a new post')
  }

  // Which project a new post goes to (config/projects/). Only active projects
  // post claims, protocols or anything beyond ops (config/brief.md).
  const projectKey = content.metadata.project
  const project = projectKey ? projects.find((p) => p.key === projectKey) : projects.find((p) => p.default)
  if (projectKey && !project) {
    add(content.path, 'error', `unknown project "${projectKey}" (one of ${projects.map((p) => p.key).join(', ')})`)
  } else if (projectKey && !project?.id) {
    add(content.path, 'error', `project "${projectKey}" has not been created yet (pnpm projects:create)`)
  }

  const stage = content.metadata.stage
  if (!stage) {
    add(content.path, 'error', `missing stage frontmatter (one of ${[...gates.keys(), OPS].join(', ')})`)
    return
  }
  if (stage !== OPS && project && project.status !== 'active') {
    add(content.path, 'error', `project "${project.key}" is ${project.status}: only ops posts until a human marks it active`)
  }
  // Any post may say which hypotheses it moves; the ids must exist.
  if (stage === OPS) {
    for (const id of (content.metadata.hypotheses ?? '').split(/[,\s]+/).filter(Boolean)) {
      if (!hypothesisIds.has(id)) add(content.path, 'error', `hypothesis ${id} is not in research/hypotheses.md`)
    }
    return
  }
  const gate = gates.get(stage)
  if (!gate) {
    add(content.path, 'error', `unknown stage "${stage}"`)
    return
  }
  if (gate.requires_hypotheses) {
    const ids = (content.metadata.hypotheses ?? '').split(/[,\s]+/).filter(Boolean)
    if (ids.length === 0) {
      add(content.path, 'error', `stage ${stage} posts need hypotheses frontmatter (ids from research/hypotheses.md)`)
    }
    for (const id of ids) {
      if (!hypothesisIds.has(id)) {
        add(content.path, 'error', `hypothesis ${id} is not in research/hypotheses.md`)
      } else if (hypotheses.get(id) !== 'active') {
        add(content.path, 'error', `hypothesis ${id} is ${hypotheses.get(id)}; only active hypotheses feed ${stage}`)
      }
    }
  }
  // Claims and protocols carry a recorded review (research/reviews/<slug>.md):
  // a claim-by-claim evidence check ending "Verdict: pass", covering every
  // PMID the post cites.
  if (gate.requires_review && content.metadata.slug) {
    const reviewPath = resolve(root, 'research/reviews', `${content.metadata.slug}.md`)
    const review = reviewTexts.get(reviewPath)
    if (review === undefined) {
      add(content.path, 'error', `no review record: write research/reviews/${content.metadata.slug}.md (peer-review skill)`)
    } else {
      if (!/^Verdict: pass\s*$/m.test(review)) add(content.path, 'error', 'review record does not end "Verdict: pass"')
      const unreviewed = [...citationsIn(content.body).pmids].filter((id) => !review.includes(id))
      if (unreviewed.length > 0) add(content.path, 'error', `review record does not cover PMID ${unreviewed.join(', ')}`)
    }
  }
  // Every claim post has a row in the claims register.
  if (gate.requires_claim_row && content.metadata.kind === 'project-claim') {
    const claimId = content.metadata.claimId
    if (!claimId || !new RegExp(`^\\| ${claimId} \\|`, 'm').test(claimsText)) {
      add(content.path, 'error', `claim ${claimId ?? '(no claimId)'} has no row in research/claims.md`)
    }
  }
  const blocked = gate.requires.filter((req) => !gates.get(req)?.gate_passed)
  if (blocked.length > 0) {
    add(
      content.path,
      'error',
      `stage ${stage} (${gate.name}) needs gate_passed on ${blocked.join(', ')}; see research/gates.json`,
    )
  }
}

function lintSchedule(unposted: ContentFile[]) {
  const byDate = new Map<string, string[]>()
  // @bios pings are not feed content: one a day among themselves, and they do
  // not take a post's day.
  const pingDates = new Map<string, string[]>()
  for (const { metadata, path } of unposted) {
    const date = metadata.scheduled_date
    const bucket = metadata.kind === 'bios-ping' ? pingDates : byDate
    if (date) bucket.set(date, [...(bucket.get(date) ?? []), path])
    if (metadata.scheduled_time !== config.schedule.time) {
      add(path, 'warn', `scheduled_time should be ${config.schedule.time}`)
    }
    if (metadata.timezone !== config.schedule.timezone) {
      add(path, 'warn', `timezone should be ${config.schedule.timezone}`)
    }
  }
  for (const [date, paths] of pingDates) {
    if (paths.length > 1) for (const p of paths) add(p, 'error', `shares scheduled_date ${date} with another bios ping`)
  }
  for (const [date, paths] of byDate) {
    if (paths.length > 1) {
      for (const p of paths) add(p, 'error', `shares scheduled_date ${date} with another post`)
    }
  }

  // New posts (not edits) go out at intervals, counted from the last new post
  // that went out. Edits fill the days between.
  const day = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000
  const lastPosted = Object.entries(state)
    .filter(([bucket]) => bucket !== 'postEdits' && bucket !== 'updateComments' && bucket !== 'biosPings')
    .flatMap(([, rows]) => rows)
    .map((row) => row.postedAt?.slice(0, 10))
    .filter((d): d is string => Boolean(d))
    .sort()
    .at(-1)
  const fresh = unposted
    .filter(
      (f) =>
        f.metadata.kind !== 'post-edit' &&
        f.metadata.kind !== 'update-comment' &&
        f.metadata.kind !== 'bios-ping' &&
        f.metadata.scheduled_date,
    )
    .sort((a, b) => a.metadata.scheduled_date.localeCompare(b.metadata.scheduled_date))
  let previous = lastPosted
  for (const { metadata, path } of fresh) {
    const gap = previous ? day(metadata.scheduled_date) - day(previous) : Infinity
    if (gap < newPostIntervalDays) {
      add(path, 'error', `new post ${gap} day(s) after the previous one (${previous}); minimum is ${newPostIntervalDays}`)
    }
    previous = metadata.scheduled_date
  }
}

// ---------- run ----------

const args = process.argv.slice(2)
const includeAll = args.includes('--all')
const explicitFiles = args.filter((a) => !a.startsWith('--'))

const allSlugs = new Map<string, string>()
const posted: ContentFile[] = []
const unposted: ContentFile[] = []

for (const { dir, bucket } of contentDirs) {
  const done = new Set(state[bucket].map((row) => row.slug))
  for (const file of await readMarkdownDirectory(resolve(root, dir))) {
    const slug = file.metadata.slug
    if (slug) {
      const other = allSlugs.get(slug)
      if (other) add(file.path, 'error', `slug "${slug}" also used by ${relative(root, other)}`)
      allSlugs.set(slug, file.path)
    }
    ;(slug && done.has(slug) ? posted : unposted).push(file)
  }
}

lintEvidenceLedger()
lintHypotheses()
await lintGates()

// Project summaries are public copy too: same rules, no stage or schedule.
// Links are not claims, so their digits are not checked as numbers.
for (const project of projects) {
  lintPost({
    body: project.summary.join('\n').replace(/https?:\/\/\S+/g, 'link'),
    metadata: {},
    path: resolve(root, 'config/projects', `${project.key}.json`),
  })
}

// Threads recorded as posted but not confirmed published on OpenLabs.
for (const { bucket } of contentDirs) {
  for (const row of state[bucket]) {
    if (row.verified === false) {
      add(
        resolve(root, 'state/posted.json'),
        'warn',
        `${row.slug} (${row.openlabsId}): read-back after publishing did not match; check it on OpenLabs`,
      )
    }
    if (row.status && row.status !== 'published') {
      add(
        resolve(root, 'state/posted.json'),
        'warn',
        `${row.slug} (${row.openlabsId}) is "${row.status}": needs MCP publish_post`,
      )
    }
  }
}

if (explicitFiles.length > 0) {
  for (const f of explicitFiles) {
    const path = resolve(process.cwd(), f)
    const file = parseMarkdownFile(path, await readFile(path, 'utf8'))
    lintPost(file)
    lintStage(file)
  }
} else {
  unposted.forEach(lintPost)
  unposted.forEach(lintStage)
  lintSchedule(unposted)
}

const blocking = findings.filter((f) => f.severity === 'error')

if (includeAll) {
  const before = findings.length
  posted.forEach(lintPost)
  const history = findings.splice(before)
  if (history.length > 0) {
    console.log(`Posted history (${posted.length} files, report only):`)
    for (const f of history) console.log(`  ${f.severity} ${f.file}: ${f.message}`)
  }
}

for (const f of findings) {
  const prefix = process.env.GITHUB_ACTIONS ? `::${f.severity === 'error' ? 'error' : 'warning'} file=${f.file}::` : `${f.severity} `
  console.log(`${prefix}${f.file}: ${f.message}`)
}

const scope = explicitFiles.length > 0 ? `${explicitFiles.length} file(s)` : `${unposted.length} unposted file(s)`
console.log(
  `lint:content checked ${scope}: ${blocking.length} error(s), ${findings.length - blocking.length} warning(s)`,
)
process.exit(blocking.length > 0 ? 1 : 0)
