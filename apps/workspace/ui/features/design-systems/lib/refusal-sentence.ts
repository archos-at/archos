import type { Translator } from '@/i18n/translate'

type Rule = readonly [RegExp, (t: Translator, match: RegExpExecArray) => string]

const colourName = (t: Translator, slot: string): string => t(`colors.slots.${slot}`)

/** The compiler writes for the log in English; the person reads a dictionary sentence, the raw text behind „Details“. */
const RULES: readonly Rule[] = [
  [
    /^color\.(\w+) #\w+ reaches ([\d.]+):1 against (\w+) #\w+; text needs ([\d.]+):1/,
    (t, [, slot, ratio, ground, needed]) =>
      t('refused.contrast', {
        slot: colourName(t, slot),
        ratio,
        ground: colourName(t, ground),
        needed,
      }),
  ],
  [/ is not a six-digit hex colour$/, (t) => t('refused.hex')],
  [/\.usage is empty$/, (t) => t('refused.usage')],
  [
    /^\S+ (\S+) is the face "(.*)", not "(.*)"$/,
    (t, [, path, found, wanted]) => t('refused.wrongFace', { path, found, wanted }),
  ],
  [
    /^\S+ (\S+) has the weight (\d+), not (\d+)$/,
    (t, [, path, found, wanted]) => t('refused.wrongWeight', { path, found, wanted }),
  ],
  [/^\S+ (\S+) is not in the design system$/, (t, [, path]) => t('refused.missingFile', { path })],
  [/^\S+ (\S+) is not an SVG$/, (t, [, path]) => t('refused.notSvg', { path })],
  [/^\S+ (\S+) is not an Office file$/, (t, [, path]) => t('refused.notOffice', { path })],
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
