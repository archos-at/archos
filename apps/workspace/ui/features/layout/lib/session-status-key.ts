import type { Session } from '../types'

export const statusKeyFor = (session: Pick<Session, 'activity' | 'hasCompletedReport'>): string | null => {
  if (session.activity === 'waiting') return 'sessionsPanel.sessionWaiting'
  if (session.activity === 'working') return 'sessionsPanel.sessionActive'
  if (session.activity === 'answered') return 'sessionsPanel.answerReady'
  if (session.activity === 'failed') return 'sessionsPanel.answerFailed'
  if (session.hasCompletedReport) return 'sessionsPanel.reportCompleted'
  return null
}
