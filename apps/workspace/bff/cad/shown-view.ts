import { UnprocessableError } from '@/lib/api/errors'
import type { CadShowCall, CadShowRequest } from './show-wire'

type AskedView = Pick<CadShowRequest, 'zoom' | 'window'>
type ShownView = Pick<CadShowCall, 'zoom' | 'window' | 'bringsIntoView'>

export const WINDOW_WITHOUT_ZOOM =
  '`window` is where `zoom: true` takes the person. Without it Archicad moves nothing and paints in the window they have open.'

export function shownView({ zoom, window }: AskedView, byPerson: boolean, shownBefore?: AskedView): ShownView {
  const bringsIntoView = byPerson || zoom === true
  if (!bringsIntoView && window !== undefined && window !== 'current') throw new UnprocessableError(WINDOW_WITHOUT_ZOOM)
  const where = bringsIntoView ? (window ?? shownBefore?.window) : undefined
  return { zoom: zoom ?? byPerson, bringsIntoView, ...(where ? { window: where } : {}) }
}
