const COLLECTIONS_STORAGE_KEY = 'documents_sessions_with_collections'

const MAX_TRACKED_SESSIONS = 200

const getTrackedSessions = (): string[] => {
  try {
    const data = localStorage.getItem(COLLECTIONS_STORAGE_KEY)
    if (!data) return []
    return JSON.parse(data) as string[]
  } catch {
    return []
  }
}

const saveTrackedSessions = (sessions: string[]): void => {
  try {
    if (sessions.length === 0) {
      localStorage.removeItem(COLLECTIONS_STORAGE_KEY)
    } else {
      localStorage.setItem(COLLECTIONS_STORAGE_KEY, JSON.stringify(sessions))
    }
  } catch {
    // Silently fail if localStorage is not available
  }
}

export const sessionHasKnownCollection = (sessionId: string): boolean => {
  return getTrackedSessions().includes(sessionId)
}

export const markSessionHasCollection = (sessionId: string): void => {
  const sessions = getTrackedSessions()

  if (sessions.includes(sessionId)) return

  sessions.push(sessionId)

  while (sessions.length > MAX_TRACKED_SESSIONS) {
    sessions.shift()
  }

  saveTrackedSessions(sessions)
}

export const unmarkSessionCollection = (sessionId: string): void => {
  const sessions = getTrackedSessions()
  const filtered = sessions.filter((id) => id !== sessionId)
  saveTrackedSessions(filtered)
}
