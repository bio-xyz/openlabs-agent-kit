import { labRoot } from './lib/kit.js'
import { resolve } from 'node:path'
import { readJsonFile } from './lib/content.js'
import {
  type ProjectConfig,
  createOpenlabsSession,
  updateProfile,
} from './lib/openlabs.js'

interface ProfileCopy {
  description: string
  displayName: string
}

const root = labRoot()
const config = await readJsonFile<ProjectConfig>(
  resolve(root, 'config/project.json'),
)
const profile = await readJsonFile<ProfileCopy>(
  resolve(root, 'config/profile.json'),
)

const session = await createOpenlabsSession(config)
const result = await updateProfile({
  config,
  description: profile.description,
  displayName: profile.displayName,
  session,
})

console.log(JSON.stringify(result, null, 2))
