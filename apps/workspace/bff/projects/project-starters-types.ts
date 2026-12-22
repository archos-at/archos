export const STARTER_COUNT = 3

/** A file that has not moved for this long is stuck, and nothing waits for it any more. */
export const READING_ENDS_WITHIN_MS = 5 * 60 * 1000

export type StarterKind = 'decisions' | 'conditions' | 'requirements' | 'agreed' | 'shown' | 'summary'

export interface Starter {
  kind: StarterKind
  documentName: string
}
