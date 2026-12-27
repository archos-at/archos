import { appReturnPath } from '@/lib/utils/same-origin-path'

export const MINUTES_PARAM = 'minutes'
export const MINUTES_VIEW_PARAM = 'view'
export const MINUTES_BACK_PARAM = 'back'

export interface MinutesPageTarget {
  minutesId?: string | null
  print?: boolean
  back?: string | null
}

export function minutesPageHref(documentId: string, { minutesId, print, back }: MinutesPageTarget = {}): string {
  const params = new URLSearchParams()
  if (minutesId) params.set(MINUTES_PARAM, minutesId)
  if (print) params.set(MINUTES_VIEW_PARAM, 'print')
  const path = appReturnPath(back)
  if (path) params.set(MINUTES_BACK_PARAM, path)
  const search = params.toString()
  return `/app/minutes/${encodeURIComponent(documentId)}${search ? `?${search}` : ''}`
}
