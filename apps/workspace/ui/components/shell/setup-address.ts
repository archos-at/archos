import { SETUP_PARAM, SETUP_STEPS, type SetupStep } from '@/lib/project-intake/types'

export { SETUP_PARAM }
export const SETUP_RESUME = 'resume'
export const SETUP_DROP_PARAM = 'drop'

function isSetupStep(value: unknown): value is SetupStep {
  return typeof value === 'string' && (SETUP_STEPS as readonly string[]).includes(value)
}

export function setupHref(
  projectId: string,
  pathname: string | null,
  search: string | null,
  step: SetupStep | typeof SETUP_RESUME
): string {
  const base = `/app/projects/${encodeURIComponent(projectId)}`
  const here = pathname !== null && (pathname === base || pathname.startsWith(`${base}/`))
  const params = new URLSearchParams(here ? (search ?? '') : '')
  params.set(SETUP_PARAM, step)
  return `${here ? pathname : `${base}/chat`}?${params.toString()}`
}

export function withoutSetup(pathname: string, search: string | null): string {
  const params = new URLSearchParams(search ?? '')
  params.delete(SETUP_PARAM)
  params.delete(SETUP_DROP_PARAM)
  const query = params.toString()
  return query ? `${pathname}?${query}` : pathname
}

export function setupSheetTarget(projectId: string, step: unknown, dropKey: string | null): string {
  const params = new URLSearchParams({ [SETUP_PARAM]: isSetupStep(step) ? step : SETUP_RESUME })
  if (dropKey) params.set(SETUP_DROP_PARAM, dropKey)
  return `/app/projects/${encodeURIComponent(projectId)}/chat?${params.toString()}`
}
