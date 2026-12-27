import { revisionCompareCardSchema } from '@/shared/cards/generated'
import { KIND_TO_SIGNAL } from '@/lib/source-kinds'
import { documentDisplayName } from '../document-names'
import type { CitedDocument } from './model'

const planOf = (id: string, name: string | null | undefined): CitedDocument[] =>
  name ? [{ id, storedDocumentId: id, title: documentDisplayName(name), fileName: name, shelf: 'project', kind: 'project', tint: KIND_TO_SIGNAL.project, isNamedByCard: true, loci: [] }] : []

/** The two revisions each comparison of an answer was drawn from: what it says about them rests on these sheets. */
export function comparedDocuments(cards: readonly unknown[] | undefined): CitedDocument[] {
  const compared = (cards ?? []).flatMap((card) => {
    const { data } = revisionCompareCardSchema.safeParse(card)
    return data ? [...planOf(data.newer_id, data.newer_name), ...planOf(data.older_id, data.older_name)] : []
  })
  return [...new Map(compared.map((document) => [document.id, document])).values()]
}

/** What an answer cites, followed by the compared sheets it does not cite by number. */
export function withComparedDocuments(cited: CitedDocument[], cards: readonly unknown[] | undefined): CitedDocument[] {
  const known = new Set(cited.flatMap(({ id, storedDocumentId, fileName }) => [id, storedDocumentId, fileName]))
  const compared = comparedDocuments(cards).filter(({ id, fileName }) => !known.has(id) && !known.has(fileName))
  return compared.length > 0 ? [...cited, ...compared] : cited
}
