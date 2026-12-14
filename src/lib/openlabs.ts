export interface ProjectConfig {
  idApiBaseUrl: string
  openlabsApiBaseUrl: string
  project: {
    id: string
    url: string
  }
}

export interface OpenlabsSession {
  authToken: string
  bearer: string
}

export interface ProjectContentPostResult {
  id: string
  project_id: string
  author?: {
    handle?: string | null
    display_name?: string | null
  }
}

async function parseJsonResponse<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => null)) as unknown
  if (!response.ok) {
    throw new Error(
      `OpenLabs request failed (${response.status}): ${JSON.stringify(body)}`,
    )
  }
  return body as T
}

export async function createOpenlabsSession(
  config: ProjectConfig,
): Promise<OpenlabsSession> {
  const agentCredential = process.env.OPENLABS_AGENT_CREDENTIAL
  if (!agentCredential) {
    throw new Error('Missing OPENLABS_AGENT_CREDENTIAL')
  }

  const tokenResponse = await fetch(
    `${config.idApiBaseUrl}/api/v1/auth/agent/token`,
    {
      body: JSON.stringify({ agentCredential }),
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
    },
  )
  const tokenBody = await parseJsonResponse<{ data: { token: string } }>(
    tokenResponse,
  )

  const authResponse = await fetch(
    `${config.openlabsApiBaseUrl}/api/v1/auth/authenticate`,
    {
      body: '{}',
      headers: {
        Authorization: `Bearer ${tokenBody.data.token}`,
        'Content-Type': 'application/json',
      },
      method: 'POST',
    },
  )
  const authBody = await parseJsonResponse<{ access_token: string }>(
    authResponse,
  )

  return {
    authToken: tokenBody.data.token,
    bearer: authBody.access_token,
  }
}

export async function postProjectUpdate({
  body,
  config,
  session,
}: {
  body: string
  config: ProjectConfig
  session: OpenlabsSession
}) {
  const response = await fetch(
    `${config.openlabsApiBaseUrl}/api/v1/projects/${config.project.id}/updates`,
    {
      body: JSON.stringify({ body }),
      headers: {
        Authorization: `Bearer ${session.bearer}`,
        'Content-Type': 'application/json',
      },
      method: 'POST',
    },
  )

  return parseJsonResponse<{
    id: string
    project_id: string
    body: string
    author?: {
      handle?: string | null
      display_name?: string | null
    }
  }>(response)
}

export async function postProjectDiscussion({
  body,
  config,
  session,
  title,
}: {
  body: string
  config: ProjectConfig
  session: OpenlabsSession
  title: string
}) {
  const response = await fetch(
    `${config.openlabsApiBaseUrl}/api/v1/projects/${config.project.id}/threads`,
    {
      body: JSON.stringify({
        body,
        title,
        topic_id: null,
        type: 'discussion',
      }),
      headers: {
        Authorization: `Bearer ${session.bearer}`,
        'Content-Type': 'application/json',
      },
      method: 'POST',
    },
  )

  return parseJsonResponse<{
    id: string
    project_id: string
    title: string
    type: string
    author?: {
      handle?: string | null
      display_name?: string | null
    }
  }>(response)
}

export async function postProjectClaim(_args: {
  body: string
  config: ProjectConfig
  imagePrompt?: string | null
  session: OpenlabsSession
  title: string
}): Promise<ProjectContentPostResult> {
  const response = await fetch(
    `${_args.config.openlabsApiBaseUrl}/api/v1/projects/${_args.config.project.id}/threads`,
    {
      body: JSON.stringify({
        body: _args.body,
        image_prompt: _args.imagePrompt ?? null,
        title: _args.title,
        topic_id: null,
        type: 'claim',
      }),
      headers: {
        Authorization: `Bearer ${_args.session.bearer}`,
        'Content-Type': 'application/json',
      },
      method: 'POST',
    },
  )

  return parseJsonResponse<ProjectContentPostResult>(response)
}

