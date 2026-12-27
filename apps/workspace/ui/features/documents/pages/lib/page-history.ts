import { Extension, type Editor } from '@tiptap/core'
import { redoNoScroll, undoNoScroll } from '@tiptap/pm/history'
import { Plugin, type Transaction } from '@tiptap/pm/state'
import { AddMarkStep, AttrStep, RemoveMarkStep, type Step } from '@tiptap/pm/transform'
import type { BlockRun } from './block-selection'
import { unfoldAround } from './open-toggles'
import { showPlaces } from './page-view'

export type HistoryStep = 'undo' | 'redo'

const STEP_OF: Readonly<Record<string, HistoryStep>> = { historyUndo: 'undo', historyRedo: 'redo' }

const markedBy = (step: Step): BlockRun[] => {
  if (step instanceof AddMarkStep || step instanceof RemoveMarkStep) return [{ from: step.from, to: step.to }]
  return step instanceof AttrStep ? [{ from: step.pos, to: step.pos + 1 }] : []
}

export function placesChanged({ steps, mapping }: Transaction): BlockRun[] {
  return steps.flatMap((step, order) => {
    const later = mapping.slice(order + 1)
    const places = markedBy(step)
    step.getMap().forEach((_oldFrom, _oldTo, from, to) => places.push({ from, to }))
    return places.map(({ from, to }) => ({ from: later.map(from, -1), to: later.map(to, 1) }))
  })
}

/** Takes the last change back or makes it again, and shows the place it changed rather than the caret. */
export function stepHistory(editor: Editor, by: HistoryStep): boolean {
  const step = by === 'undo' ? undoNoScroll : redoNoScroll
  return step(editor.state, (tr) => {
    const places = placesChanged(tr)
    editor.view.dispatch(tr)
    if (places[0]) unfoldAround(editor, places[0].from)
    showPlaces(editor.view, places)
  })
}

export function historyStepOf({ key, metaKey, ctrlKey, altKey, shiftKey }: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>): HistoryStep | null {
  if (!(metaKey || ctrlKey) || altKey) return null
  if (key.toLowerCase() === 'y') return 'redo'
  if (!['z', 'я'].includes(key.toLowerCase())) return null
  return shiftKey ? 'redo' : 'undo'
}

export const PageHistory = Extension.create({
  name: 'pageHistory',
  priority: 1200,
  addProseMirrorPlugins() {
    const { editor } = this
    return [
      new Plugin({
        props: {
          handleKeyDown: (_view, event) => {
            const by = historyStepOf(event)
            if (by) stepHistory(editor, by)
            return by !== null
          },
          handleDOMEvents: {
            beforeinput: (_view, event) => {
              const by = STEP_OF[event.inputType]
              if (!by) return false
              event.preventDefault()
              stepHistory(editor, by)
              return true
            },
          },
        },
      }),
    ]
  },
})
