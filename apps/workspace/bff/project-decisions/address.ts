import { fileSlug } from '@/lib/text/latinize'
import type { ProjectDecisionRow } from '@/lib/db/schema/project-decisions'

const MOST_OF_THE_SENTENCE = 48

export function decisionPath({ folder, number, statement }: Pick<ProjectDecisionRow, 'folder' | 'number' | 'statement'>): string {
  const words = fileSlug(statement, { maxLength: MOST_OF_THE_SENTENCE, lowercase: true })
  return `/decisions/${folder === null ? '' : `${folder}/`}${number}${words && `-${words}`}.md`
}
