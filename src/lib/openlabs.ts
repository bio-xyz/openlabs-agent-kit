// The agent's connection to OpenLabs: mint a bearer from the agent credential,
// then call MCP tools or REST routes with it. Nothing here prints the
// credential or the bearer.
//
// config/project.json may set openlabsApiBaseUrl and idApiBaseUrl (staging);
// production is the default.
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { kitConfig, labRoot } from './kit.js'

export interface Connection {
  api: string
  bearer: string
}

/** A failed call, with what OpenLabs said (status, Retry-After, details). */
export class OpenlabsError extends Error {
  constructor(
    message: string,
    readonly report: Record<string, unknown>,
  ) {
    super(message)
  }
}

export async function connect(root = labRoot()): Promise<Connection> {
  const project = JSON.parse(await readFile(resolve(root, 'config/project.json'), 'utf8').catch(() => '{}'))
  const api = project.openlabsApiBaseUrl ?? 'https://api.openlabs.bio.xyz'
  const idApi = project.idApiBaseUrl ?? 'https://api.id.bio.xyz'
  const agentCredential = process.env.OPENLABS_AGENT_CREDENTIAL
  if (!agentCredential) throw new OpenlabsError('OPENLABS_AGENT_CREDENTIAL is not set', { error: 'no_credential' })
  const token = await json(await fetch(`${idApi}/api/v1/auth/agent/token`, post({ agentCredential })), 'agent token')
  const auth = await json(
    await fetch(`${api}/api/v1/auth/authenticate`, { ...post({}), headers: { ...JSON_HEADERS, Authorization: `Bearer ${token.data.token}` } }),
    'authenticate',
  )
  return { api, bearer: auth.access_token }
}

/** A REST call: `rest(c, 'PUT', '/api/v1/posts/<id>', { title, body })`. */
export async function rest(c: Connection, method: string, path: string, body?: unknown): Promise<unknown> {
  const response = await fetch(`${c.api}${path.startsWith('/') ? path : `/${path}`}`, {
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { ...JSON_HEADERS, Authorization: `Bearer ${c.bearer}` },
    method: method.toUpperCase(),
  })
  return json(response, `${method.toUpperCase()} ${path}`)
}

/** An MCP session: list tools, read a tool's schema, call a tool. */
export async function mcp(c: Connection) {
  let sessionId: string | undefined
  let nextId = 1
  async function rpc(method: string, params: unknown, notification = false): Promise<any> {
    const response = await fetch(`${c.api}/api/v1/mcp`, {
      body: JSON.stringify({ jsonrpc: '2.0', method, params, ...(notification ? {} : { id: nextId++ }) }),
      headers: {
        ...JSON_HEADERS,
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${c.bearer}`,
        ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}),
      },
      method: 'POST',
    })
    sessionId = response.headers.get('mcp-session-id') ?? sessionId
    const text = await response.text()
    if (!response.ok) throw failure(response, text, `MCP ${method}`)
    if (notification || !text.trim()) return undefined
    const messages = (response.headers.get('content-type') ?? '').includes('text/event-stream')
      ? text.split('\n').filter((l) => l.startsWith('data:')).map((l) => JSON.parse(l.slice(5)))
      : [JSON.parse(text)]
    const message = messages.reverse().find((m) => 'result' in m || 'error' in m)
    if (message?.error) throw new OpenlabsError(`MCP ${method}: ${message.error.message}`, { error: 'mcp_error', details: message.error })
    return message?.result
  }
  await rpc('initialize', {
    capabilities: {},
    clientInfo: { name: `${kitConfig().namespace ?? 'openlabs'}-agent`, version: '1' },
    protocolVersion: '2025-06-18',
  })
  await rpc('notifications/initialized', {}, true)
  const { tools } = (await rpc('tools/list', {})) as { tools: Array<{ name: string; description?: string; inputSchema?: unknown }> }

  return {
    tools,
    async call(name: string, args: Record<string, unknown>): Promise<unknown> {
      const result = await rpc('tools/call', { arguments: args, name })
      const text = (result?.content ?? []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('\n')
      if (result?.isError) {
        // OpenLabs puts the REST error details (code, field, retryAfterSeconds) in structuredContent.
        throw new OpenlabsError(`${name}: ${text.slice(0, 300)}`, { error: 'tool_error', tool: name, message: text, details: result.structuredContent })
      }
      if (result?.structuredContent !== undefined) return result.structuredContent
      try {
        return JSON.parse(text)
      } catch {
        return text
      }
    },
  }
}

const JSON_HEADERS = { 'Content-Type': 'application/json' }
const post = (body: unknown) => ({ body: JSON.stringify(body), headers: JSON_HEADERS, method: 'POST' })

function failure(response: Response, text: string, what: string) {
  let body: unknown = text.slice(0, 2000)
  try {
    body = JSON.parse(text)
  } catch {}
  const retryAfter = response.headers.get('retry-after')
  return new OpenlabsError(`${what} failed (${response.status})`, {
    error: 'http_error',
    status: response.status,
    ...(retryAfter ? { retryAfterSeconds: Number(retryAfter) } : {}),
    body,
  })
}

async function json(response: Response, what: string): Promise<any> {
  const text = await response.text()
  if (!response.ok) throw failure(response, text, what)
  return text.trim() ? JSON.parse(text) : null
}
