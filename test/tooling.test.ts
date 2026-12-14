import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { nextSlot } from '../src/lib/schedule.js'
import { sourceFileName, sourceIdFromLine, withNumberWords } from '../src/lib/sources.js'
import { buildResearchPlan, loadResearchPlan, parseActiveHypotheses, stableUuid } from '../src/lib/research-plan.js'

// Tests run against a lab: the made-up one in test/lab, or the lab named by
// OPENLABS_LAB_ROOT. The engine is the folder above this one.
const engine = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const root = resolve(process.env.OPENLABS_LAB_ROOT ?? resolve(engine, 'test/lab'))
process.env.OPENLABS_LAB_ROOT = root
const LINT = resolve(engine, 'src/lint-content.ts')
const lint = (file: string) => {
  const run = spawnSync('npx', ['tsx', LINT, resolve(engine, 'test/fixtures', file)], { cwd: root, encoding: 'utf8' })
  return { code: run.status, out: run.stdout + run.stderr }
}

test('schedule:slot keeps one item a day and new posts apart', () => {
  const base = { newPostIntervalDays: 3, newPostDates: ['2026-11-26', '2026-11-29'], occupiedDates: ['2026-11-26', '2026-11-27', '2026-11-29'] }
  // Edits take the first free day.
  assert.equal(nextSlot({ ...base, after: '2026-11-25', kind: 'edit' }), '2026-11-28')
  // New posts also keep 3 days from both neighbours: 28 is too close to 29.
  assert.equal(nextSlot({ ...base, after: '2026-11-25', kind: 'new' }), '2026-12-02')
})

test('evidence sources: file names and number words', () => {
  assert.equal(sourceFileName(sourceIdFromLine('- Source: JAMA 2015. PMID 25705824.')), 'pmid-25705824.txt')
  assert.equal(sourceFileName(sourceIdFromLine('- Source: Age Ageing 2017. doi:10.1093/ageing/afw212.')), 'doi-10.1093_ageing_afw212.txt')
  assert.match(withNumberWords('Seventy-three studies and ten men'), /Seventy-three 73 studies and ten 10 men/)
})

test('claims and protocols need a recorded review', () => {
  const { code, out } = lint('claim-without-review.md')
  assert.equal(code, 1)
  assert.match(out, /no review record: write research\/reviews\/claim-without-review\.md/)
})

test('live comments are checked for evidence and advice, not post format', () => {
  const { out } = lint('live-comment.md')
  assert.doesNotMatch(out, /exactly one question/)
  assert.match(out, /temperature/)
  assert.match(out, /numbers not in/)
})

test('a bios ping opens with @bios and targets one of our own posts', () => {
  const { code, out } = lint('bad-bios-ping.md')
  assert.equal(code, 1)
  assert.match(out, /ping target "some-other-projects-post" is not a posted thread or update of this project/)
  assert.match(out, /a bios ping opens with "@bios"/)
  assert.doesNotMatch(out, /exactly one question/)
})

test('research plan: stable UUIDs, active hypotheses only, status from gates and content', async () => {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
  assert.match(stableUuid('stage/S1'), uuid)
  assert.equal(stableUuid('stage/S1'), stableUuid('stage/S1'))
  assert.notEqual(stableUuid('stage/S1'), stableUuid('stage/S2'))

  const md = [
    '## H1 — a', '', '- **Status.** active (since x).', '', '- **Hypothesis.** First line', '  continues.', '- **Why plausible.** x', '',
    '## H2 — b', '', '- **Status.** parked (x).', '', '- **Hypothesis.** Parked one.', '',
  ].join('\n')
  assert.deepEqual(parseActiveHypotheses(md), [{ key: 'H1', statement: 'First line continues.' }])

  const base = {
    goal: 'g', rationale: 'r', expected_outcome: 'e', next_decision: '',
    outputs: [{ deliverable: 'd', success_criteria: 's' }],
    stages: {
      A: { title: 'A', question: 'qa', result: 'done' },
      B: { title: 'B', question: 'qb', prerequisite: { stage: 'A', outcome: 'A done' } },
      C: { title: 'C', question: 'qc' },
    },
  }
  const gates = { stages: [
    { id: 'A', name: 'A', requires: [], gate_passed: true },
    { id: 'B', name: 'B', requires: ['A'], gate_passed: false },
    { id: 'C', name: 'C', requires: ['A'], gate_passed: false },
  ] }
  const plan = buildResearchPlan({ config: base, gates, hypothesesMarkdown: md, stagesInContent: new Set(['B']) })
  assert.deepEqual(plan.stages.map((s) => s.status), ['completed', 'in_progress', 'planned'])
  assert.equal(plan.stages[1].prerequisite?.stage_id, plan.stages[0].id)
  assert.equal(plan.stages[2].result, '')

  // A passed gate needs a result; a prerequisite must be one the gate requires.
  const noResult = { ...base, stages: { ...base.stages, A: { title: 'A', question: 'qa' } } }
  assert.throws(() => buildResearchPlan({ config: noResult, gates, hypothesesMarkdown: md, stagesInContent: new Set() }), /result/)
  const badPre = { ...base, stages: { ...base.stages, C: { title: 'C', question: 'qc', prerequisite: { stage: 'B', outcome: 'x' } } } }
  assert.throws(() => buildResearchPlan({ config: badPre, gates, hypothesesMarkdown: md, stagesInContent: new Set() }), /requires/)

  // The repo's own plan builds within the API limits.
  const repo = await loadResearchPlan(root)
  assert.ok(repo.stages.length >= 1 && repo.stages.length <= 12)
})

