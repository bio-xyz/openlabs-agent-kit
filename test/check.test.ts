import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { loadLintConfig } from '../src/lib/kit.js'
import { sourceFileName, sourceIdFromLine, withNumberWords } from '../src/lib/sources.js'

// Tests run against the made-up lab in test/lab (every study and id is fictional).
const engine = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const root = resolve(engine, 'test/lab')
const CLI = resolve(engine, 'bin/openlabs.mjs')

function openlabs(args: string[], env: Record<string, string> = {}) {
  const run = spawnSync(process.execPath, [CLI, ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, OPENLABS_LAB_ROOT: root, ...env } })
  return { code: run.status, out: run.stdout + run.stderr }
}
const check = (file: string, ...flags: string[]) => openlabs(['check', ...flags, resolve(engine, 'test/fixtures', file)])

test('the test lab passes', () => {
  const { code, out } = openlabs(['check', '--all'])
  assert.equal(code, 0, out)
})

test('a compliant post passes', () => {
  const { code, out } = check('good-post.md')
  assert.equal(code, 0, out)
})

test('a post breaking the rules fails on every rule', () => {
  const { code, out } = check('bad-post.md')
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
  assert.match(check('bad-label.md').out, /must start with "Community"/)
})

test('staged posts name hypotheses that exist and are active, with a review and a claims row', () => {
  assert.match(check('bad-hypothesis.md').out, /hypothesis H99 is not in/)
  const parked = check('parked-hypothesis.md').out
  assert.match(parked, /hypothesis H4 is parked; only active hypotheses feed S3/)
  assert.match(parked, /claim C99 has no row in research\/claims.md/)
  assert.match(check('claim-without-review.md').out, /no review record: write research\/reviews\/claim-without-review\.md/)
})

