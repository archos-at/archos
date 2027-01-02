'use client'

import { createContext, useContext, useEffect, useMemo, useRef, useState, type FC, type ReactNode, type RefObject } from 'react'

interface Stage {
  /** Where a session is drawn: over the chat it belongs to. */
  host: HTMLElement | null
  chat: RefObject<HTMLDivElement | null>
  /** The subagent whose session covers the chat, or null once the person is back. */
  setCovering: (runId: string | null) => void
}

const StageContext = createContext<Stage | null>(null)

export const useSubagentStage = (): Stage | null => useContext(StageContext)

/** The chat, and over it the session of the subagent a person went into. The chat stays as it was left, out of reach. */
export const SubagentStage: FC<{ children: ReactNode }> = ({ children }) => {
  const [host, setHost] = useState<HTMLElement | null>(null)
  const [covering, setCovering] = useState<string | null>(null)
  const chat = useRef<HTMLDivElement>(null)
  const stage = useMemo(() => ({ host, chat, setCovering }), [host])
  const left = useRef<string | null>(null)
  useEffect(() => {
    if (covering === null && left.current) {
      document.querySelector<HTMLElement>(`[data-subagent-row="${CSS.escape(left.current)}"]`)?.focus({ preventScroll: true })
    }
    left.current = covering
  }, [covering])
  return (
    <StageContext.Provider value={stage}>
      <div ref={chat} className="flex min-h-0 min-w-0 flex-1 flex-col" inert={covering !== null}>
        {children}
      </div>
      <div ref={setHost} className="contents" />
    </StageContext.Provider>
  )
}
