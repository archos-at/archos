export const STARTER_COUNT = 3

export type StarterKind = 'decisions' | 'conditions' | 'requirements' | 'agreed' | 'shown' | 'summary'

export interface Starter {
  kind: StarterKind
  documentName: string
}

export interface ProjectStarters {
  starters: Starter[]
  /** A file of the project is still being read, so a question may follow. */
  reading: boolean
}
