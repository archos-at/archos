import { BACKEND_OPERATIONS } from './backend-operations'
import { AGENT_OPERATIONS } from './catalog'
import { annotationsOf } from './operation'

/**
 * Reads asked with a body that do nothing but answer. `readOnlyHint` alone says only that no office data changes without
 * the person: a preview files a card for them, and highlighting changes what they see. Any other POST stays out until named here.
 */
const ANSWERS_TO_A_BODY: ReadonlySet<string> = new Set([
  'bim-model-query',
  'cad-check',
  'cad-read',
  'classification-evaluate',
  'cross-project-brief',
  'cross-project-projects',
  'cross-project-search',
  'document-by-name-resolve',
  'document-measure',
  'document-revision-candidates',
  'document-revision-compare',
  'passage-similar-search',
  'server-files-search',
  'workspace-search',
  'workspace-search-suggest',
])

/** What an agent may run that nobody sees at work: it answers, and neither changes, shows nor proposes anything. */
export const answersOnly = (): string[] =>
  [
    ...AGENT_OPERATIONS.filter((op) => annotationsOf(op).readOnlyHint && (op.method === 'GET' || ANSWERS_TO_A_BODY.has(op.name))),
    ...BACKEND_OPERATIONS.filter((op) => op.annotations.readOnlyHint),
  ]
    .map((op) => op.name)
    .sort()
