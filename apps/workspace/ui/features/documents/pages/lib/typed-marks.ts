import { markInputRule, markPasteRule } from '@tiptap/core'
import { Bold } from '@tiptap/extension-bold'
import { Italic } from '@tiptap/extension-italic'
import { Strike } from '@tiptap/extension-strike'

/** A sign opens right before a word and closes right behind one, so `3 * 4 * 2,5` and `A_1` stay what they are. */
function sign(written: string): { typed: RegExp; pasted: RegExp } {
  const escaped = written.replaceAll('*', String.raw`\*`)
  const char = escaped.slice(0, escaped.length / written.length)
  const notInAWord = written.startsWith('_') ? String.raw`(?![\p{L}\p{N}])` : ''
  const source = String.raw`(?<=^|[\s\p{P}\p{S}])(?<!${char})${escaped}(?=[^\s${char}])((?:[^${char}]|(?<=\s)${char}+(?=\s))+)(?<=[^\s${char}])${escaped}(?!${char})${notInAWord}`
  // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- built only from the five signs below, and the spec holds it to a long line
  return { typed: new RegExp(`${source}$`, 'u'), pasted: new RegExp(source, 'gu') }
}

export const SIGNS = { '**': sign('**'), __: sign('__'), '*': sign('*'), _: sign('_'), '~~': sign('~~') }

type Sign = keyof typeof SIGNS

const writtenWith = (...signs: Sign[]) => ({
  addInputRules(this: { type: Parameters<typeof markInputRule>[0]['type'] }) {
    return signs.map((sign) => markInputRule({ find: SIGNS[sign].typed, type: this.type }))
  },
  addPasteRules(this: { type: Parameters<typeof markPasteRule>[0]['type'] }) {
    return signs.map((sign) => markPasteRule({ find: SIGNS[sign].pasted, type: this.type }))
  },
})

export const TYPED_MARKS = [Bold.extend(writtenWith('**', '__')), Italic.extend(writtenWith('*', '_')), Strike.extend(writtenWith('~~'))]
