import { projectIdFromPathname } from './org-sections'

type Place = { path: string; keep?: readonly string[] }

const PLACES: readonly Place[] = [
  { path: 'files/mail' },
  { path: 'files/bin' },
  { path: 'files/decisions' },
  { path: 'open-points' },
  { path: 'files' },
  { path: 'automation', keep: ['tab', 'view'] },
  { path: 'knowledge' },
  { path: 'settings/documents' },
  { path: 'settings/memory' },
  { path: 'settings/references' },
  { path: 'settings/skills' },
  { path: 'settings' },
]

export function switchProjectHref(pathname: string, search: string, toProjectId: string): string {
  const base = `/app/projects/${encodeURIComponent(toProjectId)}`
  const fromProjectId = projectIdFromPathname(pathname)
  if (!fromProjectId) return `${base}/chat`
  const rest = pathname.split(/[?#]/)[0]!.split('/').slice(4).filter(Boolean).join('/')
  const place = PLACES.find(({ path }) => rest === path || rest.startsWith(`${path}/`))
  if (!place) return `${base}/chat`
  const kept = new URLSearchParams()
  const params = new URLSearchParams(search)
  for (const key of place.keep ?? []) {
    const value = params.get(key)
    if (value) kept.set(key, value)
  }
  const query = kept.toString()
  return `${base}/${place.path}${query ? `?${query}` : ''}`
}
