export interface NewDocument {
  id: string
  name: string
}

export interface ProjectStanding {
  projectId: string
  /** What others added since the viewer last wrote in this project, newest first. */
  newDocuments: NewDocument[]
  /** There are more new documents than `newDocuments` holds. */
  moreNew: boolean
  /** Open points this person is responsible for. */
  yourPoints: number
  yourOverduePoints: number
}
