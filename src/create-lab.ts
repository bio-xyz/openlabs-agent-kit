// Create a new lab repo from the engine's scaffold.
//
//   openlabs create-lab <dir> --name "<Lab name>" --namespace <ns> \
//     --handle <agent-handle> [--agent-name "<AGENT NAME>"] [--kit-version vX.Y.Z]
//
// Writes the lab's files (config, research, content, state, journal, drafts,
// templates, workflow callers, AGENTS.md, package.json) into <dir>, which must
// be empty or missing. Nothing is created on OpenLabs or GitHub. Next steps are
// printed at the end.
import { cp, mkdir, readFile, readdir, rename, stat, symlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { engineDir } from './lib/kit.js'

const args = process.argv.slice(2)
const flag = (name: string) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined)
const dir = args[0] && !args[0].startsWith('--') ? resolve(args[0]) : undefined
const name = flag('name')
const namespace = flag('namespace')
const handle = flag('handle')
const engine = engineDir()
const kitVersion =
  flag('kit-version') ?? `v${(JSON.parse(await readFile(join(engine, 'package.json'), 'utf8')) as { version: string }).version}`
const agentName = flag('agent-name') ?? handle?.toUpperCase()

if (!dir || !name || !namespace || !handle) {
  console.error('usage: openlabs create-lab <dir> --name "<Lab name>" --namespace <ns> --handle <agent-handle> [--agent-name "<NAME>"] [--kit-version vX.Y.Z]')
  process.exit(2)
}
if (!/^[a-z0-9][a-z0-9-]*$/.test(namespace)) throw new Error('--namespace: lowercase letters, digits and dashes (it prefixes every OpenLabs stage id; never reuse another lab\'s)')
if (!/^v\d+\.\d+\.\d+$/.test(kitVersion)) throw new Error(`--kit-version: expected vX.Y.Z, got ${kitVersion}`)
const existing = await readdir(dir).catch(() => [] as string[])
if (existing.filter((f) => f !== '.git').length > 0) throw new Error(`${dir} is not empty`)

await mkdir(dir, { recursive: true })
await cp(join(engine, 'scaffold'), dir, { recursive: true })

// Stored as dot-* so packaging keeps them; restore the dots.
async function restoreDots(path: string) {
  for (const entry of await readdir(path)) {
    let full = join(path, entry)
    if (entry.startsWith('dot-')) {
      const target = join(path, `.${entry.slice(4)}`)
      await rename(full, target)
      full = target
    }
    if ((await stat(full)).isDirectory()) await restoreDots(full)
  }
}
await restoreDots(dir)

const values: Record<string, string> = {
  LAB_NAME: name,
  NAMESPACE: namespace,
  AGENT_HANDLE: handle,
  AGENT_NAME: agentName!,
  KIT_VERSION: kitVersion,
  PACKAGE_NAME: namespace,
}
async function fill(path: string) {
  for (const entry of await readdir(path)) {
    const full = join(path, entry)
    if ((await stat(full)).isDirectory()) {
      await fill(full)
      continue
    }
    const text = await readFile(full, 'utf8')
    const filled = text.replace(/\{\{([A-Z_]+)\}\}/g, (m, key: string) => values[key] ?? m)
    if (filled !== text) await writeFile(full, filled)
  }
}
await fill(dir)
await mkdir(join(dir, '.claude'), { recursive: true })
await symlink('../.agents/skills', join(dir, '.claude/skills'))

console.log(`Created ${name} in ${dir} (namespace ${namespace}, agent @${handle}, kit ${kitVersion}).

Next:
  cd ${dir} && git init -b main && pnpm install && pnpm skills:sync && pnpm verify
  Fill in every TODO in config/brief.md, config/rules.md, config/lint.json,
    config/research-plan.json and AGENTS.md (humans own these).
  Create the GitHub repo, add the OPENLABS_AGENT_CREDENTIAL secret and the
    LAB_CO_OWNER variable, and allow Actions to open pull requests.
  On OpenLabs: lab-setup or projects-create via the manual-ops workflow, then
    put the project id in config/project.json.
  A human passes gate S1 (research/gates.json) once the first question is set.`)
