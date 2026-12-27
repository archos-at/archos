import { getBackendUrl } from '@/lib/backend-proxy'

export interface ProxyRequestContext {
  projectId?: string
  conversationId?: string
}

export function parseQueryContext(searchParams: URLSearchParams): ProxyRequestContext {
  return {
    projectId: searchParams.get('projectId') || undefined,
    conversationId: searchParams.get('conversationId') || undefined,
  }
}

export function buildProxyUrl(basePath: string, path: string[], searchParams?: URLSearchParams): string {
  const url = new URL(`${getBackendUrl()}${basePath}/${path.join('/')}`)
  searchParams?.forEach((value, key) => url.searchParams.set(key, value))
  return url.toString()
}
