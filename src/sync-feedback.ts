import { labRoot } from './lib/kit.js'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { readJsonFile } from './lib/content.js'
import type { ProjectConfig } from './lib/openlabs.js'

const root = labRoot()
const config = await readJsonFile<ProjectConfig>(
  resolve(root, 'config/project.json'),
)

async function getJson(path: string) {
  const response = await fetch(`${config.openlabsApiBaseUrl}${path}`)
  if (!response.ok) {
    throw new Error(`OpenLabs GET failed (${response.status}) for ${path}`)
  }
  return response.json() as Promise<unknown>
}

const project = await getJson(`/api/v1/projects/${config.project.id}`)
const updates = await getJson(`/api/v1/projects/${config.project.id}/updates`)
const output = {
  fetchedAt: new Date().toISOString(),
  project,
  updates,
}

const feedbackDir = resolve(root, 'feedback')
await mkdir(feedbackDir, { recursive: true })
await writeFile(
  resolve(feedbackDir, 'project-snapshot.json'),
  `${JSON.stringify(output, null, 2)}\n`,
)

console.log('Wrote feedback/project-snapshot.json')
