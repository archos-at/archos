import { NextResponse } from 'next/server'
import { tenantSlotRoute } from '@/lib/db/tenant-context'
import { resolveConversationScope } from '@/lib/conversation-context'
import { isAuthzRefusal } from '@/lib/api/errors'
import {
  jobScopeOf,
  signJobRequestContext,
  type AuthorizedJobScope,
} from '@/lib/jobs/request-envelope'
import {
  buildAuthHeaders,
  backendErrorEnvelope,
  errorEnvelope,
  noResponseBodyEnvelope,
  handleAuthzError,
  proxyErrorEnvelope,
  sseStreamResponse,
} from '@/lib/backend-proxy'
import { parseQueryContext, resolveRequestContext, type ProxyRequestContext } from '@/lib/proxy/collection-authz'
import { buildProxyUrl, resolveSessionAndBearer } from '@/lib/proxy/proxy-request'
import type { UserSession } from '@/lib/auth/types'

async function jobScope(session: UserSession | null, { projectId, conversationId }: ProxyRequestContext) {
  return jobScopeOf(await resolveConversationScope(session, { projectId, conversationId, kind: 'run' }))
}

async function resolveRequestContextHeaders(
  session: UserSession | null,
  scope: AuthorizedJobScope
): Promise<Record<string, string>> {
  return signJobRequestContext(session, scope, {})
}

const LOG_LABEL = 'Deep Research API'

const traceRequest = (...args: unknown[]): void => {
  if (process.env.NODE_ENV !== 'development') return
  console.debug(`[${LOG_LABEL}]`, ...args)
}
const JOBS_BASE_PATH = '/v1/jobs/async'

function logBackendError(method: 'GET' | 'POST' | 'DELETE', status: number, errorText: string): void {
  if (status === 400 && errorText.includes('Job not cancellable')) {
    console.warn(`[Deep Research API] ${method} cancel race: job already terminal:`, errorText.slice(0, 200))
    return
  }
  console.error(`[Deep Research API] ${method} backend error:`, status, errorText)
}

export const GET = tenantSlotRoute(async function GET(
  req: Request,
  { params }: { params: Promise<{ path: string[] }> }
): Promise<Response> {
  try {
    const { path } = await params
    if (path.length === 1 && path[0] === 'jobs') {
      return errorEnvelope(404, 'NOT_FOUND', 'Runs are listed through GET /api/projects/{projectId}/runs')
    }
    const isStreamRequest = path.includes('stream')
    const { searchParams } = new URL(req.url)

    const lastEventId = req.headers.get('Last-Event-ID')?.trim()
    const upstreamPath =
      isStreamRequest &&
      path[path.length - 1] === 'stream' &&
      lastEventId &&
      /^\d+$/.test(lastEventId)
        ? [...path, lastEventId]
        : path
    const backendUrl = buildProxyUrl(JOBS_BASE_PATH, upstreamPath)

    traceRequest('GET:', backendUrl, isStreamRequest ? '(SSE)' : '')

    const { session, authHeader } = await resolveSessionAndBearer(req, path, LOG_LABEL)
    const authHeaders = buildAuthHeaders(authHeader)
    traceRequest('WorkOS access token present:', !!authHeaders.Authorization)

    const scope = await jobScope(session, parseQueryContext(searchParams))
    const requestContextHeaders = await resolveRequestContextHeaders(session, scope)

    const upstreamUrl = buildProxyUrl(JOBS_BASE_PATH, upstreamPath, searchParams, ['token'])

    const response = await fetch(upstreamUrl, {
      method: 'GET',
      headers: {
        ...authHeaders,
        ...requestContextHeaders,
        Accept: isStreamRequest ? 'text/event-stream' : 'application/json',
      },
      ...(isStreamRequest ? { signal: req.signal } : {}),
    })

    if (!response.ok) {
      const errorText = await response.text()
      logBackendError('GET', response.status, errorText)

      return backendErrorEnvelope(response.status, errorText)
    }

    if (isStreamRequest) {
      if (!response.body) {
        return noResponseBodyEnvelope('Backend returned no SSE stream body')
      }

      return sseStreamResponse(response.body, {
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no', // Disable nginx buffering
      })
    }

    const data = await response.json()

    return NextResponse.json(data)
  } catch (error) {
    if (isAuthzRefusal(error)) {
      return handleAuthzError(error)
    }

    const message = error instanceof Error ? error.message : String(error)
    if (message.includes('fetch failed') || message.includes('EHOSTUNREACH') || message.includes('ECONNREFUSED')) {
      console.warn('[Deep Research API] GET transport miss:', message.slice(0, 300))
    } else {
      console.error('[Deep Research API] GET error:', error)
    }

    return proxyErrorEnvelope(error)
  }
})