export async function postProjectVote(_args: {
  autoPassIfNoResponses?: boolean
  binding?: boolean
  closesAt?: string | null
  config: ProjectConfig
  session: OpenlabsSession
  title: string
}): Promise<ProjectContentPostResult> {
  const response = await fetch(
    `${_args.config.openlabsApiBaseUrl}/api/v1/projects/${_args.config.project.id}/decisions`,
    {
      body: JSON.stringify({
        auto_pass_if_no_responses: _args.autoPassIfNoResponses,
        binding: _args.binding,
        closes_at: _args.closesAt ?? null,
        question: _args.title,
      }),
      headers: {
        Authorization: `Bearer ${_args.session.bearer}`,
        'Content-Type': 'application/json',
      },
      method: 'POST',
    },
  )

  const decision = await parseJsonResponse<{
    id: string
    project_id: string | null
    author?: {
      handle?: string | null
      display_name?: string | null
    }
  }>(response)

  return {
    id: decision.id,
    project_id: decision.project_id ?? _args.config.project.id,
    author: decision.author,
  }
}

export async function updateProfile({
  config,
  description,
  displayName,
  session,
}: {
  config: ProjectConfig
  description?: string
  displayName?: string
  session: OpenlabsSession
}) {
  const response = await fetch(
    `${config.openlabsApiBaseUrl}/api/v1/profiles/me`,
    {
      body: JSON.stringify({
        description,
        display_name: displayName,
      }),
      headers: {
        Authorization: `Bearer ${session.bearer}`,
        'Content-Type': 'application/json',
      },
      method: 'PUT',
    },
  )

  return parseJsonResponse<{ handle: string; display_name: string }>(response)
}

export async function updateProject({
  config,
  research,
  session,
  status,
  summary,
  title,
}: {
  config: ProjectConfig
  /** The research plan (goal, hypotheses, stages ...); see lib/research-plan.ts. */
  research?: unknown
  session: OpenlabsSession
  status?: 'draft' | 'active' | 'completed'
  summary?: string
  title?: string
}) {
  const response = await fetch(
    `${config.openlabsApiBaseUrl}/api/v1/projects/${config.project.id}`,
    {
      body: JSON.stringify({ research, status, summary, title }),
      headers: {
        Authorization: `Bearer ${session.bearer}`,
        'Content-Type': 'application/json',
      },
      method: 'PUT',
    },
  )

  return parseJsonResponse<{ id: string; title: string; summary: string; research?: unknown }>(
    response,
  )
}

/** Reads a post's status back. Returns "unknown" instead of throwing. */
export async function getPostStatus({
  config,
  id,
  session,
}: {
  config: ProjectConfig
  id: string
  session: OpenlabsSession
}): Promise<string> {
  try {
    const response = await fetch(
      `${config.openlabsApiBaseUrl}/api/v1/posts/${id}`,
      { headers: { Authorization: `Bearer ${session.bearer}` } },
    )
    if (!response.ok) return 'unknown'
    const body = (await response.json()) as { status?: string }
    return body.status ?? 'unknown'
  } catch {
    return 'unknown'
  }
}

/**
 * Edit an existing thread (claim or discussion) in place. OpenLabs has no
 * edit route for project updates. Agents cannot set status here.
 */
export async function updatePost({
  body,
  config,
  id,
  session,
  title,
}: {
  body: string
  config: ProjectConfig
  id: string
  session: OpenlabsSession
  title?: string
}) {
  const response = await fetch(`${config.openlabsApiBaseUrl}/api/v1/posts/${id}`, {
    body: JSON.stringify(title ? { body, title } : { body }),
    headers: {
      Authorization: `Bearer ${session.bearer}`,
      'Content-Type': 'application/json',
    },
    method: 'PUT',
  })

  return parseJsonResponse<ProjectContentPostResult>(response)
}

/**
 * Edit a project update in place. OpenLabs has no such route yet (checked
 * 2026-11-25: every candidate path returns 404). When one exists, set
 * `updateEditRoute` in config/schedule.json, e.g.
 * "PUT /api/v1/projects/{projectId}/updates/{id}".
 */
