import { fileSlug } from '@/lib/text/latinize'
import type { ProjectDecisionRow } from '@/lib/db/schema/project-decisions'

const MOST_OF_THE_SENTENCE = 48

/**
 * Where a decision reads and is found like a file. Its number is unique in the project and never changes, so an address
 * from before a folder was renamed or the wording corrected still leads to it.
 */
export function decisionPath({ folder, number, statement }: Pick<ProjectDecisionRow, 'folder' | 'number' | 'statement'>): string {
  const words = fileSlug(statement, { maxLength: MOST_OF_THE_SENTENCE, lowercase: true })
  return `/decisions/${folder === null ? '' : `${folder}/`}${number}${words && `-${words}`}.md`
}
