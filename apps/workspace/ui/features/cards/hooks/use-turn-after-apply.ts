'use client'

import { useEffect, useRef } from 'react'
import { useIsCurrentSessionBusy } from '@/features/chat'
import { useChatStore } from '@/features/chat/store'

/** The agent goes on once the change pressed here is in the model: what it did is known only then. */
export function useTurnAfterApply(changeId: string, { isPressed, isApplied, text }: { isPressed: boolean; isApplied: boolean; text: string }): void {
  const pressed = useRef(false)
  const send = useChatStore((state) => state.chatSendFn)
  const isBusy = useIsCurrentSessionBusy()
  useEffect(() => {
    if (isPressed) pressed.current = true
  }, [isPressed])
  useEffect(() => {
    if (!pressed.current || !isApplied || !send || isBusy) return
    pressed.current = false
    send(text, { appliedChange: changeId })
  }, [isApplied, isBusy, send, text, changeId])
}
