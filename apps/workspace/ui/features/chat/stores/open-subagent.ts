import { create } from 'zustand'

const KEPT_AS = 'open-subagent'

/** Which subagent's session the person is in. Kept for this tab, so a reload leads back into it. */
interface OpenSubagent {
  runId: string | null
  /** Entered by a press here, and not found open after a reload. */
  pressed: boolean
  enter: (runId: string) => void
  leave: () => void
}

const kept = (): string | null => {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage.getItem(KEPT_AS)
  } catch {
    return null
  }
}

const keep = (runId: string | null): void => {
  try {
    if (runId) window.sessionStorage.setItem(KEPT_AS, runId)
    else window.sessionStorage.removeItem(KEPT_AS)
  } catch {
    // Without storage a reload leads back to the chat.
  }
}

export const useOpenSubagent = create<OpenSubagent>((set) => ({
  runId: kept(),
  pressed: false,
  enter: (runId) => {
    keep(runId)
    set({ runId, pressed: true })
  },
  leave: () => {
    keep(null)
    set({ runId: null })
  },
}))
