import type { Translator } from '@/i18n/translate'
import { contrast } from '@/shared/document-design/compiler/color.mjs'

type Rule = readonly [RegExp, (t: Translator, match: RegExpExecArray) => string]

const colourName = (t: Translator, slot: string): string => t(`colors.slots.${slot}`)

/** The compiler writes for the log in English; the person reads a dictionary sentence, the raw text behind „Details“. */
const RULES: readonly Rule[] = [
  [
    /^color\.\w+ #\w+ reaches [\d.]+:1 against (\w+) (#\w+); text needs/,
    (t, [, ground, shade]) => {
      const name = ground === 'paper' && shade.toLowerCase() === '#ffffff' ? 'white' : ground
      const wants = contrast('#000000', shade) >= contrast('#ffffff', shade) ? 'tooLight' : 'tooDark'
      return t(`refused.${wants}`, { ground: t(`refused.grounds.${name}`) })
    },
  ],
  [/ is not a six-digit hex colour$/, (t) => t('refused.hex')],
  [/\.usage is empty$/, (t) => t('refused.usage')],
  [
    /^\S+ (.+) is the face "(.*)", not "(.*)"$/,
    (t, [, path, found, wanted]) => t('refused.wrongFace', { path, found, wanted }),
  ],
  [
    /^\S+ (\S+) has the weight (\d+), not (\d+)$/,
    (t, [, path, found, wanted]) => t('refused.wrongWeight', { path, found, wanted }),
  ],
  [/^\S+ (\S+) is not in the design system$/, (t, [, path]) => t('refused.missingFile', { path })],
  [/^\S+ (.+) is not an SVG$/, (t, [, path]) => t('refused.notSvg', { path })],
  [/^\S+ (.+) is not an Office file$/, (t, [, path]) => t('refused.notOffice', { path })],
  [/^\S+ (.+) is not a TrueType or OpenType font$/, (t, [, path]) => t('refused.notFont', { path })],
  [/^(?:page|type\.(?:print|slide))\b.* is not a positive/, (t) => t('refused.number')],
  [/^(\S+) is a font no type slot names/, (t, [, path]) => t('refused.unnamedFont', { path })],
  [/\.licence\.embed is not true or false/, (t) => t('refused.embedUnset')],
  [/^README\.md is empty/, (t) => t('refused.rulesEmpty')],
  [/^name is empty$/, (t) => t('refused.nameEmpty')],
  [/holds more than \d+ bytes/, (t) => t('refused.tooLarge')],
  [/^color\.series holds/, (t) => t('refused.series')],
]

export function refusalSentence(t: Translator, problem: string): string {
  for (const [pattern, say] of RULES) {
    const match = pattern.exec(problem)
    if (match) return say(t, match)
  }
  return t('refused.other')
}

/** The sentence with the name of its colour, for a place away from the colour's own row. */
export function namedRefusal(t: Translator, problem: string): string {
  const slot = /^color\.([a-z]+)\b/i.exec(problem)?.[1]
  return slot ? `${colourName(t, slot)}: ${refusalSentence(t, problem)}` : refusalSentence(t, problem)
}
