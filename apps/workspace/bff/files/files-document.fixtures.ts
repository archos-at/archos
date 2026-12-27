import type {
  FilesDocument,
  FilesDocumentFacts,
  FilesLearned,
  FilesState,
  FilesTypeTag,
  FilesVerdict,
} from '../files-contract/types.generated'

export const FILE_ID = '00000000-0000-4000-8000-000000000065'
export const SHA = 'ab'.repeat(32)

type Declared = Omit<FilesDocument, keyof FilesState | 'state'>

export function filesDocument(id: string, state: FilesState, declared: Partial<Declared> = {}): FilesDocument {
  return {
    id,
    revision: 1,
    file: FILE_ID,
    scope: 'proj_one',
    name: `${id}.pdf`,
    folder: '',
    wanted: 'searchable',
    round: 0,
    reading: { priority: 'normal', facts: { filed_mail: false }, screening: { check: 'off' } },
    searchable_passages: 0,
    changed: '2026-12-01T00:00:00Z',
    ...declared,
    ...state,
  } as FilesDocument
}

export function documentFacts(summary: string, tag: FilesTypeTag, topics: string[] = []): FilesDocumentFacts {
  return {
    dates: [],
    disciplines: [],
    document_type: 'other',
    facts: [],
    parties: [],
    place: {},
    summary,
    tag,
    topics,
  }
}

export function learned(facts: FilesDocumentFacts | null = null): FilesLearned {
  return {
    coverage: {
      pages: 2,
      text: 2,
      transcribed: 0,
      drawings: 0,
      drawings_read: 0,
      not_read: 0,
      render_cap: 0,
      vision_failed: 0,
      transcription_failed: 0,
      transcription_cap: 0,
      unreadable: 0,
    },
    document: facts
      ? {
          answered: { dates: 0, facts: 0, parties: 0 },
          dropped: { dates: 0, facts: 0, facts_found_on_another_page: 0, parties: 0, place_fields: 0 },
          facts,
        }
      : null,
  }
}

export function searchable(extra: Partial<Extract<FilesState, { state: 'searchable' }>> = {}): FilesState {
  return { state: 'searchable', pages: 2, passages: 5, screened: 'clean', learned: null, ...extra }
}

export function held(sha256 = SHA): FilesState {
  const verdict: FilesVerdict = {
    sha256,
    reasons: [{ kind: 'term', term: 'Lohnzettel', count: 1, pages: [1], pages_truncated: false, sample: null }],
    checked: 'full',
    omitted: 0,
    after_transcription: false,
  }
  return { state: 'held', verdict }
}
