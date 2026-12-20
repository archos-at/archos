import type { Session } from '../types'

export const hasResearchMark = (session: Session): boolean => Boolean(session.hasCompletedReport)
