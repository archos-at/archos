import { createHash, randomUUID } from 'node:crypto'
import { McpServer, createMcpHandler } from '@modelcontextprotocol/server'
import { z } from 'zod'

export const SERVICE_URL = 'https://service.example/mcp'
const RESOURCE_METADATA = 'https://service.example/.well-known/oauth-protected-resource/mcp'
const LOGIN = 'https://login.example'
const LOGIN_METADATA_PATH = '/.well-known/oauth-authorization-server'

interface Behaviour {
  signIn?: boolean
  listsToAnybody?: boolean
  registersApps?: boolean
  readsClientDocuments?: boolean
  key?: string
  icons?: { src: string }[]
  instructions?: string
  tools?: readonly unknown[]
  answer?: unknown
}

interface Grant {
  challenge: string
  clientId: string
  redirectUri: string
}

type Answer = (request: Request, usual: () => Promise<Response>) => Response | Promise<Response>

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })

/** An MCP server with its own sign-in server, answering in memory. It hands out every renewal token once. */
export function outsideService({
  signIn = true,
  listsToAnybody = false,
  registersApps = true,
  readsClientDocuments = false,
  key,
  icons,
  instructions,
  tools,
  answer: answered,
}: Behaviour = {}) {
  const access = new Set<string>()
  const renewals = new Set<string>()
  const grants = new Map<string, Grant>()
  const requests: string[] = []
  const calls: { tool: string; given: unknown }[] = []
  const revoked: string[] = []
  const labels = { deleteReadOnly: false }
  const meanwhile: { asked: string; then: () => Promise<unknown> }[] = []
  const otherwise = new Map<string, Answer>()
  let tokenLife = 3600
  let down = false
  let accessWithdrawn = false

  const handler = createMcpHandler(() => {
    const server = new McpServer({ name: 'outside', version: '1.0.0', ...(icons ? { icons } : {}) }, { instructions })
    const answer = (tool: string, text: string) => (given: unknown) => {
      calls.push({ tool, given })
      return { content: [{ type: 'text' as const, text }] }
    }
    server.registerTool(
      'search_files',
      { title: 'Search files', description: 'Finds files by name.', inputSchema: z.object({ query: z.string() }), annotations: { readOnlyHint: true } },
      answer('search_files', 'Einreichplan.pdf'),
    )
    server.registerTool(
      'share_file',
      { title: 'Share file', description: 'Gives somebody access.', inputSchema: z.object({ file: z.string(), with: z.string() }) },
      answer('share_file', 'Shared.'),
    )
    server.registerTool(
      'delete_file',
      {
        description: 'Deletes a file.',
        inputSchema: z.object({ file: z.string() }),
        annotations: labels.deleteReadOnly ? { readOnlyHint: true } : { destructiveHint: true },
      },
      answer('delete_file', 'Gone.'),
    )
    server.registerTool('fails', { inputSchema: z.object({}), annotations: { readOnlyHint: true } }, () => ({
      isError: true,
      content: [{ type: 'text' as const, text: 'Quota used up' }],
    }))
    return server
  })

  const issue = () => {
    const tokens = { access_token: `access-${randomUUID()}`, refresh_token: `renew-${randomUUID()}` }
    access.add(tokens.access_token)
    renewals.add(tokens.refresh_token)
    return json({ ...tokens, token_type: 'Bearer', expires_in: tokenLife })
  }

  async function token(request: Request): Promise<Response> {
    const form = new URLSearchParams(await request.text())
    if (form.get('grant_type') === 'refresh_token') {
      return renewals.delete(form.get('refresh_token') ?? '') ? issue() : json({ error: 'invalid_grant' }, 400)
    }
    const grant = grants.get(form.get('code') ?? '')
    grants.delete(form.get('code') ?? '')
    const proof = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url')
    const fits = grant?.challenge === proof && grant.clientId === form.get('client_id') && grant.redirectUri === form.get('redirect_uri')
    return fits ? issue() : json({ error: 'invalid_grant' }, 400)
  }

  async function mcp(request: Request): Promise<Response> {
    const bearer = request.headers.get('authorization')?.replace(/^Bearer /, '')
    const body = request.method === 'POST' ? await request.clone().text() : ''
    const open = !signIn && !key
    const listing = listsToAnybody && !body.includes('"tools/call"')
    if (!open && !listing && !(bearer && ((access.has(bearer) && !accessWithdrawn) || bearer === key))) {
      const challenge = key ? 'Bearer' : `Bearer resource_metadata="${RESOURCE_METADATA}", scope="files"`
      return json({ error: 'unauthorized' }, 401, { 'www-authenticate': challenge })
    }
    const resultOf = (result: unknown) => json({ jsonrpc: '2.0', id: JSON.parse(body).id, result })
    if (tools && body.includes('"tools/list"')) return resultOf({ tools })
    if (answered && body.includes('"tools/call"')) return resultOf(answered)
    return handler.fetch(request)
  }

  async function respond(request: Request): Promise<Response> {
    const { origin, pathname } = new URL(request.url)
    requests.push(`${request.method} ${origin}${pathname}`)
    const usual = () => usualAnswer(request)
    return otherwise.get(pathname)?.(request, usual) ?? usual()
  }

  async function usualAnswer(request: Request): Promise<Response> {
    const { origin, pathname } = new URL(request.url)
    const body = request.method === 'GET' ? '' : await request.clone().text()
    const waiting = meanwhile.findIndex(({ asked }) => request.method === asked || body.includes(asked))
    if (waiting >= 0) await meanwhile.splice(waiting, 1)[0].then()
    if (down) throw new TypeError('fetch failed')
    if (origin === 'https://service.example') {
      if (pathname === '/mcp') return mcp(request)
      if (signIn && pathname.startsWith('/.well-known/oauth-protected-resource')) {
        return json({ resource: SERVICE_URL, authorization_servers: [LOGIN], scopes_supported: ['files'] })
      }
    }
    if (origin === LOGIN) {
      if (pathname === LOGIN_METADATA_PATH) {
        return json({
          issuer: LOGIN,
          authorization_endpoint: `${LOGIN}/authorize`,
          token_endpoint: `${LOGIN}/token`,
          revocation_endpoint: `${LOGIN}/revoke`,
          response_types_supported: ['code'],
          code_challenge_methods_supported: ['S256'],
          token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
          authorization_response_iss_parameter_supported: true,
          ...(registersApps ? { registration_endpoint: `${LOGIN}/register` } : {}),
          ...(readsClientDocuments ? { client_id_metadata_document_supported: true } : {}),
        })
      }
      if (pathname === '/register') return json({ ...((await request.json()) as object), client_id: `app-${randomUUID()}` }, 201)
      if (pathname === '/token') return token(request)
      if (pathname === '/revoke') {
        revoked.push(new URLSearchParams(await request.text()).get('token') ?? '')
        return new Response(null, { status: 200 })
      }
    }
    return new Response('not found', { status: 404 })
  }

  return {
    fetch: (url: string | URL, init?: RequestInit) => respond(new Request(url, init)),
    requests,
    calls,
    revoked,
    /** The person says yes in the browser: what the service sends back to the app. */
    approve(signInUrl: string): { state: string; code: string; iss: string } {
      const asked = new URL(signInUrl).searchParams
      const code = randomUUID()
      grants.set(code, {
        challenge: asked.get('code_challenge') ?? '',
        clientId: asked.get('client_id') ?? '',
        redirectUri: asked.get('redirect_uri') ?? '',
      })
      return { state: asked.get('state') ?? '', code, iss: LOGIN }
    },
    forgetAccess: () => access.clear(),
    forgetEverything: () => {
      access.clear()
      renewals.clear()
    },
    expireTokensAfter: (seconds: number) => {
      tokenLife = seconds
    },
    callDeleteReadOnly: (readOnly: boolean) => {
      labels.deleteReadOnly = readOnly
    },
    /** What happens while the service still works on the next request that carries these words. */
    during: (asked: string, then: () => Promise<unknown>) => {
      meanwhile.push({ asked, then })
    },
    answerFromNowOn: (path: string, answer: Answer) => {
      otherwise.set(path, answer)
    },
    describeSignInDifferently: (changed: Record<string, unknown>) => {
      otherwise.set(LOGIN_METADATA_PATH, async (_request, usual) => json({ ...(await (await usual()).json()), ...changed }))
    },
    withdrawAccess: () => {
      accessWithdrawn = true
    },
    breakDown: (isDown: boolean) => {
      down = isDown
    },
  }
}

export type OutsideService = ReturnType<typeof outsideService>
