export interface ServerSideListing {
  ids: string[]
  since: number
}

export const serverSideKey = (place: 'personal' | 'project', projectId?: string | null): string => `${place}:${projectId ?? ''}`

export const pageSideKey = (side: string | null): string =>
  side === null ? serverSideKey('personal') : serverSideKey('project', side)

export interface LinkAsk {
  at: number
  unanswered?: true
}

export type LinkedSession = 'listed' | 'gone' | 'asking'

export interface LinkedSessionFacts {
  serverSides: Record<string, ServerSideListing>
  linkAsks: Record<string, LinkAsk>
  serverConversationsLoaded: boolean
}

export function linkVerdict(listing: ServerSideListing | undefined, ask: LinkAsk | undefined, id: string): LinkedSession {
  if (listing?.ids.includes(id)) return 'listed'
  if (ask === undefined) return 'asking'
  return ask.unanswered === true || (listing !== undefined && listing.since >= ask.at) ? 'gone' : 'asking'
}

export function linkedSession(facts: LinkedSessionFacts, side: string | null | undefined, id: string): LinkedSession {
  if (side === undefined) return facts.serverConversationsLoaded ? 'gone' : 'asking'
  return linkVerdict(facts.serverSides[pageSideKey(side)], facts.linkAsks[id], id)
}
