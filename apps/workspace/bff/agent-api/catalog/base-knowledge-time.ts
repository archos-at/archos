import { asOfQuerySchema, worksQuerySchema } from '@/lib/base-knowledge/wire/time'
import type { AgentOperation } from '../operation'

export const baseKnowledgeTimeOperations = [
  {
    name: 'base-knowledge-edition-as-of',
    domain: 'knowledge',
    summary: 'Which edition of a law or norm applied on a date or to a permit procedure',
    description:
      'Which edition of `workId` (knowledge-get `view: works` lists the ids) in the legislating `territoryId` applied when something was submitted. Ask ' +
      'exactly one way: by `asOf`, by `projectId` and `procedureId` (profile facts filed_on@p1, decided_on@p1, …), or ' +
      'by the procedure itself (`filedOn`, …). The reference-date rule and the editions’ ' +
      'transitions decide. `undetermined` says what is missing; an unknown date is never today. `inForceTo` is the ' +
      'first day an edition no longer holds. Asked by `asOf`, the editions a law makes binding in the territory come first ' +
      '(a guideline per state: the data project-get `view: base` shows), then the work’s own editions. `boundBy` names the law that makes the edition binding there, with its provision.',
    method: 'GET',
    path: '/api/base-knowledge/editions/as-of',
    query: asOfQuerySchema,
    load: () => import('@/app/api/base-knowledge/editions/as-of/route'),
  },
  {
    name: 'base-knowledge-work-list',
    domain: 'knowledge',
    summary: 'List the works the office reads by their ids, the workId of edition-as-of',
    description:
      'Each work the office reads with its `id` (what `view: edition-as-of` takes as `workId`), designation, title, ' +
      'kind and territories, sorted by id. `territoryId` keeps the works that hold there or above it; `q` matches ' +
      'words of the id, title or designation. Pages by `limit` and `cursor` (`nextCursor`).',
    method: 'GET',
    path: '/api/base-knowledge/works',
    query: worksQuerySchema,
    load: () => import('@/app/api/base-knowledge/works/route'),
  },
] as const satisfies readonly AgentOperation[]
