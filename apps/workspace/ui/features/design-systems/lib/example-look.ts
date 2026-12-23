import type { ColorSlot, DesignJson } from '@/adapters/api/design-systems-client'
import standard from '@/shared/document-design/default/design.json'
import { accentGround } from '@/shared/document-design/compiler/accent-ground.mjs'
import { withChoice } from './design-language'
import { chooseTypeface } from './typeface-choice'

const ACCENT = '#1f6b52'

export const standardLook = (name: string): DesignJson => ({ ...(structuredClone(standard) as unknown as DesignJson), name })

/** One look an office could have, to stand beside the standard one before it has any. */
export function exampleLook(name: string): DesignJson {
  const plain = standardLook(name)
  chooseTypeface(plain, 'Source Serif 4', plain)
  const color = plain.color as Record<string, ColorSlot>
  color.accent.value = ACCENT
  color.accentSoft.value = accentGround({ paper: color.paper.value, text: color.text.value, accent: ACCENT })
  color.paper.value = '#fcfaf5'
  color.band.value = '#ebeee6'
  ;(plain.type.print as Record<string, { size: number }>).title.size = 32
  return ([['titles', 'strong'], ['accent', 'titles'], ['tables', 'head'], ['figures', 'plain']] as const).reduce(
    (design, [axis, option]) => withChoice(design, axis, option),
    plain
  )
}