test('projects: registry loads, posts route to the right project, static plans build', async () => {
  const { loadProjects, projectIdForPost, withProject } = await import('../src/lib/projects.js')
  const { loadProjectPlan } = await import('../src/lib/research-plan.js')
  const projects = await loadProjects(root)
  assert.equal(projects.filter((p) => p.default).length, 1)
  const config = { idApiBaseUrl: '', openlabsApiBaseUrl: '', project: { id: 'default-id', url: '' } }
  assert.equal(projectIdForPost(projects, config as never, undefined), 'default-id')
  assert.throws(() => projectIdForPost(projects, config as never, 'no-such-project'), /unknown project/)
  const archive = projects.find((p) => p.key === 'archive')!
  assert.equal(projectIdForPost(projects, config as never, 'archive'), archive.id)
  assert.equal(withProject(config as never, 'x').project.id, 'x')
  assert.equal(config.project.id, 'default-id')
  for (const p of projects) {
    const plan = await loadProjectPlan(root, p)
    assert.ok(plan.stages.length >= 1, p.key)
    assert.equal(new Set(plan.stages.map((s) => s.id)).size, plan.stages.length, `${p.key}: stage ids unique`)
    assert.ok(p.summary.join('\n').length <= 2000, `${p.key}: summary within 2000 characters`)
  }
})

test('stableUuid never changes for a given namespace and name', () => {
  // Labs' live research plans use these ids. If this fails, stableUuid
  // changed, and every lab's next sync would create new stages on OpenLabs.
  // (Pinned for the test lab's namespace, "example-lab".)
  assert.equal(stableUuid('stage/S1'), '5d818a0d-e2e5-580b-836c-863b2305a3f9')
})

test('create-lab writes a lab that passes openlabs verify', async () => {
  const { mkdtemp, readFile, readlink } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const dir = resolve(await mkdtemp(resolve(tmpdir(), 'lab-')), 'new-lab')
  const cli = resolve(engine, 'bin/openlabs.mjs')
  const made = spawnSync(process.execPath, [cli, 'create-lab', dir, '--name', 'Test Lab', '--namespace', 'test-lab', '--handle', 'test-bot'], { encoding: 'utf8' })
  assert.equal(made.status, 0, made.stdout + made.stderr)
  const kit = JSON.parse(await readFile(resolve(dir, 'config/kit.json'), 'utf8'))
  assert.deepEqual([kit.namespace, kit.agentHandle], ['test-lab', 'test-bot'])
  assert.match(await readFile(resolve(dir, '.gitignore'), 'utf8'), /node_modules/)
  assert.equal(await readlink(resolve(dir, '.claude/skills')), '../.agents/skills')
  assert.doesNotMatch(await readFile(resolve(dir, 'AGENTS.md'), 'utf8'), /\{\{[A-Z_]+\}\}/)
  const verify = spawnSync(process.execPath, [cli, 'verify'], { cwd: dir, encoding: 'utf8', env: { ...process.env, OPENLABS_LAB_ROOT: dir } })
  assert.equal(verify.status, 0, verify.stdout + verify.stderr)
})
