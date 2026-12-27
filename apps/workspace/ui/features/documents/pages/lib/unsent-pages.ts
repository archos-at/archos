import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import { isSamePerson } from '@/shared/session/page-owner'
import { onSignOut } from '@/shared/session/sign-out'
import { signInWait, subscribeToSignInWait } from '@/shared/session/sign-in-wait'
import { whoIsSignedIn, type SignedInPerson } from '@/shared/session/who-is-signed-in'
import { openingChanged } from '../../lib/page-openings'
import { NameSaver } from './name-saver'
import { openPageRefreshed } from './open-pages'
import { outlivesTab, pageClient } from './page-client'
import { PageSaver, textAsLeft, type UnsentText } from './page-saver'
import { forgetAllUnsent, forgetKept, isOnlyInThisTab, unsentLeftBy, type KeptUnsent } from './unsent-store'

interface Sending {
  readonly documentId: string
  readonly saver: PageSaver | NameSaver
  readonly kept?: KeptUnsent
}

const sending = new Set<Sending>()
const textsLeft = new Map<string, PageSaver>()
const namesLeft = new Map<string, NameSaver>()
let isWatching = false

const wouldBeLost = ({ documentId, saver }: Sending): boolean => saver.isWaitingForConnection || (saver.unsent !== null && isOnlyInThisTab(documentId) && !outlivesTab(saver.unsent))

function watch(): void {
  if (isWatching) return
  isWatching = true
  const tryAgain = (): void => {
    if (signInWait() === 'none') for (const { saver } of sending) void saver.tryAgain()
  }
  const leave = (): void => {
    for (const { saver } of sending) {
      if (saver instanceof PageSaver) saver.keepNow()
      void saver.flush({ leaving: true })
    }
  }
  window.addEventListener('online', tryAgain)
  window.addEventListener('focus', tryAgain)
  subscribeToSignInWait(tryAgain)
  window.addEventListener('pagehide', leave)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') leave()
  })
  window.addEventListener('beforeunload', (event) => {
    if ([...sending].some(wouldBeLost)) event.preventDefault()
  })
  onSignOut(() => {
    leave()
    forgetAllUnsent()
  })
}

export function sendsFor(documentId: string, saver: PageSaver | NameSaver, kept?: KeptUnsent): void {
  watch()
  if (![...sending].some((entry) => entry.saver === saver)) sending.add({ documentId, saver, kept })
}

const leftFor = (documentId: string, saver: PageSaver | NameSaver): void => {
  if (saver instanceof PageSaver) textsLeft.set(documentId, saver)
  else namesLeft.set(documentId, saver)
}

const isLeft = (documentId: string, saver: PageSaver | NameSaver): boolean => textsLeft.get(documentId) === saver || namesLeft.get(documentId) === saver

export const unsentTextOf = (documentId: string): UnsentText | null => textsLeft.get(documentId)?.unsent ?? null
export const unsentNameOf = (documentId: string): string | null => namesLeft.get(documentId)?.unsent ?? null

function ended(documentId: string, saver: PageSaver | NameSaver): void {
  for (const entry of sending) if (entry.saver === saver) sending.delete(entry)
  if (textsLeft.get(documentId) === saver) textsLeft.delete(documentId)
  if (namesLeft.get(documentId) === saver) namesLeft.delete(documentId)
}

export function wasSent(documentId: string, saver: PageSaver | NameSaver): void {
  if (!isLeft(documentId, saver)) return
  ended(documentId, saver)
  openingChanged(documentId)
  notifyDocumentsChanged()
}

export async function leftSending(documentId: string, saver: PageSaver | NameSaver): Promise<void> {
  leftFor(documentId, saver)
  await (saver instanceof PageSaver ? saver.left() : saver.flush())
  if (saver.unsent === null) wasSent(documentId, saver)
}

export function takenOver(documentId: string, by: PageSaver | NameSaver): void {
  const left = by instanceof PageSaver ? textsLeft.get(documentId) : namesLeft.get(documentId)
  if (!left) return
  const kept = [...sending].find(({ saver }) => saver === left)?.kept
  if (left === by) return void (by instanceof PageSaver ? textsLeft : namesLeft).delete(documentId)
  left.handOver()
  ended(documentId, left)
  if (by instanceof PageSaver) by.keepNow()
  if (kept && !isOnlyInThisTab(documentId)) forgetKept(kept)
}

function sendKept(kept: KeptUnsent, owner: SignedInPerson): void {
  const { documentId, unsent } = kept
  const asOwner = async <T>(send: () => Promise<T>): Promise<T> => {
    if (!isSamePerson(await whoIsSignedIn(), owner)) throw new Error('Somebody else is signed in')
    return send()
  }
  const isSent = (): void => {
    forgetKept(kept)
    wasSent(documentId, saver)
    void openPageRefreshed(documentId).catch(() => undefined)
  }
  const saver =
    'text' in unsent
      ? new PageSaver(
          unsent.text.base,
          textAsLeft(unsent.text.markdown),
          {
            save: (markdown, ifMatch, options) => asOwner(() => pageClient.save(documentId, markdown, ifMatch, options)),
            load: () => pageClient.read(documentId),
            onState: (state) => void (state === 'saved' && isSent()),
          },
          unsent.text.sent
        )
      : new NameSaver('', {
          save: (name) => asOwner(() => pageClient.rename(documentId, name)),
          onNamed: () => undefined,
          onFailed: () => undefined,
          onState: (state) => void (state === 'saved' && isSent()),
        })
  sendsFor(documentId, saver, kept)
  leftFor(documentId, saver)
  if (saver instanceof NameSaver && 'name' in unsent) saver.type(unsent.name)
  void saver.flush()
}

export async function sendUnsentOf(owner: SignedInPerson): Promise<void> {
  for (const kept of await unsentLeftBy(owner)) sendKept(kept, owner)
}
