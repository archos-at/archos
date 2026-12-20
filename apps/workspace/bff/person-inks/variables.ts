import { PERSON_INK_HUES } from './wire'

const keyOf = (personId: string): string =>
  [...personId.trim()].map((char) => (/[A-Za-z0-9-]/.test(char) ? char : `_${char.codePointAt(0)?.toString(16)}_`)).join('')

export const inkVariable = (personId: string): string => `--ink-of-${keyOf(personId)}`
export const paperInkVariable = (personId: string): string => `--paper-ink-of-${keyOf(personId)}`
export const tintVariable = (personId: string): string => `--tint-of-${keyOf(personId)}`

export function personInkRule(inks: Iterable<readonly [string, number]>): string {
  const declarations = [...inks].filter(([, ink]) => Number.isInteger(ink) && ink >= 0 && ink < PERSON_INK_HUES.length).map(
    ([personId, ink]) =>
      `${inkVariable(personId)}:var(--person-ink-${ink});` +
      `${paperInkVariable(personId)}:var(--person-paper-ink-${ink});` +
      `${tintVariable(personId)}:var(--person-tint-${ink});`
  )
  return declarations.length === 0 ? '' : `:root{${declarations.join('')}}`
}
