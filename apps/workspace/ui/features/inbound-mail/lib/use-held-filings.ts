'use client'

import { afterUnheld, UNDO_MS } from '@/components/ui/undo-toast'
import { useCallback, useSyncExternalStore } from 'react'
import { toast, type ExternalToast } from 'sonner'
import type { InboundMailSummaryView, InboundMailView } from '@/lib/inbound-mail/inbound-mail-wire'
import type { NameStop } from './draft'
import { createListeners } from '@/shared/utils/listeners'

export interface HoldInput {
  ids: readonly string[]
  label: string
  undoLabel: string
  /** Sends the filing. Answers the mails as the server accepted them, or null when it refused. */
  run: (toastId: string | number, options: { keepalive: boolean }) => Promise<ReadonlyArray<Pick<InboundMailView, 'id' | 'updatedAt'>> | null>
  onUndo: () => void
  toastOptions?: ExternalToast
}

interface Hold extends HoldInput {
  toastId: string | number
  cancel: () => void
}

/** Held filings belong to the page, not to one mail's render: moving to the next mail remounts the workspace, and that must not send them. */
const holds = new Map<number, Hold>()
/** Each mail being filed: null until the server accepts the filing, then the mail's `updatedAt` from that answer. */
let filings: ReadonlyMap<string, string | null> = new Map()
let nameStops: ReadonlyMap<string, NameStop> = new Map()
let settled = 0
let lastKey = 0
const { subscribe, emit } = createListeners()

function setFilings(change: ReadonlyArray<readonly [string, string | null | undefined]>): void {
  const next = new Map(filings)
  for (const [id, since] of change) {
    if (since === undefined) next.delete(id)
    else next.set(id, since)
  }
  filings = next
  emit()
}

export function isBeingFiled(mail: Pick<InboundMailSummaryView, 'id' | 'updatedAt' | 'waitingParts'>, now: HeldFilings['filings']): boolean {
  const since = now.get(mail.id)
  if (since === undefined) return false
  return since === null || mail.waitingParts === 0 || mail.updatedAt < since
}

export function rememberNameStop(mailId: string, stop: NameStop): void {
  const before = nameStops.get(mailId)
  nameStops = new Map(nameStops).set(mailId, {
    decision: stop.decision,
    thread: stop.thread ?? before?.thread ?? null,
    attachments: new Map([...(before?.attachments ?? []), ...stop.attachments]),
  })
  emit()
}

export function noteLanded(): void {
  settled += 1
  emit()
}

function fire(key: number, keepalive: boolean): void {
  const entry = holds.get(key)
  if (!entry) return
  holds.delete(key)
  entry.cancel()
  toast.loading(entry.label, { ...entry.toastOptions, id: entry.toastId, action: undefined })
  void entry
    .run(entry.toastId, { keepalive })
    .catch(() => null)
    .then((accepted) => {
      if (accepted) nameStops = new Map([...nameStops].filter(([id]) => !entry.ids.includes(id)))
      setFilings(entry.ids.map((id) => [id, accepted?.find((mail) => mail.id === id)?.updatedAt]))
      noteLanded()
    })
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => [...holds.keys()].forEach((key) => fire(key, true)))
}

function hold(input: HoldInput, holdMs: number): void {
  const key = (lastKey += 1)
  const cancel = afterUnheld(() => fire(key, false), holdMs)
  const toastId = toast.loading(input.label, {
    ...input.toastOptions,
    action: {
      label: input.undoLabel,
      onClick: () => {
        if (!holds.delete(key)) return
        cancel()
        toast.dismiss(toastId)
        setFilings(input.ids.map((id) => [id, undefined]))
        input.onUndo()
      },
    },
  })
  holds.set(key, { ...input, toastId, cancel })
  setFilings(input.ids.map((id) => [id, null]))
}

export interface HeldFilings {
  filings: ReadonlyMap<string, string | null>
  nameStops: ReadonlyMap<string, NameStop>
  settled: number
  hold: (input: HoldInput) => void
}

export function useHeldFilings(holdMs = UNDO_MS): HeldFilings {
  const filingsNow = useSyncExternalStore(subscribe, () => filings, () => filings)
  const nameStopsNow = useSyncExternalStore(subscribe, () => nameStops, () => nameStops)
  const settledNow = useSyncExternalStore(subscribe, () => settled, () => settled)
  const holdIt = useCallback((input: HoldInput) => hold(input, holdMs), [holdMs])
  return { filings: filingsNow, nameStops: nameStopsNow, settled: settledNow, hold: holdIt }
}

export function resetHeldFilingsForTests(): void {
  for (const { cancel } of holds.values()) cancel()
  holds.clear()
  filings = new Map()
  nameStops = new Map()
  settled = 0
}
