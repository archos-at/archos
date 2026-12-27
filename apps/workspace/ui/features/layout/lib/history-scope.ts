import { hasResearchMark } from './run-marks'
import type { Session } from '../types'

export type HistoryScope = 'all' | 'chats' | 'research' | 'agent'

export const isHistoryScope = (value: string): value is HistoryScope => value in SCOPE_LABEL_KEY

export const SCOPE_LABEL_KEY: Record<HistoryScope, string> = {
  all: 'sessionsPanel.filterAll',
  chats: 'sessionsPanel.filterChats',
  research: 'sessionsPanel.filterResearch',
  agent: 'sessionsPanel.startedByAgent',
}

const IN_SCOPE: Record<HistoryScope, (session: Session) => boolean> = {
  all: () => true,
  chats: (session) => !hasResearchMark(session) && !session.startedByAgent,
  research: hasResearchMark,
  agent: (session) => session.startedByAgent === true,
}

export const inHistoryScope = (session: Session, scope: HistoryScope): boolean => IN_SCOPE[scope](session)

export function historyScopes(sessions: readonly Session[]): { scope: HistoryScope; count: number | null }[] {
  const marked = (['research', 'agent'] as const)
    .map((scope) => ({ scope, count: sessions.filter(IN_SCOPE[scope]).length }))
    .filter(({ count }) => count > 0)
  return marked.length > 0 ? [{ scope: 'all', count: null }, { scope: 'chats', count: null }, ...marked] : []
}
