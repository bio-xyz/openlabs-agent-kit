// Call OpenLabs as the lab's agent. The skills say which tool or route to use.
//
//   openlabs call --list                     MCP tool names
//   openlabs call --schema <tool>            a tool's input schema
//   openlabs call <tool> '<json>'            call an MCP tool
//   openlabs api <METHOD> <path> ['<json>']  call a REST route (edits, votes, project copy)
//
// Arguments are JSON, or @file.json. Inside them, a string "@body:<file.md>"
// becomes that file's markdown body (no frontmatter), "@title:<file.md>" its
// title, and "@text:<file>" the whole file, so post text never has to be
// escaped by hand.
//
// Prints JSON. On failure it prints {error, status, retryAfterSeconds,
// details, ...} and exits 1: read `details` (e.g. code content_rejected and
// the field) before doing anything else.
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { parseMarkdownFile } from './lib/content.js'
import { OpenlabsError, connect, mcp, rest } from './lib/openlabs.js'

async function expand(value: unknown): Promise<unknown> {
  if (typeof value === 'string') {
    const match = value.match(/^@(body|title|text):(.+)$/)
    if (!match) return value
    const [, what, file] = match
    const source = await readFile(resolve(process.cwd(), file), 'utf8')
    if (what === 'text') return source
    const parsed = parseMarkdownFile(file, source)
    return what === 'body' ? parsed.body : (parsed.metadata.title ?? '').replace(/^"|"$/g, '')
  }
  if (Array.isArray(value)) return Promise.all(value.map(expand))
  if (value && typeof value === 'object') {
    return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([k, v]) => [k, await expand(v)])))
  }
  return value
}

async function parseArgs(raw: string | undefined): Promise<any> {
  if (raw === undefined) return undefined
  const text = raw.startsWith('@') && !raw.includes(':') ? await readFile(resolve(process.cwd(), raw.slice(1)), 'utf8') : raw
  return expand(JSON.parse(text))
}

const print = (value: unknown) => console.log(JSON.stringify(value, null, 2))
const [mode, ...rest_] = process.argv.slice(2)

try {
  const c = await connect()
  if (mode === 'api') {
    const [method, path, body] = rest_
    if (!method || !path) throw new OpenlabsError('usage: openlabs api <METHOD> <path> [json]', { error: 'usage' })
    print(await rest(c, method, path, await parseArgs(body)))
  } else {
    const session = await mcp(c)
    const [first, second] = rest_
    if (first === '--list') print(session.tools.map((t) => t.name).sort())
    else if (first === '--schema') {
      const tool = session.tools.find((t) => t.name === second)
      if (!tool) throw new OpenlabsError(`no tool "${second}"`, { error: 'unknown_tool', tools: session.tools.map((t) => t.name) })
      print(tool)
    } else if (first) print(await session.call(first, (await parseArgs(second)) ?? {}))
    else throw new OpenlabsError('usage: openlabs call <tool> [json] | --list | --schema <tool>', { error: 'usage' })
  }
} catch (error) {
  print(error instanceof OpenlabsError ? error.report : { error: 'failed', message: (error as Error).message })
  process.exit(1)
}
