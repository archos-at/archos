import type { CSSProperties } from 'react'
import { knownInk } from '@/lib/person-inks/known'
import { inkVariable, paperInkVariable, tintVariable } from '@/lib/person-inks/variables'
import { PERSON_INK_HUES } from '@/lib/person-inks/wire'

const TINT_STRENGTH = 16
const INK_STRENGTH = 55

export function avatarHue(personId: string): number | null {
  const ink = knownInk(personId)
  return ink === null ? null : PERSON_INK_HUES[ink]
}

export function avatarColorStyle(personId: string): CSSProperties {
  const tint = `var(${tintVariable(personId)}, var(--person-tint-none))`
  return {
    backgroundColor: `color-mix(in oklch, ${tint} ${TINT_STRENGTH}%, var(--card))`,
    color: `color-mix(in oklch, ${tint} ${INK_STRENGTH}%, var(--foreground))`,
  }
}

export function personInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const letters = parts
    .slice(0, 2)
    .map((part) => [...part][0]?.toLocaleUpperCase() ?? '')
    .join('')
  return letters || '?'
}

/** A person's ink on the app's planes: a ring, a chip, a name. */
export function identityInk(personId: string): string {
  return `var(${inkVariable(personId)}, var(--person-ink-none))`
}

/** A person's ink drawn on a document's page, which stays white in both themes: a pin, a cursor, a selection. */
export function paperInk(personId: string): string {
  return `var(${paperInkVariable(personId)}, var(--person-paper-ink-none))`
}
