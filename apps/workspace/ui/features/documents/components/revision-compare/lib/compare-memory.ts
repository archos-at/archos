import { COMPARE_MODES, type CompareMode } from '../types'

export const COMPARE_MODE_KEY = 'revisionCompare.mode'
export const COMPARE_CHANGES_KEY = 'revisionCompare.changes'

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // Storage unavailable: the choice holds while the comparison is open.
  }
}

/** The view this person last chose by hand, or null while they never chose one. */
export function readChosenMode(): CompareMode | null {
  const stored = read(COMPARE_MODE_KEY)
  return COMPARE_MODES.find((mode) => mode === stored) ?? null
}

export function rememberChosenMode(mode: CompareMode): void {
  write(COMPARE_MODE_KEY, mode)
}

export function readChangesFolded(): boolean {
  return read(COMPARE_CHANGES_KEY) === 'folded'
}

export function rememberChangesFolded(folded: boolean): void {
  write(COMPARE_CHANGES_KEY, folded ? 'folded' : 'open')
}
