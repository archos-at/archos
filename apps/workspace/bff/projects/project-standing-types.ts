export const NEW_DOCUMENTS_SHOWN = 5

export interface ProjectStanding {
  projectId: string
  /** What someone else added after the viewer last wrote in this project. */
  newDocuments: { total: number; newest: { id: string; name: string }[] }
  /** Open points assigned to the viewer. */
  openPoints: number
}
