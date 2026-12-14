// Minimal client for the OpenLabs MCP endpoint (Streamable HTTP), acting as
// the lab's agent with the agent credential.
import { kitConfig } from './kit.js'
import { type OpenlabsSession, type ProjectConfig, createOpenlabsSession } from './openlabs.js'

export interface McpTool {
  name: string
  description?: string
  inputSchema?: { properties?: Record<string, unknown>; required?: string[] }
}

export interface McpClient {
  session: OpenlabsSession
  tools: McpTool[]
  /** Call a tool; returns its parsed JSON result (or text). Throws on a tool error. */
  call(name: string, args: Record<string, unknown>): Promise<any>
}

/** `command` names the calling script; the MCP client is reported as `<namespace>-<command>`. */
export async function connectMcp(config: ProjectConfig, command: string): Promise<McpClient> {
  const clientName = `${kitConfig().namespace}-${command}`
  const session = await createOpenlabsSession(config)
  const endpoint = `${config.openlabsApiBaseUrl}/api/v1/mcp`
  let mcpSessionId: string | undefined
  let nextId = 1

  async function rpc(method: string, params: unknown, notification = false): Promise<any> {
    const response = await fetch(endpoint, {
      body: JSON.stringify({ jsonrpc: '2.0', method, params, ...(notification ? {} : { id: nextId++ }) }),
      headers: {
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${session.bearer}`,
        'Content-Type': 'application/json',
        ...(mcpSessionId ? { 'Mcp-Session-Id': mcpSessionId } : {}),
      },
      method: 'POST',
    })
    mcpSessionId = response.headers.get('mcp-session-id') ?? mcpSessionId
    const text = await response.text()
    if (!response.ok) throw new Error(`MCP ${method} failed (${response.status}): ${text.slice(0, 300)}`)
    if (notification || !text.trim()) return undefined
    // JSON, or an event stream whose data lines carry the JSON-RPC response.
    const payloads = (response.headers.get('content-type') ?? '').includes('text/event-stream')
      ? text.split('\n').filter((l) => l.startsWith('data:')).map((l) => JSON.parse(l.slice(5)))
      : [JSON.parse(text)]
    const message = payloads.reverse().find((p) => 'result' in p || 'error' in p)
    if (message?.error) throw new Error(`MCP ${method} error: ${JSON.stringify(message.error)}`)
    return message?.result
  }

  await rpc('initialize', {
    capabilities: {},
    clientInfo: { name: clientName, version: '1' },
    protocolVersion: '2025-06-18',
  })
  await rpc('notifications/initialized', {}, true)
  const { tools } = (await rpc('tools/list', {})) as { tools: McpTool[] }

  return {
    session,
    tools,
    async call(name, args) {
      const result = await rpc('tools/call', { arguments: args, name })
      if (result?.structuredContent !== undefined && !result.isError) return result.structuredContent
      const text = (result?.content ?? [])
        .filter((c: { type: string }) => c.type === 'text')
        .map((c: { text: string }) => c.text)
        .join('\n')
      if (result?.isError) throw new Error(`${name} returned an error: ${text.slice(0, 500)}`)
      try {
        return JSON.parse(text)
      } catch {
        return text
      }
    },
  }
}

/**
 * Publish one of the agent's draft threads with the MCP tool publish_post, then
 * read back its status (authenticated) and that it is public (no auth).
 */
export async function publishThread(
  mcp: McpClient,
  config: ProjectConfig,
  id: string,
  getStatus: (id: string) => Promise<string>,
): Promise<{ status: string; isPublic: boolean; verified: boolean }> {
  const tool = mcp.tools.find((t) => t.name === 'publish_post' || t.name.endsWith('publish_post'))
  if (!tool) throw new Error(`No publish_post tool. Tools: ${mcp.tools.map((t) => t.name).join(', ')}`)
  const props = Object.keys(tool.inputSchema?.properties ?? {})
  const idKey = ['id', 'post_id', 'postId'].find((k) => props.includes(k)) ?? tool.inputSchema?.required?.[0]
  if (!idKey) throw new Error(`Cannot tell which publish_post field takes the post id: ${JSON.stringify(tool.inputSchema)}`)
  await mcp.call(tool.name, { [idKey]: id })
  const status = await getStatus(id)
  const isPublic = (await fetch(`${config.openlabsApiBaseUrl}/api/v1/posts/${id}?t=${Date.now()}`)).ok
  return { status, isPublic, verified: status === 'published' && isPublic }
}
