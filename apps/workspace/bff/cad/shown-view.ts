import type { CadShowCall, CadShowRequest } from './show-wire'

type AskedView = Pick<CadShowRequest, 'zoom' | 'window'>
type ShownView = Pick<CadShowCall, 'zoom' | 'window' | 'bringsIntoView'> & { windowNote?: string }

export const WINDOW_WITHOUT_ZOOM =
  '`window` only matters with `zoom: true`; no window was opened.'

export function shownView({ zoom, window }: AskedView, byPerson: boolean, shownBefore?: AskedView): ShownView {
  const bringsIntoView = byPerson || zoom === true
  const where = bringsIntoView ? (window ?? shownBefore?.window) : undefined
  const unused = !bringsIntoView && window !== undefined && window !== 'current'
  return { zoom: zoom ?? byPerson, bringsIntoView, ...(where ? { window: where } : {}), ...(unused ? { windowNote: WINDOW_WITHOUT_ZOOM } : {}) }
}
