import { markInputRule, markPasteRule } from '@tiptap/core'
import { Bold } from '@tiptap/extension-bold'
import { Italic } from '@tiptap/extension-italic'
import { Strike } from '@tiptap/extension-strike'

type Sign = '*' | '_' | '**' | '__' | '~~'

const escaped = (text: string): string => text.replace(/[*]/g, '\\$&')

/** A sign opens right before a word and closes right behind one, so `3 * 4 * 2,5` and `A_1` stay what they are. */
function between(sign: Sign): string {
  const [one, whole] = [escaped(sign.charAt(0)), escaped(sign)]
  const alone = `(?<=\\s)${one}+(?=\\s)`
  const closed = sign.startsWith('_') ? '(?![\\p{L}\\p{N}])' : ''
  return `(?<=^|[\\s\\p{P}\\p{S}])(?<!${one})${whole}(?=[^\\s${one}])((?:[^${one}]|${alone})+)(?<=[^\\s${one}])${whole}(?!${one})${closed}`
}

const typed = (sign: Sign): RegExp => new RegExp(`${between(sign)}$`, 'u')
const pasted = (sign: Sign): RegExp => new RegExp(between(sign), 'gu')

const writtenWith = (...signs: Sign[]) => ({
  addInputRules(this: { type: Parameters<typeof markInputRule>[0]['type'] }) {
    return signs.map((sign) => markInputRule({ find: typed(sign), type: this.type }))
  },
  addPasteRules(this: { type: Parameters<typeof markPasteRule>[0]['type'] }) {
    return signs.map((sign) => markPasteRule({ find: pasted(sign), type: this.type }))
  },
})

export const TYPED_MARKS = [Bold.extend(writtenWith('**', '__')), Italic.extend(writtenWith('*', '_')), Strike.extend(writtenWith('~~'))]
