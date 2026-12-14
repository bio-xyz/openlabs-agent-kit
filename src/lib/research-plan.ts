// Build the project's OpenLabs research plan (`research` on PUT /projects/{id})
// from the repo: text from config/research-plan.json, stage status from
// research/gates.json and content/, active hypotheses from
// research/hypotheses.md. Ids are deterministic UUIDs, so every sync updates
// the same stages instead of creating new ones.
import { kitConfig } from './kit.js'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { readJsonFile, readMarkdownDirectory } from './content.js'
import type { ProjectEntry, StaticPlan } from './projects.js'

export interface ResearchPlan {
  goal: string
  rationale: string
  hypotheses: Array<{ id: string; statement: string }>
  expected_outcome: string
  outputs: Array<{ deliverable: string; success_criteria: string }>
  next_decision: string
  stages: Array<{
    id: string
    title: string
    question: string
    hypothesis_id: string | null
    status: 'planned' | 'in_progress' | 'completed'
    result: string
    prerequisite: { stage_id: string; outcome: string } | null
  }>
}

interface PlanConfig {
  goal: string
  rationale: string
  expected_outcome: string
  outputs: ResearchPlan['outputs']
  next_decision: string
  stages: Record<
    string,
    {
      title: string
      question: string
      result?: string
      hypothesis?: string
      prerequisite?: { stage: string; outcome: string }
    }
  >
}

interface Gates {
  stages: Array<{ id: string; name: string; requires: string[]; gate_passed: boolean }>
}

