import { markInputRule, markPasteRule } from '@tiptap/core'
import { Bold } from '@tiptap/extension-bold'
import { Italic } from '@tiptap/extension-italic'
import { Strike } from '@tiptap/extension-strike'

/** A sign opens right before a word and closes right behind one, so `3 * 4 * 2,5` and `A_1` stay what they are. */
export const SIGNS = {
  '**': {
    typed: /(?<=^|[\s\p{P}\p{S}])(?<!\*)\*\*(?=[^\s*])((?:[^*]|(?<=\s)\*+(?=\s))+)(?<=[^\s*])\*\*(?!\*)$/u,
    pasted: /(?<=^|[\s\p{P}\p{S}])(?<!\*)\*\*(?=[^\s*])((?:[^*]|(?<=\s)\*+(?=\s))+)(?<=[^\s*])\*\*(?!\*)/gu,
  },
  __: {
    typed: /(?<=^|[\s\p{P}\p{S}])(?<!_)__(?=[^\s_])((?:[^_]|(?<=\s)_+(?=\s))+)(?<=[^\s_])__(?!_)(?![\p{L}\p{N}])$/u,
    pasted: /(?<=^|[\s\p{P}\p{S}])(?<!_)__(?=[^\s_])((?:[^_]|(?<=\s)_+(?=\s))+)(?<=[^\s_])__(?!_)(?![\p{L}\p{N}])/gu,
  },
  '*': {
    typed: /(?<=^|[\s\p{P}\p{S}])(?<!\*)\*(?=[^\s*])((?:[^*]|(?<=\s)\*+(?=\s))+)(?<=[^\s*])\*(?!\*)$/u,
    pasted: /(?<=^|[\s\p{P}\p{S}])(?<!\*)\*(?=[^\s*])((?:[^*]|(?<=\s)\*+(?=\s))+)(?<=[^\s*])\*(?!\*)/gu,
  },
  _: {
    typed: /(?<=^|[\s\p{P}\p{S}])(?<!_)_(?=[^\s_])((?:[^_]|(?<=\s)_+(?=\s))+)(?<=[^\s_])_(?!_)(?![\p{L}\p{N}])$/u,
    pasted: /(?<=^|[\s\p{P}\p{S}])(?<!_)_(?=[^\s_])((?:[^_]|(?<=\s)_+(?=\s))+)(?<=[^\s_])_(?!_)(?![\p{L}\p{N}])/gu,
  },
  '~~': {
    typed: /(?<=^|[\s\p{P}\p{S}])(?<!~)~~(?=[^\s~])((?:[^~]|(?<=\s)~+(?=\s))+)(?<=[^\s~])~~(?!~)$/u,
    pasted: /(?<=^|[\s\p{P}\p{S}])(?<!~)~~(?=[^\s~])((?:[^~]|(?<=\s)~+(?=\s))+)(?<=[^\s~])~~(?!~)/gu,
  },
}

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
