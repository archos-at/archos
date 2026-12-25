import { pageOwner } from '@/shared/session/page-owner'
import type { SignedInPerson } from '@/shared/session/who-is-signed-in'
import type { UnsentText } from './page-saver'

export type Unsent = { readonly text: UnsentText } | { readonly name: string }

export interface KeptUnsent {
  readonly key: string
  readonly documentId: string
  readonly unsent: Unsent
}

interface Entry {
  readonly owner: SignedInPerson
  readonly at: number
  readonly unsent: Unsent
}

const PREFIX = 'page-unsent:'
const KEPT_FOR_MS = 30 * 24 * 60 * 60 * 1_000
const LEFT_WITHOUT_LOCKS_MS = 60_000
const AT_MOST_CHARACTERS = 3_000_000

const tab = crypto.randomUUID()
const onlyInThisTab = new Set<string>()
let isClosed = false
let isMarkedOpen = false

const keyOf = (documentId: string, kind: 'text' | 'name'): string => `${PREFIX}${tab}:${kind}:${documentId}`
const partsOf = (key: string): { tab: string; documentId: string } | null => {
  const [from, , documentId] = key.startsWith(PREFIX) ? key.slice(PREFIX.length).split(':') : []
  return from && documentId ? { tab: from, documentId } : null
}
const isSame = (one: SignedInPerson, other: SignedInPerson): boolean => one.userId === other.userId && one.organizationId === other.organizationId

function keys(): string[] {
  try {
    return Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).filter((key): key is string => key !== null && key.startsWith(PREFIX))
  } catch {
    return []
  }
}

function entryAt(key: string): Entry | null {
  try {
    const entry = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Entry> | null
    return entry?.owner && entry.unsent && typeof entry.at === 'number' ? (entry as Entry) : null
  } catch {
    return null
  }
}

function forget(key: string): void {
  onlyInThisTab.delete(key)
  try {
    localStorage.removeItem(key)
  } catch {
    return
  }
}

const locks = (): LockManager | undefined => (typeof navigator === 'undefined' ? undefined : navigator.locks)

function markOpen(): void {
  if (isMarkedOpen) return
  isMarkedOpen = true
  void locks()?.request(PREFIX + tab, () => new Promise<never>(() => undefined))
}

export function keepUnsent(documentId: string, kind: 'text' | 'name', unsent: Unsent | null): void {
  const key = keyOf(documentId, kind)
  if (!unsent) return forget(key)
  const owner = pageOwner()
  onlyInThisTab.add(key)
  if (!owner || isClosed) return
  const written = JSON.stringify({ owner, at: Date.now(), unsent } satisfies Entry)
  if (written.length > AT_MOST_CHARACTERS) return
  try {
    localStorage.setItem(key, written)
    onlyInThisTab.delete(key)
    markOpen()
  } catch {
    return
  }
}

export const isOnlyInThisTab = (documentId: string): boolean => (['text', 'name'] as const).some((kind) => onlyInThisTab.has(keyOf(documentId, kind)))

export const forgetKept = ({ key }: KeptUnsent): void => forget(key)

export const holdsUnsent = (): boolean => keys().some((key) => partsOf(key)?.tab !== tab)

function isLeftBy(from: string, wroteAt: number): Promise<boolean> {
  const manager = locks()
  if (!manager) return Promise.resolve(Date.now() - wroteAt > LEFT_WITHOUT_LOCKS_MS)
  return new Promise((tell) => {
    void manager.request(PREFIX + from, { ifAvailable: true }, (lock) => {
      tell(lock !== null)
      return lock ? new Promise<never>(() => undefined) : undefined
    })
  })
}

export async function unsentLeftBy(owner: SignedInPerson): Promise<KeptUnsent[]> {
  isClosed = false
  const left = new Map<string, Promise<boolean>>()
  const found: KeptUnsent[] = []
  for (const key of keys()) {
    const [parts, entry] = [partsOf(key), entryAt(key)]
    if (!parts || !entry || Date.now() - entry.at > KEPT_FOR_MS) {
      forget(key)
      continue
    }
    if (parts.tab === tab || !isSame(entry.owner, owner)) continue
    const isLeft = left.get(parts.tab) ?? isLeftBy(parts.tab, entry.at)
    left.set(parts.tab, isLeft)
    if (await isLeft) found.push({ key, documentId: parts.documentId, unsent: entry.unsent })
  }
  return found
}

export function forgetAllUnsent(): void {
  isClosed = true
  for (const key of keys()) forget(key)
}
