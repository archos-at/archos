import { InputRule, type AnyExtension } from '@tiptap/core'
import { isInTable } from '@tiptap/pm/tables'

const outsideCells = (rule: InputRule): InputRule => new InputRule({ find: rule.find, undoable: rule.undoable, handler: (typed) => (isInTable(typed.state) ? null : rule.handler(typed)) })

export const withWholeBlockRules = <Extended extends AnyExtension>(extension: Extended): Extended =>
  extension.extend({
    addInputRules(this: { parent?: () => InputRule[] }) {
      return (this.parent?.() ?? []).map(outsideCells)
    },
  }) as Extended
