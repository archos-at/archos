export {
  CitationAccumulator,
  citationNumbers,
  citedLoci,
  documentClauses,
  documentPages,
  documentIdentity,
  identityMatches,
  isCited,
  locusNumbers,
  normalizeFileName,
  refHost,
  refNumber,
  refPage,
  oibDocumentKey,
  type CitationLocus,
  type CitationRef,
  type CitedDocument,
} from './model'

export { isHttpUrl } from './text'

export { parseKbLocator } from './locator'

export {
  CITATION_PARAM,
  citationShareUrl,
  encodeCitationLink,
  parseCitationLink,
  resolveCitationLink,
} from './deep-link'

export {
  CITATIONS_PAYLOAD_VERSION,
  decodeCitations,
  encodeCitations,
  type PersistedCitations,
  type StoredCitationSource,
} from './persistence'

export { buildCitationModel, citationSnippet, type CitationInputs } from './build'

export {
  citedFileName,
  openAtLocus,
  citedAndOpenedPage,
  resolveCitationTarget,
  type CitationTarget,
  type StoredDocumentRef,
} from './target'

export {
  answerDocuments,
  answerSourceAnchorPrefix,
  documentShelfLabel,
  documentCardLabel,
  documentTabLabel,
  referencesByNumber,
  proseLength,
  splitAnswerBody,
} from './views'
export { withComparedDocuments } from './compared-documents'