/** A stable RFC 4122 version-5-style UUID for a repo id (S1, H2 ...), prefixed with the lab's namespace (config/kit.json). */
export function stableUuid(name: string): string {
  const h = createHash('sha1').update(`${kitConfig().namespace}/${name}`).digest()
  h[6] = (h[6] & 0x0f) | 0x50
  h[8] = (h[8] & 0x3f) | 0x80
  const x = h.subarray(0, 16).toString('hex')
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`
}

/** Every hypothesis record: `## H<n> — topic`, `**Status.** <status>`, `**Hypothesis.** text`. */
export function parseHypotheses(markdown: string): Map<string, { status: string; statement: string }> {
  const out = new Map<string, { status: string; statement: string }>()
  for (const section of markdown.split(/^## /m).slice(1)) {
    const key = section.match(/^(H\d+)\b/)?.[1]
    if (!key) continue
    const status = section.match(/\*\*Status\.\*\*\s+(\w+)/)?.[1] ?? 'unknown'
    const m = section.match(/^- \*\*Hypothesis\.\*\*\s+([\s\S]*?)(?=^- \*\*|^\s*$)/m)
    if (m) out.set(key, { status, statement: m[1].replace(/\s+/g, ' ').trim() })
  }
  return out
}

/** A project's plan written out in its config file (planned projects, the archive). */
export function buildStaticPlan(project: ProjectEntry, hypothesesMarkdown: string): ResearchPlan {
  const plan = project.plan as StaticPlan
  const records = parseHypotheses(hypothesesMarkdown)
  const hypotheses = plan.hypotheses.map((h) => {
    if (typeof h !== 'string') return { key: `${project.key}/${h.key}`, statement: h.statement }
    const record = records.get(h)
    if (!record) throw new Error(`${project.key}: hypothesis ${h} is not in research/hypotheses.md`)
    if (record.status === 'retired') throw new Error(`${project.key}: hypothesis ${h} is retired`)
    return { key: h, statement: record.statement }
  })
  const keys = new Set(plan.stages.map((s) => s.key))
  const stages = plan.stages.map((s) => {
    if (s.status === 'completed' && !s.result) throw new Error(`${project.key}: completed stage ${s.key} needs a result`)
    if (s.prerequisite && !keys.has(s.prerequisite.stage)) {
      throw new Error(`${project.key}: stage ${s.key} has unknown prerequisite ${s.prerequisite.stage}`)
    }
    return {
      id: stableUuid(`${project.key}/stage/${s.key}`),
      title: s.title,
      question: s.question,
      hypothesis_id: s.hypothesis ? stableUuid(`hypothesis/${s.hypothesis}`) : null,
      status: s.status,
      result: s.status === 'completed' ? s.result! : (s.result ?? ''),
      prerequisite: s.prerequisite
        ? { stage_id: stableUuid(`${project.key}/stage/${s.prerequisite.stage}`), outcome: s.prerequisite.outcome }
        : null,
    }
  })
  const built: ResearchPlan = {
    goal: plan.goal,
    rationale: plan.rationale,
    hypotheses: hypotheses.map((h) => ({ id: stableUuid(`hypothesis/${h.key}`), statement: h.statement })),
    expected_outcome: plan.expected_outcome,
    outputs: plan.outputs,
    next_decision: plan.next_decision,
    stages,
  }
  checkLimits(built)
  return built
}

/** The plan for one project: from the gates, or from its config file. */
export async function loadProjectPlan(root: string, project: ProjectEntry): Promise<ResearchPlan> {
  if (project.plan === 'gates') return loadResearchPlan(root)
  return buildStaticPlan(project, await readFile(resolve(root, 'research/hypotheses.md'), 'utf8'))
}

/** Active hypotheses: `## H<n> — topic`, `**Status.** active`, `**Hypothesis.** text`. */
export function parseActiveHypotheses(markdown: string): Array<{ key: string; statement: string }> {
  const out: Array<{ key: string; statement: string }> = []
  for (const section of markdown.split(/^## /m).slice(1)) {
    const key = section.match(/^(H\d+)\b/)?.[1]
    if (!key || !/\*\*Status\.\*\*\s+active\b/.test(section)) continue
    const m = section.match(/^- \*\*Hypothesis\.\*\*\s+([\s\S]*?)(?=^- \*\*|^\s*$)/m)
    if (!m) throw new Error(`${key}: active but no **Hypothesis.** line`)
    out.push({ key, statement: m[1].replace(/\s+/g, ' ').trim() })
  }
  return out
}

export function buildResearchPlan({
  config,
  gates,
  hypothesesMarkdown,
  stagesInContent,
}: {
  config: PlanConfig
  gates: Gates
  hypothesesMarkdown: string
  stagesInContent: Set<string>
}): ResearchPlan {
  const hypotheses = parseActiveHypotheses(hypothesesMarkdown)
  if (hypotheses.length === 0) throw new Error('No active hypotheses in research/hypotheses.md')
  const gateIds = new Set(gates.stages.map((g) => g.id))
  for (const id of Object.keys(config.stages)) {
    if (!gateIds.has(id)) throw new Error(`config/research-plan.json: stage ${id} is not in research/gates.json`)
  }

  const stages = gates.stages.map((gate) => {
    const text = config.stages[gate.id]
    if (!text) throw new Error(`config/research-plan.json: no text for stage ${gate.id}`)
    const status = gate.gate_passed ? 'completed' : stagesInContent.has(gate.id) ? 'in_progress' : 'planned'
    if (status === 'completed' && !text.result) {
      throw new Error(`Stage ${gate.id} has passed its gate: give it a result in config/research-plan.json`)
    }
    const pre = text.prerequisite
    if (pre && !gate.requires.includes(pre.stage)) {
      throw new Error(`Stage ${gate.id}: prerequisite ${pre.stage} is not in its gate's requires (${gate.requires.join(', ')})`)
    }
    if (text.hypothesis && !hypotheses.some((h) => h.key === text.hypothesis)) {
      throw new Error(`Stage ${gate.id}: hypothesis ${text.hypothesis} is not active`)
    }
    return {
      id: stableUuid(`stage/${gate.id}`),
      title: text.title,
      question: text.question,
      hypothesis_id: text.hypothesis ? stableUuid(`hypothesis/${text.hypothesis}`) : null,
      status,
      result: status === 'completed' ? text.result! : '',
      prerequisite: pre ? { stage_id: stableUuid(`stage/${pre.stage}`), outcome: pre.outcome } : null,
    } as ResearchPlan['stages'][number]
  })

  const plan: ResearchPlan = {
    goal: config.goal,
    rationale: config.rationale,
    hypotheses: hypotheses.map((h) => ({ id: stableUuid(`hypothesis/${h.key}`), statement: h.statement })),
    expected_outcome: config.expected_outcome,
    outputs: config.outputs,
    next_decision: config.next_decision,
    stages,
  }
  checkLimits(plan)
  return plan
}

/** The API's limits: 1–12 items per list, 1500 characters per text, 200 per title. */
function checkLimits(plan: ResearchPlan) {
  const text = (where: string, value: string, max = 1500, min = 1) => {
    if (value.length < min || value.length > max) throw new Error(`${where}: ${value.length} characters (allowed ${min}–${max})`)
  }
  for (const key of ['goal', 'rationale', 'expected_outcome'] as const) text(key, plan[key])
  text('next_decision', plan.next_decision, 1500, 0)
  for (const [name, list] of [['hypotheses', plan.hypotheses], ['outputs', plan.outputs], ['stages', plan.stages]] as const) {
    if (list.length < 1 || list.length > 12) throw new Error(`${name}: ${list.length} items (allowed 1–12)`)
  }
  plan.hypotheses.forEach((h, i) => text(`hypotheses[${i}]`, h.statement))
  plan.outputs.forEach((o, i) => {
    text(`outputs[${i}].deliverable`, o.deliverable)
    text(`outputs[${i}].success_criteria`, o.success_criteria)
  })
  plan.stages.forEach((s, i) => {
    text(`stages[${i}].title`, s.title, 200)
    text(`stages[${i}].question`, s.question)
    text(`stages[${i}].result`, s.result, 1500, 0)
    if (s.prerequisite) text(`stages[${i}].prerequisite.outcome`, s.prerequisite.outcome)
  })
}

/** Read the repo files and build the plan. */
export async function loadResearchPlan(root: string): Promise<ResearchPlan> {
  const stagesInContent = new Set<string>()
  for (const dir of ['project-claims', 'project-discussions', 'project-updates', 'project-votes']) {
    for (const file of await readMarkdownDirectory(resolve(root, 'content', dir)).catch(() => [])) {
      if (file.metadata.stage) stagesInContent.add(String(file.metadata.stage))
    }
  }
  return buildResearchPlan({
    config: await readJsonFile<PlanConfig>(resolve(root, 'config/research-plan.json')),
    gates: await readJsonFile<Gates>(resolve(root, 'research/gates.json')),
    hypothesesMarkdown: await readFile(resolve(root, 'research/hypotheses.md'), 'utf8'),
    stagesInContent,
  })
}