const RUN_DOCUMENTS_CONTROL = /\/job\/[^/]+\/documents\/?$/

function isRunDocumentsControl(backendUrl: string): boolean {
  return RUN_DOCUMENTS_CONTROL.test(new URL(backendUrl).pathname)
}

export const POST = tenantSlotRoute(async function POST(
  req: Request,
  { params }: { params: Promise<{ path: string[] }> }
): Promise<Response> {
  try {
    const { path } = await params
    const backendUrl = buildProxyUrl(JOBS_BASE_PATH, path)

    traceRequest('POST:', backendUrl)

    if (path[0] === 'submit') {
      return errorEnvelope(404, 'NOT_FOUND', 'Deep research runs can no longer be started')
    }

    if (isRunDocumentsControl(backendUrl)) {
      return errorEnvelope(
        404,
        'NOT_FOUND',
        'Documents are handed to a run through POST /api/projects/{projectId}/runs/{runId}/documents'
      )
    }

    let parsedBody: Record<string, unknown> | undefined
    let body: string | undefined
    try {
      parsedBody = await req.json()
      body = JSON.stringify(parsedBody)
    } catch {
      parsedBody = undefined
      body = undefined
    }

    const { session, authHeader } = await resolveSessionAndBearer(req, path, LOG_LABEL)
    const authHeaders = buildAuthHeaders(authHeader)
    traceRequest('POST WorkOS access token present:', !!authHeaders.Authorization)

    const scope = await jobScope(session, resolveRequestContext(new URL(req.url).searchParams, parsedBody))
    const requestContextHeaders = await resolveRequestContextHeaders(session, scope)

    const response = await fetch(backendUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
        ...requestContextHeaders,
      },
      ...(body ? { body } : {}),
    })

    if (!response.ok) {
      const errorText = await response.text()
      logBackendError('POST', response.status, errorText)

      return backendErrorEnvelope(response.status, errorText)
    }

    const data = await response.json()
    return NextResponse.json(data, { status: response.status })
  } catch (error) {
    if (isAuthzRefusal(error)) {
      return handleAuthzError(error)
    }

    console.error('[Deep Research API] POST error:', error)

    return proxyErrorEnvelope(error)
  }
})

export const DELETE = tenantSlotRoute(async function DELETE(
  req: Request,
  { params }: { params: Promise<{ path: string[] }> }
): Promise<Response> {
  try {
    const { path } = await params
    const backendUrl = buildProxyUrl(JOBS_BASE_PATH, path)
    const { searchParams } = new URL(req.url)

    traceRequest('DELETE:', backendUrl)

    const { session, authHeader } = await resolveSessionAndBearer(req, path, LOG_LABEL)
    const authHeaders = buildAuthHeaders(authHeader)
    traceRequest('DELETE WorkOS access token present:', !!authHeaders.Authorization)

    const scope = await jobScope(session, parseQueryContext(searchParams))
    const requestContextHeaders = await resolveRequestContextHeaders(session, scope)

    const upstreamUrl = buildProxyUrl(JOBS_BASE_PATH, path, searchParams, ['token'])

    const response = await fetch(upstreamUrl, {
      method: 'DELETE',
      headers: {
        ...authHeaders,
        ...requestContextHeaders,
        Accept: 'application/json',
      },
    })

    if (!response.ok) {
      const errorText = await response.text()
      logBackendError('DELETE', response.status, errorText)

      return backendErrorEnvelope(response.status, errorText)
    }

    const data = await response.json().catch(() => ({}))
    return NextResponse.json(data, { status: response.status })
  } catch (error) {
    if (isAuthzRefusal(error)) {
      return handleAuthzError(error)
    }

    console.error('[Deep Research API] DELETE error:', error)

    return proxyErrorEnvelope(error)
  }
})
