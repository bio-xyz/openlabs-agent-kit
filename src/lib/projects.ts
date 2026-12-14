// The Lab's research projects: one file per project in config/projects/.
//
// `config.project` (config/project.json) stays the project new posts go to by
// default. A post can name another with `project: <key>` in its frontmatter.
// Corrections and pings under an existing update or thread go to the project
// the ledger recorded for it.
import { readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { readJsonFile, writeJsonFile } from './content.js'
import type { ProjectConfig } from './openlabs.js'

export interface StaticStage {
  key: string
  title: string
  question: string
  status: 'planned' | 'in_progress' | 'completed'
  result?: string
  hypothesis?: string
  prerequisite?: { stage: string; outcome: string }
}

export interface StaticPlan {
  goal: string
  rationale: string
  expected_outcome: string
  outputs: Array<{ deliverable: string; success_criteria: string }>
  next_decision: string
  /** Hypothesis keys from research/hypotheses.md (any status but retired), or inline statements. */
  hypotheses: Array<string | { key: string; statement: string }>
  stages: StaticStage[]
}

export interface ProjectEntry {
  key: string
  /** OpenLabs id; null until `pnpm projects:create` makes it. */
  id: string | null
  /** The project new posts go to when they name none (exactly one). */
  default?: boolean
  title: string
  status: 'draft' | 'active' | 'completed'
  topic?: string
  tags?: string[]
  summary: string[]
  /** "gates": built from research/gates.json and config/research-plan.json. */
  plan: 'gates' | StaticPlan
  /** Ledger slugs or thread ids that belong in this project. */
  threads: string[]
  /** Set by `pnpm projects:publish` once the project reads back as public. */
  published: boolean
  /** Whether sync (update:project) sends this project's copy and plan. */
  sync: boolean
}

export const PROJECTS_DIR = 'config/projects'

export async function loadProjects(root: string): Promise<ProjectEntry[]> {
  const dir = resolve(root, PROJECTS_DIR)
  const files = (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith('.json')).sort()
  const projects = await Promise.all(files.map((f) => readJsonFile<ProjectEntry>(resolve(dir, f))))
  for (const [i, p] of projects.entries()) {
    if (`${p.key}.json` !== files[i]) throw new Error(`${PROJECTS_DIR}/${files[i]}: key "${p.key}" must match the file name`)
  }
  if (projects.length > 0 && projects.filter((p) => p.default).length !== 1) {
    throw new Error(`${PROJECTS_DIR}: exactly one project must have "default": true`)
  }
  return projects
}

export async function saveProject(root: string, project: ProjectEntry) {
  await writeJsonFile(resolve(root, PROJECTS_DIR, `${project.key}.json`), project)
}

/** The OpenLabs project id a new post goes to. */
export function projectIdForPost(
  projects: ProjectEntry[],
  config: ProjectConfig,
  key: string | undefined,
): string {
  if (!key) return config.project.id
  const project = projects.find((p) => p.key === key)
  if (!project) throw new Error(`unknown project "${key}" (see ${PROJECTS_DIR})`)
  if (!project.id) throw new Error(`project "${key}" has not been created yet (pnpm projects:create)`)
  return project.id
}

/** A copy of the config whose `project.id` is the given project. */
export function withProject(config: ProjectConfig, id: string): ProjectConfig {
  return id === config.project.id ? config : { ...config, project: { ...config.project, id } }
}
