import type { StateCreator } from 'zustand'
import type { ListedConversation } from '@/adapters/api/conversations-client'
import type { ChatStore, Conversation } from '../types'
import type { SessionsSlice } from './sessions-store'
import { linkVerdict, serverSideKey, type LinkAsk } from './server-sides'
import {
  clearAwaitingServerMessages,
  isAwaitingServerMessages,
  markAwaitingServerMessages,
} from './chat-storage'
import { mapServerMessagesToChatMessages } from '../lib/server-message-mapper'
import { askedBeforeTurn, mergeRemoteMessages } from '../lib/remote-message-merge'
import { withConversation } from '../lib/conversation-records'
import { getConversationsClient, isRightsLost } from '../lib/conversations-client-access'
import { isConversationOnServer, markConversationOnServer, wasMintedHere, wasOnServerBefore } from '../conversation-on-server'
import { runningTurnIn } from '../lib/turn-selectors'
import { forgetUnsaved, isOnlyInThisBrowser } from '../lib/unsaved-chats'
import { isConversationErased } from '../lib/erased-conversations'
import { CONVERSATION_LIST_PAGE } from '../lib/conversation-list-page'
import { keepsProvisionalTitle, named } from '../lib/conversation-title'

const mapped = (row: ListedConversation, known: Conversation | undefined, currentUserId: string | null): Conversation => {
  const locked = row.contentLocked === true
  const withheldFrom = locked ? known?.withheldFrom : undefined
  const provisional = !locked && keepsProvisionalTitle(known, row.title)
  return {
    id: row.id,
    userId: currentUserId ?? row.createdBy ?? 'unknown',
    projectId: row.projectId ?? known?.projectId ?? null,
    title: locked ? '' : (row.title ?? known?.title ?? ''),
    ...(provisional && known ? { title: known.title, titleProvisional: true as const } : {}),
    messages: known && (!locked || withheldFrom) ? known.messages : [],
    ...(locked ? { contentLocked: true } : {}),
    ...(withheldFrom ? { withheldFrom } : {}),
    enabledDataSourceIds: known?.enabledDataSourceIds,
    createdAt: new Date(row.createdAt as unknown as string),
    updatedAt: new Date(row.updatedAt as unknown as string),
    jobId: row.jobId ?? null,
    temporary: row.temporary === true,
    startedByAgent: row.startedByAgent === true,
    shared: row.shared === true,
    attention: locked ? null : (row.attention ?? null),
    subjectResourceType: locked ? null : row.subjectResourceType === 'document' ? 'document' : (known?.subjectResourceType ?? null),
    subjectResourceId: locked ? null : (row.subjectResourceId ?? known?.subjectResourceId ?? null),
  }
}

const awaitsMessages = (known: Conversation | undefined, next: Conversation): boolean => {
  if (!known) return !next.contentLocked
  return (known.contentLocked === true && !next.contentLocked) || next.withheldFrom !== undefined
}

function withServerRow(
  conversations: Conversation[],
  row: ListedConversation,
  currentUserId: string | null
): Conversation[] {
  const known = conversations.find((c) => c.id === row.id)
  const next = mapped(row, known, currentUserId)
  if (awaitsMessages(known, next)) markAwaitingServerMessages(next.id)
  return known ? conversations.map((c) => (c === known ? next : c)) : [...conversations, next]
}

const listScopeMatcher = (
  projectId: string | undefined,
  place: 'personal' | 'project' | undefined
): ((c: Conversation) => boolean) | null => {
  if (place === 'personal') return (c) => !c.projectId
  if (place === 'project' && projectId) return (c) => c.projectId === projectId
  return null
}

export const hydratingConversationIds = new Set<string>()

const SIDE_FRESH_MS = 20_000
interface SideLoad { at: number; settled: boolean; pending: Promise<void> }
const sideLoads = new Map<string, SideLoad>()

let sideLoadsOwner: string | null = null

export function forgetSideLoads(): void {
  sideLoads.clear()
  sideLoadsOwner = null
}

export function sideLoadsChangeHands(userId: string | null): boolean {
  if (userId === null) return false
  const changed = sideLoadsOwner !== null && sideLoadsOwner !== userId
  if (changed) sideLoads.clear()
  sideLoadsOwner = userId
  return changed
}

export const createSessionServerSyncSlice: StateCreator<
  ChatStore,
  [['zustand/devtools', never]],
  [],
  Pick<
    SessionsSlice,
    | 'loadServerConversations'
    | 'expireServerSides'
    | 'hydrateConversationMessages'
    | '_lockConversation'
  >
