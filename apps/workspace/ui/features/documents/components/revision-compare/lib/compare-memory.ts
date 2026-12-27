import { readStored, writeStored } from '../../../lib/stored-values'
import { COMPARE_MODES, type CompareMode } from '../types'

export const COMPARE_MODE_KEY = 'revisionCompare.mode'
export const COMPARE_CHANGES_KEY = 'revisionCompare.changes'

/** The view this person last chose by hand, or null while they never chose one. */
export function readChosenMode(): CompareMode | null {
  const stored = readStored(COMPARE_MODE_KEY)
  return COMPARE_MODES.find((mode) => mode === stored) ?? null
}

export function rememberChosenMode(mode: CompareMode): void {
  writeStored(COMPARE_MODE_KEY, mode)
}

export function readChangesFolded(): boolean {
  return readStored(COMPARE_CHANGES_KEY) === 'folded'
}

export function rememberChangesFolded(folded: boolean): void {
  writeStored(COMPARE_CHANGES_KEY, folded ? 'folded' : 'open')
}
