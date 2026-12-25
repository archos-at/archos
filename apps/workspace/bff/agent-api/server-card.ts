import 'server-only'

import { createHash } from 'node:crypto'
import { PRODUCT_NAME } from '@/lib/brand'
import { serverIcons } from './icons'
import { authkitIssuer, mcpResourceUrl } from './mcp-config'

export const SERVER_CARD_TYPE = 'application/mcp-server-card+json'
export const AI_CATALOG_TYPE = 'application/ai-catalog+json'

const SERVER_CARD_SCHEMA = 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json'

type Env = Record<string, string | undefined>

const reverseDns = (hostname: string): string => hostname.split('.').reverse().join('.')

export const serverCardUrl = (resource: URL): string => `${resource.href.replace(/\/+$/, '')}/server-card`

function openResource(env: Env): URL | null {
  return authkitIssuer(env) ? mcpResourceUrl(env) : null
}

export function buildServerCard(env: Env = process.env) {
  const resource = openResource(env)
  if (!resource) return null
  return {
    $schema: SERVER_CARD_SCHEMA,
    name: `${reverseDns(resource.hostname)}/mcp`,
    title: PRODUCT_NAME,
    description: 'The workspace of a planning office: projects, documents, tasks and building law.',
    version: '1.0.0',
    websiteUrl: resource.origin,
    icons: serverIcons(resource.origin).filter((icon) => icon.mimeType === 'image/png'),
    remotes: [{ type: 'streamable-http', url: resource.href }],
  }
}

export function buildAiCatalog(env: Env = process.env) {
  const resource = openResource(env)
  if (!resource) return null
  return {
    specVersion: '0.9',
    entries: [
      { identifier: `urn:air:${resource.hostname}:workspace:mcp`, type: SERVER_CARD_TYPE, url: serverCardUrl(resource) },
      {
        identifier: `urn:air:${resource.hostname}:workspace:a2a`,
        type: 'application/a2a-agent-card+json',
        url: `${resource.origin}/.well-known/agent-card.json`,
      },
    ],
  }
}

function publicDocument(request: Request, document: unknown, contentType: string): Response {
  if (!document) {
    return Response.json({ error: 'The agent door is not configured on this deployment (WORKOS_AUTHKIT_DOMAIN)' }, { status: 503 })
  }
  const body = JSON.stringify(document)
  const etag = `"${createHash('sha256').update(body).digest('hex').slice(0, 32)}"`
  const headers = {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET',
    'access-control-allow-headers': 'Content-Type, If-None-Match',
    'access-control-expose-headers': 'ETag',
    'cache-control': 'public, max-age=3600',
    etag,
  }
  const known = request.headers.get('if-none-match')?.split(',').map((tag) => tag.trim().replace(/^W\//, ''))
  if (known?.includes(etag) || known?.includes('*')) return new Response(null, { status: 304, headers })
  return new Response(body, { headers: { ...headers, 'content-type': contentType } })
}

export const serverCardResponse = (request: Request): Response => publicDocument(request, buildServerCard(), SERVER_CARD_TYPE)

export const aiCatalogResponse = (request: Request): Response => publicDocument(request, buildAiCatalog(), AI_CATALOG_TYPE)
