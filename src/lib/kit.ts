// Where the lab lives, and the lab's settings for the shared engine.
//
// Every command runs from the lab repo's root (the GitHub workflows and
// `pnpm <script>` both do), so the lab is the working directory, not the
// folder this file sits in. OPENLABS_LAB_ROOT overrides it.
//
// config/kit.json:
//   namespace    prefix for the deterministic stage and hypothesis ids sent to
//                OpenLabs. Never change it once a plan is live: every id
//                would change and OpenLabs would see new stages.
//   agentHandle  the agent's OpenLabs handle, used to tell its own threads
//                and comments from everyone else's.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export interface KitConfig {
  namespace: string
  agentHandle: string
}

export function labRoot(): string {
  return resolve(process.env.OPENLABS_LAB_ROOT ?? process.cwd())
}

let cached: { root: string; config: KitConfig } | undefined

export function kitConfig(root = labRoot()): KitConfig {
  if (cached?.root === root) return cached.config
  const path = resolve(root, 'config/kit.json')
  let config: KitConfig
  try {
    config = JSON.parse(readFileSync(path, 'utf8')) as KitConfig
  } catch (error) {
    throw new Error(`${path}: cannot read the lab's kit settings (${(error as Error).message})`)
  }
  for (const key of ['namespace', 'agentHandle'] as const) {
    if (typeof config[key] !== 'string' || !config[key]) throw new Error(`${path}: "${key}" must be a non-empty string`)
  }
  cached = { root, config }
  return config
}

/** The engine's own folder (its lint base, templates, skills), wherever it is installed. */
export function engineDir(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), '../..')
}

interface LintFile {
  extends?: string
  allowedNumbers?: string[]
  labelledKinds?: string[]
  bannedPatterns?: unknown[]
  [key: string]: unknown
}

/**
 * The lab's lint rules (config/lint.json) on top of the engine's base
 * (lint/<extends>.json): the lab's banned patterns run first, then the
 * base's; lab settings replace base settings; lists of allowed numbers and
 * labelled kinds are joined.
 */
export function loadLintConfig<T>(root = labRoot()): T {
  const read = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as LintFile
  const lab = read(resolve(root, 'config/lint.json'))
  if (!lab.extends) return lab as T
  const base = read(resolve(engineDir(), 'lint', `${lab.extends}.json`))
  const { $comment: _baseComment, ...baseRules } = base
  const { extends: _extends, ...labRules } = lab
  const join = (key: 'allowedNumbers' | 'labelledKinds') => [...new Set([...(base[key] ?? []), ...(lab[key] ?? [])])]
  return {
    ...baseRules,
    ...labRules,
    allowedNumbers: join('allowedNumbers'),
    labelledKinds: join('labelledKinds'),
    bannedPatterns: [...(lab.bannedPatterns ?? []), ...(base.bannedPatterns ?? [])],
  } as T
}