> = (set, get) => {
  const loadSide = async (
    projectId?: string,
    place?: 'personal' | 'project',
    isLatest: () => boolean = () => true,
    anotherSideLoading: () => boolean = () => false
  ): Promise<boolean> => {
    const since = Date.now()
    try {
      const conversationsClient = await getConversationsClient()
      const requestedAt = since
      const listed = await conversationsClient.list(projectId, place)
      if (!isLatest()) return true
      if (!listed) return true
      const serverConvs = listed.filter((c) => !isConversationErased(c.id))
      if (place) {
        const key = serverSideKey(place, projectId)
        const listing = { ids: serverConvs.map((c) => c.id), since }
        set({ serverSides: { ...get().serverSides, [key]: listing } }, false, 'serverSides')
      }

      const { conversations, currentUserId, currentConversation: openBefore, linkAsks } = get()
      const listedIds = new Set(serverConvs.map((c) => c.id))
      const inScope = listScopeMatcher(projectId, place)
      const goneFromServer = (c: Conversation): boolean =>
        isConversationErased(c.id) ||
        (inScope !== null &&
          listed.length < CONVERSATION_LIST_PAGE &&
          inScope(c) &&
          !listedIds.has(c.id) &&
          !linkAsks[c.id]?.found &&
          openBefore?.id !== c.id &&
          !isOnlyInThisBrowser(c.id) &&
          wasOnServerBefore(c.id, requestedAt) &&
          new Date(c.createdAt).getTime() < requestedAt)
      for (const row of serverConvs) markConversationOnServer(row.id)
      const kept = conversations.filter((c) => !goneFromServer(c))
      for (const c of conversations) if (goneFromServer(c)) forgetUnsaved(c.id)

      const merged = serverConvs.reduce((all, row) => withServerRow(all, row, currentUserId), kept)

      const open = get().currentConversation
      const refreshedOpen = open ? merged.find((c) => c.id === open.id) : undefined
      const lockChanged = refreshedOpen !== undefined && (refreshedOpen.contentLocked === true) !== (open?.contentLocked === true)
      const retitled =
        open && refreshedOpen && refreshedOpen.title !== open.title
          ? { ...open, title: refreshedOpen.title, titleProvisional: refreshedOpen.titleProvisional }
          : undefined
      const nextOpen = lockChanged ? refreshedOpen : retitled
      set(
        {
          conversations: merged,
          ...(nextOpen ? { currentConversation: nextOpen } : {}),
        },
        false,
        'loadServerConversations'
      )

      const { currentConversation } = get()
      if (
        currentConversation &&
        (currentConversation.messages.length === 0 ||
          isAwaitingServerMessages(currentConversation.id))
      ) {
        void get().hydrateConversationMessages(currentConversation.id)
      }
      return true
    } catch (err) {
      console.warn('[loadServerConversations] Failed to load server conversations:', err)
      return false
    } finally {
      if (isLatest() && !anotherSideLoading()) set({ serverConversationsLoaded: true }, false, 'serverConversationsLoaded')
    }
  }

  const loadSideOnce = (projectId: string | undefined, place: 'personal' | 'project', wanted?: string): Promise<void> => {
    const key = serverSideKey(place, projectId)
    const known = sideLoads.get(key)
    if (known && !known.settled) return known.pending
    const hasWanted = !wanted || (get().serverSides[key]?.ids.includes(wanted) ?? false)
    if (known && hasWanted && Date.now() - known.at < SIDE_FRESH_MS) return known.pending
    const load: SideLoad = { at: Date.now(), settled: false, pending: Promise.resolve() }
    const isLatest = () => sideLoads.get(key) === load
    const anotherSideLoading = () => [...sideLoads.values()].some((other) => other !== load && !other.settled)
    load.pending = loadSide(projectId, place, isLatest, anotherSideLoading).then((ok) => {
      if (!isLatest()) return
      if (!ok) sideLoads.delete(key)
      else Object.assign(load, { at: Date.now(), settled: true })
      if (!anotherSideLoading()) set({ serverConversationsLoaded: true }, false, 'serverConversationsLoaded')
    })
    sideLoads.set(key, load)
    return load.pending
  }

  const verdictOn = (key: string, id: string) => linkVerdict(get().serverSides[key], get().linkAsks[id], id)

  const settleLink = (id: string, ask: LinkAsk): void =>
    set({ linkAsks: { ...get().linkAsks, [id]: ask } }, false, 'linkSettled')

  const lookUpLink = async (projectId: string | undefined, id: string, ask: LinkAsk): Promise<void> => {
    if (wasMintedHere(id) && !isConversationOnServer(id)) return settleLink(id, { at: ask.at, unanswered: true })
    const conversationsClient = await getConversationsClient()
    const row = await conversationsClient.get(id).catch(() => null)
    if (get().linkAsks[id] !== ask) return
    if (!row || isConversationErased(id) || (row.projectId ?? undefined) !== projectId) {
      return settleLink(id, { at: ask.at, unanswered: true })
    }
    const { conversations, currentUserId } = get()
    set({ conversations: withServerRow(conversations, row, currentUserId) }, false, 'linkedConversation')
    settleLink(id, { at: ask.at, found: true })
  }

  const askForLink = (projectId: string | undefined, place: 'personal' | 'project', id: string, retried = false): Promise<void> => {
    const key = serverSideKey(place, projectId)
    const earlier = get().linkAsks[id]
    const foundButNotHeld = earlier?.found === true && !get().conversations.some((c) => c.id === id)
    const ask = earlier === undefined || foundButNotHeld || verdictOn(key, id) === 'gone' ? { at: Date.now() } : earlier
    if (ask !== earlier) set({ linkAsks: { ...get().linkAsks, [id]: ask } }, false, 'linkAsked')
    const inFlight = sideLoads.get(key)
    const beganBeforeTheAsk = inFlight !== undefined && !inFlight.settled && inFlight.at < ask.at
    const answer = beganBeforeTheAsk ? inFlight.pending : loadSideOnce(projectId, place, id)
    return answer.then(() => {
      if (verdictOn(key, id) !== 'asking') return
      const listing = get().serverSides[key]
      if (listing && listing.since >= ask.at) return lookUpLink(projectId, id, ask)
      const newer = sideLoads.get(key)
      if (newer && !newer.settled) return newer.pending.then(() => askForLink(projectId, place, id, retried))
      if (beganBeforeTheAsk || !retried) return askForLink(projectId, place, id, !beganBeforeTheAsk)
      set({ linkAsks: { ...get().linkAsks, [id]: { at: ask.at, unanswered: true } } }, false, 'linkUnanswered')
    })
  }

  return {
  loadServerConversations: (projectId?: string, place?: 'personal' | 'project', wantConversationId?: string) => {
    if (!place) return loadSide(projectId, place).then(() => undefined)
    if (wantConversationId) return askForLink(projectId, place, wantConversationId)
    return loadSideOnce(projectId, place)
  },

  expireServerSides: () => {
    for (const load of sideLoads.values()) if (load.settled) load.at = 0
  },

  hydrateConversationMessages: async (conversationId: string) => {
    const conversation = get().conversations.find((c) => c.id === conversationId)
    if (!conversation) return
    const awaiting = isAwaitingServerMessages(conversationId)
    const catchingUp = conversation.messages.length > 0 && !awaiting
    if (catchingUp && (!isConversationOnServer(conversationId) || runningTurnIn(get().turns, conversationId))) return
    if (conversation.messages.length === 0 && wasMintedHere(conversationId) && !awaiting) return
    if (!catchingUp && get().currentConversation?.id === conversationId) get().setPendingMessagesFor(conversationId)
    if (hydratingConversationIds.has(conversationId)) return
    hydratingConversationIds.add(conversationId)
    const settledPending = (): Pick<SessionsSlice, 'pendingMessagesFor'> | Record<string, never> =>
      get().pendingMessagesFor === conversationId ? { pendingMessagesFor: null } : {}

    try {
      const conversationsClient = await getConversationsClient()
      const { messages: serverMessages, withheldFrom } = await conversationsClient.listReadableMessages(conversationId)
      markConversationOnServer(conversationId)
      const messages = mapServerMessagesToChatMessages(serverMessages)

      const { conversations, currentConversation, isStreaming, isLoading, turns } = get()
      const target = conversations.find((c) => c.id === conversationId)
      if (!target) return
      if (messages.length === 0) {
        if (target.messages.length === 0) clearAwaitingServerMessages(conversationId)
        return
      }

      const running = runningTurnIn(turns, conversationId)
      const arrived = running ? askedBeforeTurn(messages, target.messages, running) : messages
      const merged = target.contentLocked ? messages : mergeRemoteMessages(target.messages, arrived, false).messages
      clearAwaitingServerMessages(conversationId)
      if (merged === target.messages && withheldFrom === target.withheldFrom) return
      const hydrated: Conversation = { ...target, messages: merged, withheldFrom }
      const isCurrent = currentConversation?.id === conversationId

      set(
        {
          ...withConversation(get(), hydrated),
          ...settledPending(),
        },
        false,
        'hydrateConversationMessages'
      )

      if (isCurrent && !isStreaming && !isLoading) {
        get().restoreSessionState(hydrated)
      }
    } catch (err) {
      if (isRightsLost(err)) get()._lockConversation(conversationId)
      else console.warn('[hydrateConversationMessages] Failed to load messages from server:', err)
    } finally {
      hydratingConversationIds.delete(conversationId)
      const pending = settledPending()
      if ('pendingMessagesFor' in pending) set(pending, false, 'hydrateConversationMessages/settled')
    }
  },

  _lockConversation: (conversationId: string) => {
    const { conversations, currentConversation } = get()
    const lock = (conversation: Conversation): Conversation => ({
      ...named(conversation, ''),
      messages: [],
      subjectResourceType: null,
      subjectResourceId: null,
      contentLocked: true,
      withheldFrom: undefined,
    })
    clearAwaitingServerMessages(conversationId)
    set(
      {
        conversations: conversations.map((c) => (c.id === conversationId ? lock(c) : c)),
        ...(currentConversation?.id === conversationId ? { currentConversation: lock(currentConversation) } : {}),
      },
      false,
      'lockConversation'
    )
  },
}
}
