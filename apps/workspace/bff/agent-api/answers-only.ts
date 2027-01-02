import { BACKEND_OPERATIONS } from './backend-operations'
import { AGENT_OPERATIONS } from './catalog'
import { annotationsOf } from './operation'

/** `readOnlyHint` also covers previews that file a card and commands that move the person's view: a POST is named here. */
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

/** One program on the person's computer answers these, one call after the other. */
export const ANSWERED_IN_TURN: readonly string[] = ['cad-check', 'cad-read']

export const answersOnly = (): string[] =>
  [
    ...AGENT_OPERATIONS.filter((op) => annotationsOf(op).readOnlyHint && (op.method === 'GET' || ANSWERS_TO_A_BODY.has(op.name))),
    ...BACKEND_OPERATIONS.filter((op) => op.annotations.readOnlyHint),
  ]
    .map((op) => op.name)
    .sort()
