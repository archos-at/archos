import { toast } from 'sonner'
import { UNDO_MS, type UndoToast } from '@/components/ui/undo-toast'

interface Pending {
  offer: UndoAction
  until: number
}

let last: Pending | null = null

export interface UndoAction {
  label: string
  onClick: () => void
}

/** A button press closes its own message; the key has to close the one that still offers what it just did. */
function withdraw(offer: UndoAction): void {
  for (const shown of toast.getToasts()) if ('action' in shown && shown.action === offer) toast.dismiss(shown.id)
}

export function undoAction(label: string, run: () => unknown, now: () => number = Date.now): UndoAction {
  let done = false
  const offer: UndoAction = {
    label,
    onClick: () => {
      if (done) return
      done = true
      if (last?.offer === offer) last = null
      void run()
    },
  }
  last = { offer, until: now() + UNDO_MS }
  return offer
}

export function undoToast(label: string, run: () => unknown): UndoToast {
  return { duration: UNDO_MS, action: undoAction(label, run) }
}

export function takeLastUndo(now: () => number = Date.now): (() => void) | null {
  const pending = last
  last = null
  if (!pending || pending.until < now()) return null
  return () => {
    withdraw(pending.offer)
    pending.offer.onClick()
  }
}
