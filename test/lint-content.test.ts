import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

// Tests run against a lab: the made-up one in test/lab, or the lab named by
// OPENLABS_LAB_ROOT. The engine is the folder above this one.
const engine = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const root = resolve(process.env.OPENLABS_LAB_ROOT ?? resolve(engine, 'test/lab'))
process.env.OPENLABS_LAB_ROOT = root
const LINT = resolve(engine, 'src/lint-content.ts')

function lint(file: string) {
  const run = spawnSync('npx', ['tsx', LINT, resolve(engine, 'test/fixtures', file)], {
    cwd: root,
    encoding: 'utf8',
  })
  return { code: run.status, out: run.stdout + run.stderr }
}

test('a compliant post passes', () => {
  const { code, out } = lint('good-post.md')
  assert.equal(code, 0, out)
})

test('a post breaking the brief fails on every rule', () => {
  const { code, out } = lint('bad-post.md')
  assert.equal(code, 1)
  for (const expected of [
    'unfilled template text',
    'exactly one question',
    'numbers not in',
    'PMID 99999999 is not in',
    'frequency as advice',
    'slogan',
    'token mention',
    'overclaim',
    'names an institution',
    'temperature',
    'session length',
    'stage S6 \\(Report\\) needs gate_passed on S3, S4, S5',
  ]) {
    assert.match(out, new RegExp(expected), `missing: ${expected}`)
  }
})

test('a labelled community post must start with its label', () => {
  const { code, out } = lint('bad-label.md')
  assert.equal(code, 1)
  assert.match(out, /must start with "Community"/)
})

test('a staged post must name hypotheses that exist', () => {
  const { code, out } = lint('bad-hypothesis.md')
  assert.equal(code, 1)
  assert.match(out, /hypothesis H99 is not in/)
})

test('a correction may quote an old value only once it is logged in corrections.md', async () => {
  const { readFile, writeFile, mkdtemp } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const nums = (t: string) => new Set(t.match(/\d+(?:\.\d+)?/g) ?? [])
  const logged = nums(await readFile(resolve(root, 'research/corrections.md'), 'utf8'))
  const ledger = nums(await readFile(resolve(root, 'research/evidence.md'), 'utf8'))
  const value = [...logged].find((n) => !ledger.has(n) && Number(n) > 10 && (Number(n) < 1900 || Number(n) > 2100))
  assert.ok(value, 'corrections.md has no value outside the evidence ledger to test with')

  const body = (flag: string) => `---\nslug: correction-tmp\nstage: ops\n${flag}kind: post-edit\ntarget: d0-example-thread\n---\n\nWe said ${value} (PMID 90000003).\n\n*Edited 27 November 2026: corrected the figure.*\n\nDid we miss another error?\n`
  const dir = await mkdtemp(resolve(tmpdir(), 'lint-'))
  await writeFile(resolve(dir, 'with-flag.md'), body('correction: true\n'))
  await writeFile(resolve(dir, 'without-flag.md'), body(''))
  const run = (f: string) => spawnSync('npx', ['tsx', LINT, resolve(dir, f)], { cwd: root, encoding: 'utf8' })

  assert.equal(run('with-flag.md').status, 0, run('with-flag.md').stdout)
  assert.equal(run('without-flag.md').status, 1)

  const unlogged = lint('correction-unlogged.md')
  assert.equal(unlogged.code, 1, unlogged.out)
  assert.match(unlogged.out, /numbers not in .*31337/)
})

test('an in-place edit must target a posted thread and say what changed', () => {
  assert.equal(lint('good-edit.md').code, 0, lint('good-edit.md').out)
  const { code, out } = lint('bad-edit.md')
  assert.equal(code, 1)
  assert.match(out, /edit target "no-such-thread" is not a posted discussion, claim or update/)
  assert.match(out, /edit must include a line "\*Edited/)
})

test('a correction published as a new post is rejected', () => {
  const { code, out } = lint('correction-as-new-post.md')
  assert.equal(code, 1)
  assert.match(out, /corrections edit the original post/)
})

test('claims and protocols use only active hypotheses and registered claims', () => {
  const { code, out } = lint('parked-hypothesis.md')
  assert.equal(code, 1)
  assert.match(out, /hypothesis H4 is parked; only active hypotheses feed S3/)
  assert.match(out, /claim C99 has no row in research\/claims.md/)
})

test('every posting path waits minHoursBetweenPosts after the last post', async () => {
  const { spacingStatus } = await import('../src/lib/content.js')
  const now = Date.parse('2026-11-26T12:00:00Z')
  const state = {
    projectClaims: [],
    projectDiscussions: [],
    projectVotes: [],
    projectUpdates: [],
    postEdits: [{ slug: 'e', openlabsId: 'x', projectId: 'p', postedBy: 'example-agent', postedAt: '2026-11-25T20:00:00Z' }],
    updateComments: [],
    biosPings: [],
  }
  assert.equal(spacingStatus(state, { minHoursBetweenPosts: 20 }, now).ok, false)
  assert.equal(spacingStatus(state, { minHoursBetweenPosts: 16 }, now).ok, true)
  assert.equal(spacingStatus(state, {}, now).ok, true)
})

test('an update edit cannot be scheduled until OpenLabs has an update edit route', () => {
  const { code, out } = lint('update-edit-no-route.md')
  assert.equal(code, 1)
  assert.match(out, /no edit route for project updates yet/)
})

test('a correction comment targets a posted update, opens with "Correction:" and cites its numbers', () => {
  const { code, out } = lint('bad-update-comment.md')
  assert.equal(code, 1)
  assert.match(out, /comment target "no-such-update" is not a posted project update/)
  assert.match(out, /opens with "Correction:"/)
  assert.match(out, /numbers not in/)
  assert.doesNotMatch(out, /exactly one question/)
})
