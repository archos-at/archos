import { useEffect, type RefObject } from 'react'
import { motionPanelEnter, motionPanelExit } from '@/components/motion'
import { usePresenceAnimation, type PresenceFrames } from '@/components/motion/presence-animation'

const read = (element: HTMLElement): Keyframe => {
  const { translate, opacity } = getComputedStyle(element)
  return { translate, opacity }
}

const SESSION: PresenceFrames = {
  read,
  open: () => ({ translate: '0 0', opacity: 1 }),
  closed: () => ({ translate: 'calc(100% + 1.5rem) 0', opacity: 1 }),
}

const CHAT: PresenceFrames = {
  read,
  open: () => ({ translate: '-25% 0', opacity: 0.4 }),
  closed: () => ({ translate: '0 0', opacity: 1 }),
}

/** A session comes in from the side its line points to, and the chat makes way; on leaving both go back the way they came. */
export function usePush(session: RefObject<HTMLElement | null>, chat: RefObject<HTMLElement | null>): void {
  usePresenceAnimation(session, SESSION, motionPanelEnter, motionPanelExit)
  usePresenceAnimation(chat, CHAT, motionPanelEnter, motionPanelExit)
  useEffect(() => {
    const covered = chat.current
    return () => covered?.getAnimations?.().forEach((animation) => animation.cancel())
  }, [chat])
}
