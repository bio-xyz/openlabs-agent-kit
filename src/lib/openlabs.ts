// The agent's connection to OpenLabs: mint a bearer from the agent credential,
// then call MCP tools or REST routes with it.
//
// The credential and the bearer are never printed (except as a masked
// GitHub Actions env value by `openlabs sign-in`), and are only ever sent to
// https hosts under bio.xyz: config/project.json may point at staging
// (openlabsApiBaseUrl, idApiBaseUrl), never at another domain.
//
// OPENLABS_BEARER, when set, is used as is: a run signs in once (the bearer
// lasts an hour) instead of on every call, which OpenLabs rate-limits.
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { kitConfig, labRoot } from './kit.js'

const PRODUCTION = { api: 'https://api.openlabs.bio.xyz', idApi: 'https://api.id.bio.xyz' }

/** An https origin under bio.xyz, or an error naming the setting. */
export function trustedOrigin(value: unknown, setting: string): string {
  let url: URL
  try {
    url = new URL(String(value))
  } catch {
    throw new OpenlabsError(`${setting} is not a URL`, { error: 'bad_config', setting })
  }
  const host = url.hostname.toLowerCase()
  if (url.protocol !== 'https:' || url.username || url.password || (host !== 'bio.xyz' && !host.endsWith('.bio.xyz'))) {
    throw new OpenlabsError(`${setting} must be an https URL under bio.xyz`, { error: 'bad_config', setting })
  }
  return url.origin
}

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
  const api = trustedOrigin(project.openlabsApiBaseUrl ?? PRODUCTION.api, 'openlabsApiBaseUrl')
  const idApi = trustedOrigin(project.idApiBaseUrl ?? PRODUCTION.idApi, 'idApiBaseUrl')
  const bearer = process.env.OPENLABS_BEARER
  if (bearer) return { api, bearer }
  const agentCredential = process.env.OPENLABS_AGENT_CREDENTIAL
  if (!agentCredential) throw new OpenlabsError('neither OPENLABS_BEARER nor OPENLABS_AGENT_CREDENTIAL is set', { error: 'no_credential' })
  // Sign-in failures report the status only: an error body could echo what was sent.
  const token = await signIn(await fetch(`${idApi}/api/v1/auth/agent/token`, post({ agentCredential })), 'agent token')
  const auth = await signIn(
    await fetch(`${api}/api/v1/auth/authenticate`, { ...post({}), headers: { ...JSON_HEADERS, Authorization: `Bearer ${token?.data?.token}` } }),
    'authenticate',
  )
  if (!auth?.access_token) throw new OpenlabsError('authenticate returned no bearer', { error: 'sign_in_failed', step: 'authenticate' })
  return { api, bearer: auth.access_token }
}

const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])

/** An HTTP entity tag as OpenLabs sends it (`"1797263915615"`), weak or strong. */
const ETAG = /^(W\/)?"[\x21\x23-\x7e]{1,128}"$/

export interface RestOptions {
  /** Send `If-Match` with this ETag (writes only), so a stale edit gets 412 instead of overwriting. */
  ifMatch?: string
}

/** Refuse an If-Match on GET, or one that is not a well-formed ETag (no header injection). */
export function checkIfMatch(method: string, ifMatch: string | undefined) {
  if (ifMatch === undefined) return
  if (method.toUpperCase() === 'GET') throw new OpenlabsError('If-Match is for writes, not GET', { error: 'usage' })
  if (!ETAG.test(ifMatch)) throw new OpenlabsError('If-Match must be an ETag as GET returned it, quotes included', { error: 'usage' })
}

/** A REST call on the OpenLabs API: `rest(c, 'PUT', '/api/v1/posts/<id>', { title, body })`. */
export async function rest(c: Connection, method: string, path: string, body?: unknown, options: RestOptions = {}): Promise<unknown> {
  return (await restWithEtag(c, method, path, body, options)).body
}

/** Like `rest`, and also returns the response's `ETag` (null when it sends none). */
export async function restWithEtag(
  c: Connection,
  method: string,
  path: string,
  body?: unknown,
  { ifMatch }: RestOptions = {},
): Promise<{ etag: string | null; body: unknown }> {
  method = method.toUpperCase()
  if (!METHODS.has(method)) throw new OpenlabsError(`unsupported method ${method}`, { error: 'usage' })
  if (!/^\/api\/v1\/[A-Za-z0-9\-._~/?=&%,:]*$/.test(path) || path.includes('..') || path.includes('//')) {
    throw new OpenlabsError('path must be an OpenLabs API path starting /api/v1/', { error: 'usage', path })
  }
  checkIfMatch(method, ifMatch)
  const response = await fetch(`${c.api}${path}`, {
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { ...JSON_HEADERS, Authorization: `Bearer ${c.bearer}`, ...(ifMatch ? { 'If-Match': ifMatch } : {}) },
    method,
    redirect: 'error',
  })
  const etag = response.headers.get('etag')
  return { etag: etag && ETAG.test(etag) ? etag : null, body: await json(response, `${method} ${path}`) }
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
      redirect: 'error',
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
const post = (body: unknown) => ({ body: JSON.stringify(body), headers: JSON_HEADERS, method: 'POST', redirect: 'error' as const })

async function signIn(response: Response, step: string): Promise<any> {
  const text = await response.text()
  if (!response.ok) {
    throw new OpenlabsError(`${step} failed (${response.status})`, { error: 'sign_in_failed', step, status: response.status })
  }
  try {
    return JSON.parse(text)
  } catch {
    throw new OpenlabsError(`${step} returned no JSON`, { error: 'sign_in_failed', step })
  }
}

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
