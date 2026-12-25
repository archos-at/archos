import { z } from 'zod'
import {
  baseKnowledgeReportBodySchema,
  coverageQuerySchema,
  projectBaseConfirmBodySchema,
  projectBaseQuerySchema,
} from '@/lib/base-knowledge/context/operations-wire'
import { requirementCheckBodySchema } from '@/lib/requirements/wire'
import type { AgentOperation } from '../operation'

const projectParams = z.object({ id: z.guid().describe('The project id (a UUID), from project-list.') })

export const knowledgeContextOperations = [
  {
    name: 'coverage-get',
    domain: 'knowledge',
    summary: 'Read how far the base knowledge goes in each country the office is entitled to',
    description:
      'Per entitled country its coverage level (none, open, core, full) and every territory that states its own. ' +
      '`open` is official sources nobody curated; `core` reviewed codes; `full` adds classification and reference dates. ' +
      'Any member may read.',
    method: 'GET',
    path: '/api/base-knowledge/coverage',
    query: coverageQuerySchema,
    load: () => import('@/app/api/base-knowledge/coverage/route'),
  },
  {
    name: 'base-knowledge-report',
    domain: 'knowledge',
    summary: 'Report wrong law in the base knowledge to the platform',
    description:
      'Opens a draft change request in the country for a platform reviewer: the work or edition, the answer that showed it, ' +
      'and what is wrong in one sentence, on the person’s own yes. Only for a country the office is entitled to. ' +
      'Changes nothing an answer reads.',
    method: 'POST',
    path: '/api/base-knowledge/reports',
    body: baseKnowledgeReportBodySchema,
    personDecides: true,
    load: () => import('@/app/api/base-knowledge/reports/route'),
  },
  {
    name: 'project-base-get',
    domain: 'projects',
    summary: 'Read a project’s base knowledge: gate, chain, editions and their roles',
    description:
      'What answers about the project’s site rest on: the gate (organization_unplaced, site_unknown, not_entitled, ' +
      'knowledge_unavailable, or coverage none to full), each leaf’s chain, every edition with role, qualifier and ' +
      'freshness, the procedures, the packs with their release sequence, the newest confirmation, and `law` (the ' +
      'editions the context names, empty where the gate refuses). It resolves on the turn’s day (today, or a filing' +
      ' day that has come); `asOf` reads the editions binding at the site on another day, e.g. a submission date. ' +
      'Needs project:view.',
    method: 'GET',
    path: '/api/projects/[id]/base',
    params: projectParams,
    query: projectBaseQuerySchema,
    readOnly: true,
    load: () => import('@/app/api/projects/[id]/base/route'),
  },
  {
    name: 'project-requirement-check',
    domain: 'knowledge',
    summary: 'Judge a stair or a room height measured on a plan or read from a document',
    description:
      'What the edition in force at the site says of a `subject` (stairs: riser and going; habitable rooms: clear height), with ' +
      'the point, its words and its exceptions, and one verdict per item you measured: the same record and the same judgement as ' +
      'the check of a building model. Read the values from the document first and say where each stands (`readFrom`). ' +
      '`undecidable` where a value or the case is missing, or the text only calls a higher value sufficient. `noVerdict` ' +
      'says why nothing is judged, such as no released requirement: read the text with law-lookup and passage-read then, and call ' +
      'your own comparison a hint. For a building model use bim-model-query with op `compliance`. Changes nothing. Needs project:view.',
    method: 'POST',
    path: '/api/projects/[id]/requirement-check',
    params: projectParams,
    body: requirementCheckBodySchema,
    readOnly: true,
    load: () => import('@/app/api/projects/[id]/requirement-check/route'),
  },
  {
    name: 'project-base-confirm',
    domain: 'projects',
    summary: 'Confirm a project’s base knowledge as it reads now',
    description:
      'Stores the base project-get `view: base` shows, resolved again on the server, on the person’s own yes. Send the packs you ' +
      'read; a newer release since refuses it (409) so the person confirms what is current. Needs project:edit.',
    method: 'POST',
    path: '/api/projects/[id]/base/confirmations',
    params: projectParams,
    body: projectBaseConfirmBodySchema,
    personDecides: true,
    load: () => import('@/app/api/projects/[id]/base/confirmations/route'),
  },
] as const satisfies readonly AgentOperation[]