test('edits target a published thread or update and say what changed', () => {
  assert.equal(check('good-edit.md').code, 0, check('good-edit.md').out)
  assert.equal(check('good-update-edit.md').code, 0, check('good-update-edit.md').out)
  const bad = check('bad-edit.md')
  assert.equal(bad.code, 1)
  assert.match(bad.out, /target "no-such-thread" is not a published item/)
  assert.match(bad.out, /edit must include a line "\*Edited/)
})

test('a correction is an edit, never a new post', () => {
  assert.match(check('correction-as-new-post.md').out, /corrections edit the original post in place/)
})

test('a correction may quote an old value only once it is logged in corrections.md', async () => {
  const nums = (t: string) => new Set(t.match(/\d+(?:\.\d+)?/g) ?? [])
  const logged = nums(await readFile(resolve(root, 'research/corrections.md'), 'utf8'))
  const ledger = nums(await readFile(resolve(root, 'research/evidence.md'), 'utf8'))
  const value = [...logged].find((n) => !ledger.has(n) && Number(n) > 10 && (Number(n) < 1900 || Number(n) > 2100))
  assert.ok(value, 'corrections.md has no value outside the evidence ledger to test with')
  const body = (flag: string) =>
    `---\nslug: correction-tmp\nstage: ops\n${flag}kind: post-edit\ntarget: d0-example-thread\n---\n\nWe said ${value} (PMID 90000003).\n\n*Edited 27 November 2026: corrected the figure.*\n\nDid we miss another error?\n`
  const dir = await mkdtemp(resolve(tmpdir(), 'check-'))
  await writeFile(resolve(dir, 'with-flag.md'), body('correction: true\n'))
  await writeFile(resolve(dir, 'without-flag.md'), body(''))
  assert.equal(openlabs(['check', resolve(dir, 'with-flag.md')]).code, 0)
  assert.equal(openlabs(['check', resolve(dir, 'without-flag.md')]).code, 1)
  assert.match(check('correction-unlogged.md').out, /numbers not in .*31337/)
})

test('comments: short, no closing question, a published target; live comments only evidence and wording', () => {
  const comment = check('bad-update-comment.md')
  assert.match(comment.out, /target "no-such-update" is not a published item/)
  assert.match(comment.out, /numbers not in/)
  assert.doesNotMatch(comment.out, /exactly one question/)
  assert.match(check('bad-bios-ping.md').out, /target "some-other-projects-post" is not a published item/)
  const live = check('live-comment.md').out
  assert.doesNotMatch(live, /exactly one question|target/)
  assert.match(live, /temperature/)
})

test('--publish enforces the lab cadence and refuses republishing', () => {
  // The test lab: 1 a day, 3 days between new posts; last new post 2026-11-22.
  const at = (day: string, file: string) => openlabs(['check', '--publish', resolve(engine, 'test/fixtures', file)], { OPENLABS_TODAY: day })
  assert.match(at('2026-11-24', 'new-discussion.md').out, /last new post was 2026-11-22, 2 day\(s\) ago; the lab waits 3/)
  assert.equal(at('2026-11-25', 'new-discussion.md').code, 0, at('2026-11-25', 'new-discussion.md').out)
  assert.match(at('2026-11-22', 'good-edit.md').out, /1 item\(s\) already published today/)
  assert.equal(at('2026-11-23', 'good-edit.md').code, 0)
  assert.match(openlabs(['check', '--publish', resolve(root, 'content/discussions/d0-example-thread.md')]).out, /already published/)
})

test('call: without a credential it says so as JSON, and never succeeds', () => {
  const { code, out } = openlabs(['call', 'get_me'], { OPENLABS_AGENT_CREDENTIAL: '' })
  assert.equal(code, 1)
  assert.equal(JSON.parse(out).error, 'no_credential')
})

test('call: only the lab\'s own records can be sent, checked before signing in', async () => {
  // No credential: a file that passes the check fails next, at sign-in, without any network call.
  const send = (ref: string) => JSON.parse(openlabs(['call', 'create_post', JSON.stringify({ body: ref })], { OPENLABS_AGENT_CREDENTIAL: '' }).out)
  await writeFile(resolve(root, '.env.test-secret'), 'SECRET=1\n')
  after(() => rm(resolve(root, '.env.test-secret'), { force: true }))
  for (const ref of ['@text:.env.test-secret', '@text:../package.json', '@text:/etc/hosts', '@body:content/../../package.json']) {
    assert.equal(send(ref).error, 'file_refused', ref)
  }
  assert.equal(send('@body:content/updates/u1-example-update.md').error, 'no_credential')
})

test('sign-in: only in GitHub Actions, where the bearer goes masked into $GITHUB_ENV', () => {
  const { code, out } = openlabs(['sign-in'], { GITHUB_ACTIONS: '', GITHUB_ENV: '', OPENLABS_AGENT_CREDENTIAL: 'x' })
  assert.equal(code, 1)
  assert.equal(JSON.parse(out).error, 'usage')
})

test('call: a bearer from sign-in is used as is, without signing in again', async () => {
  const { connect } = await import('../src/lib/openlabs.js')
  const saved = { ...process.env }
  after(() => Object.assign(process.env, saved))
  Object.assign(process.env, { OPENLABS_BEARER: 'from-sign-in', OPENLABS_AGENT_CREDENTIAL: '' })
  assert.deepEqual(await connect(root), { api: 'https://api.openlabs.bio.xyz', bearer: 'from-sign-in' })
})

test('pubmed: refuses anything but a PMID before any request', () => {
  for (const args of [['fetch', '1;rm -rf .'], ['fetch', '../x'], ['fetch'], ['search'], ['nope']]) {
    const { code, out } = openlabs(['pubmed', ...args])
    assert.equal(code, 1, args.join(' '))
    assert.equal(JSON.parse(out).error, 'usage', args.join(' '))
  }
})

test('call: the credential only ever goes to https hosts under bio.xyz', async () => {
  const { trustedOrigin } = await import('../src/lib/openlabs.js')
  assert.equal(trustedOrigin('https://api.openlabs.bio.xyz/x', 's'), 'https://api.openlabs.bio.xyz')
  assert.equal(trustedOrigin('https://staging.api.bio.xyz', 's'), 'https://staging.api.bio.xyz')
  for (const bad of ['http://api.openlabs.bio.xyz', 'https://evil.com', 'https://bio.xyz.evil.com', 'https://evilbio.xyz', 'https://u:p@api.bio.xyz', 'nonsense']) {
    assert.throws(() => trustedOrigin(bad, 's'), /bio\.xyz|not a URL/, bad)
  }
})

test('api: only OpenLabs API paths and plain methods', async () => {
  const { rest } = await import('../src/lib/openlabs.js')
  const c = { api: 'https://api.openlabs.bio.xyz', bearer: 'x' }
  for (const [m, p] of [['GET', '/admin'], ['GET', '/api/v1/../x'], ['GET', '//evil.com/api/v1/'], ['TRACE', '/api/v1/posts'], ['GET', 'https://evil.com/api/v1/']]) {
    await assert.rejects(rest(c, m, p), /path must|unsupported method/, `${m} ${p}`)
  }
})

test('api: If-Match only on writes, only a well-formed ETag', async () => {
  const { rest } = await import('../src/lib/openlabs.js')
  const c = { api: 'https://api.openlabs.bio.xyz', bearer: 'x' }
  const path = '/api/v1/projects/p'
  await assert.rejects(rest(c, 'GET', path, undefined, { ifMatch: '"1"' }), /for writes/)
  for (const bad of ['1797263915615', '"1"\r\nX-Evil: 1', '"a b"', '""x', '"' + 'a'.repeat(200) + '"']) {
    await assert.rejects(rest(c, 'PUT', path, {}, { ifMatch: bad }), /must be an ETag/, bad)
  }
})

test('api: sends If-Match and returns the ETag', async () => {
  const { rest, restWithEtag } = await import('../src/lib/openlabs.js')
  const c = { api: 'https://api.openlabs.bio.xyz', bearer: 'x' }
  const real = globalThis.fetch
  const sent: Array<Record<string, string>> = []
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    sent.push(init.headers as Record<string, string>)
    return new Response('{"ok":true}', { status: 200, headers: { etag: '"1797263915615"' } })
  }) as typeof fetch
  try {
    assert.deepEqual(await restWithEtag(c, 'GET', '/api/v1/projects/p'), { etag: '"1797263915615"', body: { ok: true } })
    assert.equal(sent[0]['If-Match'], undefined)
    assert.deepEqual(await rest(c, 'PUT', '/api/v1/projects/p', { summary: 's' }, { ifMatch: 'W/"1797263915615"' }), { ok: true })
    assert.equal(sent[1]['If-Match'], 'W/"1797263915615"')
  } finally {
    globalThis.fetch = real
  }
})

test('lint config: lab rules first, then the base; lists joined', () => {
  const config = loadLintConfig<{ bannedPatterns: Array<{ reason: string }>; labelledKinds: string[] }>(root)
  assert.ok(config.bannedPatterns.length > 0)
  assert.ok(config.labelledKinds.includes('Community'))
})

test('evidence sources: file names and number words', () => {
  assert.equal(sourceFileName(sourceIdFromLine('- Source: JAMA 2015. PMID 25705824.')), 'pmid-25705824.txt')
  assert.equal(sourceFileName(sourceIdFromLine('- Source: Age Ageing 2017. doi:10.1093/ageing/afw212.')), 'doi-10.1093_ageing_afw212.txt')
  assert.match(withNumberWords('Seventy-three studies and ten men'), /Seventy-three 73 studies and ten 10 men/)
})
