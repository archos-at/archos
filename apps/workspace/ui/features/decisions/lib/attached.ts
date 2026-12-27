import { versionContentUrl } from '@/lib/documents/revision-timeline'
import { documentVersionFileUrl } from '@/lib/documents/urls'
import type { DecisionSourceView } from '@/lib/project-decisions/view'

/** A source without a state is words alone, such as "Telefonat". */
export const attachedTo = (sources: readonly DecisionSourceView[]): DecisionSourceView[] => sources.filter(({ state }) => state !== null)

/** What the decision rested on, once the document reads differently today. */
export const attachedVersionUrl = ({ documentId, versionId, kind }: DecisionSourceView): string | null => {
  if (documentId === null || versionId === null) return null
  return kind === 'page' ? versionContentUrl(documentId, versionId) : documentVersionFileUrl(documentId, versionId)
}
