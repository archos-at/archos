import type { DocumentAnnotationRow } from '@/lib/db/schema/document-annotations'

/** What a mark carried to another document keeps of itself: what it says, where it is anchored and who set it. */
export const keptByCarry = (source: DocumentAnnotationRow) => ({
  shape: source.shape,
  anchor: source.anchor,
  passageExact: source.passageExact,
  passagePrefix: source.passagePrefix,
  passageSuffix: source.passageSuffix,
  kind: source.kind,
  body: source.body,
  basis: source.basis,
  finding: source.finding,
  findingGroupId: source.findingGroupId,
  findingSubject: source.findingSubject,
  authorKind: source.authorKind,
  dueOn: source.dueOn,
  createdBy: source.createdBy,
  acceptedBy: source.acceptedBy,
  acceptedAt: source.acceptedAt,
  sourceAuthor: source.sourceAuthor,
  sourceDate: source.sourceDate,
  sourceWords: source.sourceWords,
})
