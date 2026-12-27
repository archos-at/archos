import { crossProjectBriefRequestSchema, crossProjectListRequestSchema, crossProjectSearchRequestSchema } from '@/lib/cross-project/types'
import type { AgentOperation } from '../operation'

const REACH =
  'In a conversation it reaches the projects every reader may open and records what it hands out (`handOut`): a running ' +
  'project or a folder with its own access list then keeps the conversation to people who may open it and closes project ' +
  'memory, tasks, deep research and filing. Outside one it reaches what the person may chat in.'

export const crossProjectOperations = [
  {
    name: 'cross-project-search',
    domain: 'projects',
    summary: 'Search the office’s other projects',
    description:
      'Searches the office’s other projects, above all the closed reference projects, for passages, recorded decisions and ' +
      'building-authority decisions of earlier procedures (conditions, information requests). The project asked from is ' +
      'never included. One call searches at most 40 projects; a numeric `nextOffset` continues as `offset`. A hit is a ' +
      'precedent, not a norm, and only its passage is available. ' +
      REACH,
    method: 'POST',
    path: '/api/cross-project/search',
    body: crossProjectSearchRequestSchema,
    readOnly: true,
    spansProjects: 'always',
    selfJudged: true,
    load: () => import('@/app/api/cross-project/search/route'),
  },
  {
    name: 'cross-project-projects',
    domain: 'projects',
    summary: 'List the office’s other and reference projects',
    description:
      'Lists the office’s other projects, closed reference projects above all, with status, period, federal state, rule ' +
      'edition and address; `query` finds one by name or address, and the project asked from is marked `current`. Its ids ' +
      'feed project-get `view: brief`. ' +
      REACH,
    method: 'POST',
    path: '/api/cross-project/projects',
    body: crossProjectListRequestSchema,
    readOnly: true,
    spansProjects: 'always',
    selfJudged: true,
    load: () => import('@/app/api/cross-project/projects/route'),
  },
  {
    name: 'cross-project-brief',
    domain: 'projects',
    summary: 'Read another project’s key facts',
    description:
      'Reads one other project’s confirmed key facts and summary, by `projectId` from project-list `list: other-projects`; ' +
      'not found outside the reach. ' +
      REACH,
    method: 'POST',
    path: '/api/cross-project/brief',
    body: crossProjectBriefRequestSchema,
    readOnly: true,
    spansProjects: 'always',
    selfJudged: true,
    load: () => import('@/app/api/cross-project/brief/route'),
  },
] as const satisfies readonly AgentOperation[]
