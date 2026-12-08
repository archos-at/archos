import { isNewProjectDropKey } from '@/features/documents/lib/dropped-file-handover'
import { isSetupStepId, type SetupStepId } from '../components/steps/types'

export const SETUP_PARAM = 'setup'
export const SETUP_RESUME = 'resume'
export const SETUP_DROP_PARAM = 'drop'

export function setupHref(
  projectId: string,
  pathname: string | null,
  search: string | null,
  step: SetupStepId | typeof SETUP_RESUME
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

export function setupSheetTarget(projectId: string, step: unknown, drop: unknown): string {
  const params = new URLSearchParams({ [SETUP_PARAM]: isSetupStepId(step) ? step : SETUP_RESUME })
  if (isNewProjectDropKey(drop)) params.set(SETUP_DROP_PARAM, drop)
  return `/app/projects/${encodeURIComponent(projectId)}/chat?${params.toString()}`
}
