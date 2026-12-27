import { labelAnchor, MEASURE_PROVISIONAL_SIGN } from '@/components/ui/measure-mark-recipe'
import type { Translator } from '@/i18n'
import type { PageSize, SheetTape } from '../../../hooks/use-sheet-tape'
import type { ReviewDraft } from '../../../lib/review-types'
import { formatOnSheet, formatRounded } from '../../../lib/tape-format'

type Measured = Pick<SheetTape, 'reading' | 'phase' | 'onSheet' | 'provisional'>

/** The finished value on the tape: the engine's reading, or millimetres on an unscaled sheet; null until one is in. */
export function measuredValue(tape: Measured, t: Translator, locale: string): string | null {
  if (tape.reading) return formatRounded(tape.reading, locale)
  if (tape.phase !== 'measured' || !tape.onSheet || !tape.provisional) return null
  return t('review.measure.onSheet', { value: formatOnSheet(tape.provisional.value, tape.provisional.unit, locale) })
}

/** The annotation a finished measurement becomes: its value, marked ≈ when the reading is doubtful, pinned where its label sits. */
export function measuredNote(tape: Pick<SheetTape, 'page' | 'points' | 'closed' | 'doubtful'>, size: PageSize, value: string): ReviewDraft {
  const [x, y] = labelAnchor(
    tape.points.map(([px, py]) => [px * size.width, py * size.height] as const),
    tape.closed
  )
  const body = tape.doubtful ? `${MEASURE_PROVISIONAL_SIGN} ${value}` : value
  return { page: tape.page ?? 1, shape: 'point', x: x / size.width, y: y / size.height, w: null, h: null, body }
}