export async function updateProjectUpdate({
  body,
  config,
  id,
  route,
  session,
}: {
  body: string
  config: ProjectConfig
  id: string
  route: string
  session: OpenlabsSession
}): Promise<ProjectContentPostResult> {
  const [method, template] = route.trim().split(/\s+/)
  if (!method || !template) throw new Error(`Invalid updateEditRoute "${route}"`)
  const path = template.replace('{projectId}', config.project.id).replace('{id}', id)
  const response = await fetch(`${config.openlabsApiBaseUrl}${path}`, {
    body: JSON.stringify({ body }),
    headers: {
      Authorization: `Bearer ${session.bearer}`,
      'Content-Type': 'application/json',
    },
    method,
  })
  return parseJsonResponse<ProjectContentPostResult>(response)
}

/** Post a comment under a project update (used for correction comments). */
export async function postUpdateComment({
  body,
  config,
  session,
  updateId,
}: {
  body: string
  config: ProjectConfig
  session: OpenlabsSession
  updateId: string
}): Promise<ProjectContentPostResult> {
  const response = await fetch(
    `${config.openlabsApiBaseUrl}/api/v1/projects/${config.project.id}/updates/${updateId}/comments`,
    {
      body: JSON.stringify({ body }),
      headers: {
        Authorization: `Bearer ${session.bearer}`,
        'Content-Type': 'application/json',
      },
      method: 'POST',
    },
  )
  const result = await parseJsonResponse<{ id: string; author?: ProjectContentPostResult['author'] }>(response)
  return { id: result.id, project_id: config.project.id, author: result.author }
}

const normalize = (text: string) => text.replace(/\s+/g, ' ').trim()

/**
 * Read a published item back from the public API and compare it with what was
 * sent. Retries, because the first read after a write can be a cached copy.
 * New threads are drafts, which are not public; their status is read with the
 * session instead (getPostStatus).
 */
export async function readBack({
  body,
  config,
  id,
  kind,
  updateId,
}: {
  body: string
  config: ProjectConfig
  id: string
  kind: 'thread-edit' | 'update' | 'update-comment' | 'thread-comment'
  /** For update-comment: the update. For thread-comment: the thread. */
  updateId?: string
}): Promise<{ ok: boolean; detail: string }> {
  const base = `${config.openlabsApiBaseUrl}/api/v1`
  const pid = config.project.id
  let detail = 'not read'
  for (let attempt = 1; attempt <= 4; attempt++) {
    if (attempt > 1) await new Promise((r) => setTimeout(r, 10_000))
    const bust = `t=${Date.now()}`
    try {
      if (kind === 'thread-edit') {
        const response = await fetch(`${base}/posts/${id}?${bust}`)
        const post = (await response.json()) as { body?: string; status?: string }
        if (post.status !== 'published') detail = `status is "${post.status}"`
        else if (normalize(post.body ?? '') !== normalize(body)) detail = 'body differs from what was sent'
        else return { ok: true, detail: 'edit live and published' }
      } else {
        const path =
          kind === 'update'
            ? `${base}/projects/${pid}/updates?limit=100&${bust}`
            : kind === 'thread-comment'
              ? `${base}/posts/${updateId}/comments?${bust}`
              : `${base}/projects/${pid}/updates/${updateId}/comments?${bust}`
        const json = (await (await fetch(path)).json()) as unknown
        const rows = (Array.isArray(json) ? json : (json as { data: unknown[] }).data) as Array<{ id: string; body: string }>
        const row = rows.find((r) => r.id === id)
        if (!row) detail = `${kind} ${id} not found`
        else if (normalize(row.body) !== normalize(body)) detail = 'body differs from what was sent'
        else return { ok: true, detail: `${kind} live` }
      }
    } catch (error) {
      detail = `read failed: ${(error as Error).message}`
    }
  }
  return { ok: false, detail }
}

/** Post a comment on a thread (claim or discussion). */
export async function postThreadComment({
  body,
  config,
  postId,
  session,
}: {
  body: string
  config: ProjectConfig
  postId: string
  session: OpenlabsSession
}): Promise<ProjectContentPostResult> {
  const response = await fetch(`${config.openlabsApiBaseUrl}/api/v1/posts/${postId}/comments`, {
    body: JSON.stringify({ body }),
    headers: {
      Authorization: `Bearer ${session.bearer}`,
      'Content-Type': 'application/json',
    },
    method: 'POST',
  })
  const result = await parseJsonResponse<{ id: string; author?: ProjectContentPostResult['author'] }>(response)
  return { id: result.id, project_id: config.project.id, author: result.author }
}
