export const FIRST_FINDINGS_ROWS = 3

export type StarterKind = 'decisions' | 'conditions' | 'requirements' | 'agreed' | 'shown' | 'summary'

export interface Starter {
  kind: StarterKind
  documentName: string
}

export interface FoundDocument {
  id: string
  name: string
  /** What the reading of the file says is in it; null until it has been read. */
  finding: string | null
  reading: boolean
}

export interface FirstFindings {
  projectId: string
  documents: FoundDocument[]
  starters: Starter[]
}
