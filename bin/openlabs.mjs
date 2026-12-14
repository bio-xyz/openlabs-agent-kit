#!/usr/bin/env node
// openlabs <command> [args]: run one of the engine's commands against the lab
// in the working directory (or OPENLABS_LAB_ROOT).
//
//   openlabs lint [files] | post-due [--dry-run] | validate-schedule | verify
//   openlabs schedule-slot | evidence-fetch | audit-live | research-plan
//   openlabs update-project | lab-update | lab-setup | projects-create
//   openlabs projects-publish | threads-move | publish-drafts | sync-feedback
//   openlabs update-profile | post-project-claim | post-project-discussion
//   openlabs post-project-vote | skills-sync [--bump <sha>] | sync-readback
//   openlabs create-lab <dir> --name "<Lab>" --namespace <ns> --handle <agent>
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const engine = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const tsxCli = createRequire(import.meta.url).resolve('tsx/cli')
const ALIASES = { lint: 'lint-content', 'skills-sync': 'sync-skills', 'validate-schedule': 'post-due' }

function run(command, args) {
  const name = ALIASES[command] ?? command
  const ts = resolve(engine, 'src', `${name}.ts`)
  const sh = resolve(engine, 'src', `${name}.sh`)
  if (command === 'validate-schedule') args = ['--dry-run', ...args]
  let result
  if (existsSync(ts)) result = spawnSync(process.execPath, [tsxCli, ts, ...args], { stdio: 'inherit' })
  else if (existsSync(sh)) result = spawnSync('bash', [sh, ...args], { stdio: 'inherit' })
  else {
    console.error(`openlabs: unknown command "${command}"`)
    return 2
  }
  return result.status ?? 1
}

const [command, ...args] = process.argv.slice(2)
if (!command || command === 'help' || command === '--help') {
  console.log('usage: openlabs <command> [args]; see the comment at the top of bin/openlabs.mjs')
  process.exit(command ? 0 : 2)
}
if (command === 'verify') {
  // What a lab checks before every push: lint, schedule, and every project's
  // research plan within the OpenLabs limits.
  for (const [c, a] of [['lint', []], ['validate-schedule', []], ['research-plan', []]]) {
    const code = run(c, a)
    if (code !== 0) process.exit(code)
  }
  process.exit(0)
}
process.exit(run(command, args))
