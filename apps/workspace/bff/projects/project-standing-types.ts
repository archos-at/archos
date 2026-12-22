export const PROJECT_STANDING_ROWS = 3

export interface StandingDocument {
  id: string
  name: string
  createdAt: string
  /** Someone else added it after the viewer last wrote in this project. */
  isNew: boolean
}

export interface StandingPoint {
  id: string
  /** Null for a point handed over from a chat, which stands on no document. */
  document: { id: string; name: string } | null
  text: string
  dueOn: string | null
  overdue: boolean
  assignee: 'you' | { name: string } | null
}

export interface ProjectStanding {
  projectId: string
  documents: StandingDocument[]
  points: StandingPoint[]
}
