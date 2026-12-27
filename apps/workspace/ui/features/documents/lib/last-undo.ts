import { UNDO_MS, type UndoToast } from '@/components/ui/undo-toast'

interface Pending {
  run: () => void
  until: number
}

let last: Pending | null = null

export interface UndoAction {
  label: string
  onClick: () => void
}

export function undoAction(label: string, run: () => unknown, now: () => number = Date.now): UndoAction {
  let done = false
  const once = (): void => {
    if (done) return
    done = true
    if (last?.run === once) last = null
    void run()
  }
  last = { run: once, until: now() + UNDO_MS }
  return { label, onClick: once }
}

export function undoToast(label: string, run: () => unknown): UndoToast {
  return { duration: UNDO_MS, action: undoAction(label, run) }
}

export function takeLastUndo(now: () => number = Date.now): (() => void) | null {
  const pending = last
  last = null
  return pending && pending.until >= now() ? pending.run : null
}
