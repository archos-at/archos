import { useEffect, useId, useRef } from 'react'
import { usePathname } from 'next/navigation'
import { create } from 'zustand'
import { useIsMobile } from '@/hooks/use-is-mobile'
import { peekHasRoom } from '../lib/peek-room'
import { isFilePeekVisible, useFilePreviewStore } from './file-preview-store'

/** The place beside the chat, lent to a document that is no file of the workspace, such as a guideline of the base knowledge. */
interface SeatBesideChat {
  /** Whether a chat with a place beside it stands on this page. */
  isOffered: boolean
  heldBy: string | null
  fileName: string | null
  node: HTMLElement | null
}

export const useSeatBesideChat = create<SeatBesideChat>(() => ({ isOffered: false, heldBy: null, fileName: null, node: null }))

export const offerSeat = (): (() => void) => {
  useSeatBesideChat.setState({ isOffered: true })
  return () => useSeatBesideChat.setState({ isOffered: false })
}

export const holdSeatNode = (node: HTMLElement | null): void => useSeatBesideChat.setState({ node })

/** Takes the place while `wanted`, and calls `leave` when another document comes to stand there. */
export function useTakenSeat(wanted: boolean, fileName: string, leave: () => void): { isSeated: boolean; node: HTMLElement | null } {
  const id = useId()
  const pathname = usePathname()
  const isMobile = useIsMobile()
  const isOffered = useSeatBesideChat((state) => state.isOffered)
  const takes = wanted && isOffered && peekHasRoom(pathname, isMobile)
  const holds = useSeatBesideChat((state) => state.heldBy === id)
  const offered = useSeatBesideChat((state) => state.node)
  const latest = useRef(leave)
  useEffect(() => {
    latest.current = leave
  })
  useEffect(() => {
    if (!takes) return
    const preview = useFilePreviewStore.getState()
    if (isFilePeekVisible(preview)) preview.hide()
    useSeatBesideChat.setState({ heldBy: id, fileName })
    const stopWatchingSeat = useSeatBesideChat.subscribe((state) => {
      if (state.heldBy !== null && state.heldBy !== id) latest.current()
    })
    const stopWatchingFiles = useFilePreviewStore.subscribe((state) => {
      if (isFilePeekVisible(state)) latest.current()
    })
    return () => {
      stopWatchingSeat()
      stopWatchingFiles()
      useSeatBesideChat.setState((state) => (state.heldBy === id ? { heldBy: null, fileName: null } : state))
    }
  }, [takes, id, fileName])
  const seat = useRef<HTMLElement | null>(null)
  if (holds && offered) seat.current = offered
  return { isSeated: takes || (!wanted && seat.current !== null), node: holds || !wanted ? seat.current : null }
}
