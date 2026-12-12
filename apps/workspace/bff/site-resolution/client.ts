import {
  projectSiteSetResponseSchema,
  siteResolutionSchema,
  siteSearchResponseSchema,
  type ProjectSiteSetBody,
  type ProjectSiteSetResponse,
  type SiteResolution,
  type SiteSearchResponse,
} from './wire'

export type SiteResolutionFetch = (path: string, init?: RequestInit) => Promise<Response>

const defaultFetch: SiteResolutionFetch = (path, init) => fetch(path, init)

export const SITE_RESOLVE_PATH = '/api/sites/resolve'
export const SITE_SEARCH_PATH = '/api/sites/search'

export const projectSitePath = (projectId: string): string => `/api/projects/${encodeURIComponent(projectId)}/site`

export class SiteResolutionRequestError extends Error {
  constructor(readonly status: number) {
    super(`Site resolution failed with ${status}`)
    this.name = 'SiteResolutionRequestError'
  }
}

export interface SiteResolutionClient {
  resolve(q: string, init?: Pick<RequestInit, 'signal'>): Promise<SiteResolution | 'off'>
  search(q: string, init?: Pick<RequestInit, 'signal'>): Promise<SiteSearchResponse | 'off'>
  setSite(projectId: string, body: ProjectSiteSetBody): Promise<ProjectSiteSetResponse | 'off'>
}

async function featureOff(response: Response): Promise<boolean> {
  if (response.status !== 403) return false
  const body = (await response.clone().json().catch(() => null)) as { code?: string } | null
  return body?.code === 'feature_disabled'
}

export function createSiteResolutionClient(fetchImpl: SiteResolutionFetch = defaultFetch): SiteResolutionClient {
  return {
    async resolve(q, init) {
      const response = await fetchImpl(`${SITE_RESOLVE_PATH}?${new URLSearchParams({ q })}`, { method: 'GET', signal: init?.signal })
      if (await featureOff(response)) return 'off'
      if (!response.ok) throw new SiteResolutionRequestError(response.status)
      return siteResolutionSchema.parse(await response.json())
    },
    async search(q, init) {
      const response = await fetchImpl(`${SITE_SEARCH_PATH}?${new URLSearchParams({ q })}`, { method: 'GET', signal: init?.signal })
      if (await featureOff(response)) return 'off'
      if (!response.ok) throw new SiteResolutionRequestError(response.status)
      return siteSearchResponseSchema.parse(await response.json())
    },
    async setSite(projectId, body) {
      const response = await fetchImpl(projectSitePath(projectId), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (await featureOff(response)) return 'off'
      if (!response.ok) throw new SiteResolutionRequestError(response.status)
      return projectSiteSetResponseSchema.parse(await response.json())
    },
  }
}
