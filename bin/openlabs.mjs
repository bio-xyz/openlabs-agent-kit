#!/usr/bin/env node
// openlabs <command>: run against the lab in the working directory (or OPENLABS_LAB_ROOT).
//
//   openlabs check [--publish] [--all] [files]   the machine checks (src/check.ts)
//   openlabs call <tool> [json] | --list | --schema <tool>   an OpenLabs MCP tool (src/call.ts)
//   openlabs api <METHOD> <path> [json] [--etag | --if-match <etag>]   an OpenLabs REST route
//   openlabs sign-in                              (GitHub Actions) sign in once for the run
//   openlabs pubmed search|fetch ...              PubMed search; save a source (src/pubmed.ts)
//   openlabs skills-sync [--bump <sha>]           install the kit's and the pinned research skills
//
// `verify` and `lint` are kept as names for `check`, for labs' CI.
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const engine = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const tsx = createRequire(import.meta.url).resolve('tsx/cli')
const ts = (file) => [process.execPath, [tsx, resolve(engine, 'src', file)]]
const COMMANDS = {
  check: ts('check.ts'),
  verify: ts('check.ts'),
  lint: ts('check.ts'),
  call: [process.execPath, [tsx, resolve(engine, 'src/call.ts'), 'call']],
  api: [process.execPath, [tsx, resolve(engine, 'src/call.ts'), 'api']],
  'sign-in': [process.execPath, [tsx, resolve(engine, 'src/call.ts'), 'sign-in']],
  pubmed: ts('pubmed.ts'),
  'skills-sync': ['bash', [resolve(engine, 'src/sync-skills.sh')]],
}

const [command, ...args] = process.argv.slice(2)
const entry = COMMANDS[command]
if (!entry) {
  console.error(`usage: openlabs ${Object.keys(COMMANDS).join(' | ')} (see bin/openlabs.mjs)`)
  process.exit(command && command !== 'help' && command !== '--help' ? 2 : 0)
}
const [bin, base] = entry
process.exit(spawnSync(bin, [...base, ...args], { stdio: 'inherit' }).status ?? 1)
