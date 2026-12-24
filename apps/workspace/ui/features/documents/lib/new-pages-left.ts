import { create } from 'zustand'
import { realtimeLink } from '@/features/realtime/use-channel'
import { changeDocuments } from '@/lib/documents/document-changes'
import type { PageView } from '@/lib/pages/page-wire'
import { presenceEventSchema } from '@/lib/realtime/types'
import { documentRoomChannel } from '../hooks/use-document-room'
import { typedOn, typedTextSaved, type TypedPage } from '../pages/lib/open-pages'
import { pageClient } from '../pages/lib/page-client'
import { isUntitled } from '../pages/lib/page-place'
import { useFilePreviewStore } from '../stores/file-preview-store'

const STARTED_IN_THIS_TAB = 'files.pagesStarted'
const UNHEARD_FOR_MS = 10_000
const LAST_CHANGES_ARRIVE_MS = 500

type Leaving = 'looking' | 'binned'

/** Pages just left with nothing in them. A listing leaves them out until it is known whether they stay. */
export const useNewPagesLeft = create<{ leaving: ReadonlyMap<string, Leaving> }>(() => ({ leaving: new Map() }))

const mark = (documentId: string, state: Leaving): void =>
  useNewPagesLeft.setState(({ leaving }) => ({ leaving: new Map(leaving).set(documentId, state) }))

export const listedAgain = (documentIds: readonly string[]): void =>
  useNewPagesLeft.setState(({ leaving }) => ({ leaving: new Map([...leaving].filter(([id]) => !documentIds.includes(id))) }))

function startedHere(): string[] {
  try {
    const kept: unknown = JSON.parse(window.sessionStorage.getItem(STARTED_IN_THIS_TAB) ?? '[]')
    return Array.isArray(kept) ? kept.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

function keepStarted(ids: readonly string[]): void {
  try {
    window.sessionStorage.setItem(STARTED_IN_THIS_TAB, JSON.stringify(ids))
  } catch {
    return
  }
}

/** Without a line to the server for a while nobody can say who was there, so somebody may have been. */
function companyOn(documentId: string): { leave: () => void; maySomebodyHaveSeen: () => boolean } {
  const others = new Set<string>()
  let self: string | null = null
  let unheardSince: number | null = Date.now()
  let wasUnheard = false
  const unheardTooLong = (): boolean => unheardSince !== null && Date.now() - unheardSince > UNHEARD_FOR_MS
  const leave = realtimeLink(documentRoomChannel(documentId)).connect({
    onOpen: () => {
      wasUnheard ||= unheardTooLong()
      unheardSince = null
    },
    onDrop: () => void (unheardSince ??= Date.now()),
    onFrame: (frame) => {
      if (frame.kind === 'welcome') self = frame.self.userId
      if (frame.kind !== 'event') return
      const presence = presenceEventSchema.safeParse(frame.event)
      if (presence.success) others.add(presence.data.peer.kind === 'person' ? presence.data.peer.userId : presence.data.peer.peerId)
    },
  })
  return { leave, maySomebodyHaveSeen: () => wasUnheard || unheardTooLong() || [...others].some((other) => other !== self) }
}

const isEmptyPage = ({ title, icon, markdown, children, linkedFrom }: PageView): boolean =>
  isUntitled(title) && icon === null && markdown.trim() === '' && children.length === 0 && linkedFrom.length === 0

const holdsSomething = ({ title = '', text = '' }: TypedPage): boolean => (title !== '' && !isUntitled(title)) || text.trim() !== ''

async function binIfEmpty(documentId: string, saved: Promise<void>, maySomebodyHaveSeen: () => boolean): Promise<boolean> {
  try {
    await saved
    await new Promise((resolve) => setTimeout(resolve, LAST_CHANGES_ARRIVE_MS))
    const page = await pageClient.read(documentId)
    if (!isEmptyPage(page) || maySomebodyHaveSeen()) return false
    const asRead = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ifMatch: page.contentHash }) }
    return (await changeDocuments(`/api/documents/${encodeURIComponent(documentId)}/bin`, asRead)).ok
  } catch {
    return false
  }
}

const watched = new Set<string>()

function watch(documentId: string): (() => void) | undefined {
  if (watched.has(documentId)) return
  watched.add(documentId)
  const company = companyOn(documentId)
  let wasOpen = useFilePreviewStore.getState().file?.id === documentId
  const letGo = (): void => {
    unsubscribe()
    company.leave()
    watched.delete(documentId)
    keepStarted(startedHere().filter((id) => id !== documentId))
  }
  const left = async (): Promise<void> => {
    unsubscribe()
    if (holdsSomething(typedOn(documentId)) || company.maySomebodyHaveSeen()) return letGo()
    const saved = typedTextSaved(documentId)
    mark(documentId, 'looking')
    if (await binIfEmpty(documentId, saved, company.maySomebodyHaveSeen)) mark(documentId, 'binned')
    else listedAgain([documentId])
    letGo()
  }
  const unsubscribe = useFilePreviewStore.subscribe(({ file, mode, handoff }) => {
    if (file?.id !== documentId) return wasOpen ? void left() : undefined
    wasOpen = true
    if (mode !== 'modal' || handoff) letGo()
  })
  return () => void left()
}

export function newPageStarted(documentId: string): void {
  keepStarted([...startedHere(), documentId])
  watch(documentId)
}

export const newPageNeverOpened = (documentId: string): void => watch(documentId)?.()

/** A phone loads a tab again that lay in the background: a page started there and still open is watched on. */
export function startedPageWatchedOn(openId: string | null): void {
  const held = startedHere().filter((id) => id === openId || watched.has(id))
  keepStarted(held)
  held.forEach((id) => watch(id))
}
