// Call OpenLabs as the lab's agent. The skills say which tool or route to use.
//
//   openlabs call --list                     MCP tool names
//   openlabs call --schema <tool>            a tool's input schema
//   openlabs call <tool> '<json>'            call an MCP tool
//   openlabs api <METHOD> <path> ['<json>']  call a REST route (edits, votes, project copy)
//     --etag                                 GET: print {etag, body}, the ETag to send back
//     --if-match '<etag>'                    write: send If-Match; a 412 means someone
//                                            else edited it since that GET
//   openlabs sign-in                         GitHub Actions only: sign in once and hand
//                                            later steps a masked OPENLABS_BEARER
//
// Arguments are JSON, or @file.json. Inside them, a string "@body:<file.md>"
// becomes that file's markdown body (no frontmatter), "@title:<file.md>" its
// title, and "@text:<file>" the whole file, so post text never has to be
// escaped by hand. Only the lab's own records can be sent this way: files
// under content/, drafts/, research/, journal/, templates/ or config/, never a hidden
// file or anything outside the lab.
//
// Prints JSON. On failure it prints {error, status, retryAfterSeconds,
// details, ...} and exits 1: read `details` (e.g. code content_rejected and
// the field) before doing anything else.
import { appendFile, readFile, realpath } from 'node:fs/promises'
import { relative, resolve, sep } from 'node:path'
import { parseMarkdownFile } from './lib/content.js'
import { labRoot } from './lib/kit.js'
import { OpenlabsError, checkIfMatch, connect, mcp, rest, restWithEtag } from './lib/openlabs.js'

const SENDABLE = ['content', 'drafts', 'research', 'journal', 'templates', 'config']

/** Read a lab file that may be sent to OpenLabs, refusing anything else. */
async function readLabFile(file: string): Promise<string> {
  const root = await realpath(labRoot())
  const refuse = () => {
    throw new OpenlabsError(`refusing to send ${file}: only files under ${SENDABLE.join('/, ')}/ in the lab`, { error: 'file_refused', file })
  }
  const path = await realpath(resolve(process.cwd(), file)).catch(refuse)
  const parts = relative(root, path).split(sep)
  if (parts[0] === '..' || !SENDABLE.includes(parts[0]) || parts.some((p) => p.startsWith('.'))) refuse()
  return readFile(path, 'utf8')
}

async function expand(value: unknown): Promise<unknown> {
  if (typeof value === 'string') {
    const match = value.match(/^@(body|title|text):(.+)$/)
    if (!match) return value
    const [, what, file] = match
    const source = await readLabFile(file)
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
  const text = raw.startsWith('@') && !raw.includes(':') ? await readLabFile(raw.slice(1)) : raw
  return expand(JSON.parse(text))
}

const print = (value: unknown) => console.log(JSON.stringify(value, null, 2))
const [mode, ...args] = process.argv.slice(2)

try {
  // Arguments are read and checked before signing in, so a refused file never
  // costs a sign-in.
  if (mode === 'sign-in') {
    // The bearer goes to later steps through $GITHUB_ENV, masked in the log
    // first. Anywhere else this would print a secret, so it refuses.
    const envFile = process.env.GITHUB_ENV
    if (process.env.GITHUB_ACTIONS !== 'true' || !envFile) {
      throw new OpenlabsError('sign-in runs only in GitHub Actions', { error: 'usage', message: 'sign-in runs only in GitHub Actions' })
    }
    delete process.env.OPENLABS_BEARER
    const { bearer } = await connect()
    if (!/^[A-Za-z0-9\-._~+/=]+$/.test(bearer)) throw new OpenlabsError('authenticate returned a malformed bearer', { error: 'sign_in_failed' })
    console.log(`::add-mask::${bearer}`)
    await appendFile(envFile, `OPENLABS_BEARER=${bearer}\n`)
    print({ signedIn: true, expiresIn: 'about an hour' })
  } else if (mode === 'api') {
    const apiArgs = [...args]
    const flag = (name: string, takesValue: boolean): string | boolean | undefined => {
      const i = apiArgs.indexOf(name)
      if (i === -1) return undefined
      const value = takesValue ? apiArgs[i + 1] : true
      if (value === undefined) throw new OpenlabsError(`${name} needs a value`, { error: 'usage' })
      apiArgs.splice(i, takesValue ? 2 : 1)
      return value
    }
    const ifMatch = flag('--if-match', true) as string | undefined
    const showEtag = flag('--etag', false) === true
    const [method, path, body] = apiArgs
    if (!method || !path || apiArgs.length > 3) {
      throw new OpenlabsError("usage: openlabs api <METHOD> <path> [json] [--etag | --if-match '<etag>']", { error: 'usage' })
    }
    if (showEtag && method.toUpperCase() !== 'GET') throw new OpenlabsError('--etag is for GET', { error: 'usage' })
    checkIfMatch(method, ifMatch)
    const payload = await parseArgs(body)
    const connection = await connect()
    print(showEtag ? await restWithEtag(connection, method, path) : await rest(connection, method, path, payload, { ifMatch }))
  } else {
    const [first, second] = args
    if (!first) throw new OpenlabsError('usage: openlabs call <tool> [json] | --list | --schema <tool>', { error: 'usage' })
    const payload = first.startsWith('--') ? undefined : ((await parseArgs(second)) ?? {})
    const session = await mcp(await connect())
    if (first === '--list') print(session.tools.map((t) => t.name).sort())
    else if (first === '--schema') {
      const tool = session.tools.find((t) => t.name === second)
      if (!tool) throw new OpenlabsError(`no tool "${second}"`, { error: 'unknown_tool', tools: session.tools.map((t) => t.name) })
      print(tool)
    } else print(await session.call(first, payload))
  }
} catch (error) {
  print(error instanceof OpenlabsError ? error.report : { error: 'failed', message: (error as Error).message })
  process.exit(1)
}
