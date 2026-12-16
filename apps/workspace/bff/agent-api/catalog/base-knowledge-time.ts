import { asOfQuerySchema } from '@/lib/base-knowledge/wire/time'
import type { AgentOperation } from '../operation'

export const baseKnowledgeTimeOperations = [
  {
    name: 'base-knowledge-edition-as-of',
    domain: 'knowledge',
    summary: 'Which edition of a law or norm applied on a date or to a permit procedure',
    description:
      'Which edition applied when something was submitted. Ask by `asOf`, by `projectId` and `procedureId` (profile' +
      ' facts filed_on@p1, decided_on@p1, …), or by the procedure. The reference-date rule and the editions’ ' +
      'transitions decide. `undetermined` says what is missing; an unknown date is never today. `inForceTo` is the ' +
      'first day an edition no longer holds. It reads one work’s own editions; which edition a law made binding at ' +
      'a site on a day (a guideline or standard a law names) is project-get `view: base` with `asOf`.',
    method: 'GET',
    path: '/api/base-knowledge/editions/as-of',
    query: asOfQuerySchema,
    load: () => import('@/app/api/base-knowledge/editions/as-of/route'),
  },
] as const satisfies readonly AgentOperation[]
