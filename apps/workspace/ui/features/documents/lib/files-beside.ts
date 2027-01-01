import type { ReactNode } from 'react'

/** Another place where files of the same work lie. It is searched along with the shelf, and never mixed into it. */
export interface FilesBeside {
  heading: string
  /** What the other place has for these words, below the shelf's own hits. */
  search: (words: string) => ReactNode
  /** The one line under it while the shelf itself has no file. */
  whileEmpty: string
}
