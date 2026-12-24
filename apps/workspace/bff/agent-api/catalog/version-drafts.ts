import { z } from 'zod'
import {
  agentDiscardRequestSchema,
  fileDraftRequestSchema,
  restoreRequestSchema,
  withdrawRequestSchema,
} from '@/lib/documents/lifecycle-types'
import type { AgentOperation } from '../operation'

const versionParams = z.object({
  id: z.string().describe('The document id, from a project document listing or workspace-search.'),
  versionId: z.string().describe('The version id, from document-version-get `view: list`.'),
})

export const versionDraftOperations = [
  {
    name: 'document-version-publish',
    domain: 'review',
    summary: 'File a draft as the current version',
    description:
      'Signs a draft off as the person and makes it the current version; the previous one is superseded. A draft in review is approved instead. ' +
      '`ifMatch` is the `contentHash` read. A draft started before the current version answers 409 `stale_draft` with both versions; ask the person, who alone lets it go over the newer one.',
    method: 'POST',
    path: '/api/documents/[id]/versions/[versionId]/publish',
    params: versionParams,
    body: fileDraftRequestSchema.omit({ overNewer: true, overOlder: true }),
    load: () => import('@/app/api/documents/[id]/versions/[versionId]/publish/route'),
  },
  {
    name: 'document-version-withdraw',
    domain: 'review',
    summary: 'Take a draft back out of review',
    description:
      'Closes the open review round of a draft as withdrawn, so the draft can be changed again; the reviewers’ requests are resolved. ' +
      'An agent withdraws only a review it opened in this conversation; a person, one they requested or, with edit rights, any. Empty body.',
    method: 'POST',
    path: '/api/documents/[id]/versions/[versionId]/withdraw',
    params: versionParams,
    body: withdrawRequestSchema,
    load: () => import('@/app/api/documents/[id]/versions/[versionId]/withdraw/route'),
  },
  {
    name: 'document-version-discard',
    domain: 'review',
    summary: 'Discard a draft nobody will sign off',
    description:
      'Closes a draft that is not in review as discarded; its bytes are kept and it never becomes current. Withdraw a draft in review first. ' +
      'An agent discards only a draft it made in this conversation. `ifMatch` (required) is the `contentHash` read.',
    method: 'POST',
    path: '/api/documents/[id]/versions/[versionId]/discard',
    params: versionParams,
    body: agentDiscardRequestSchema,
    load: () => import('@/app/api/documents/[id]/versions/[versionId]/discard/route'),
  },
  {
    name: 'document-version-restore',
    domain: 'review',
    summary: 'Start a draft from an older signed-off version',
    description:
      'A page shows the older text at once, keeps what was typed last in its history and makes the older text current by itself about two minutes later, ' +
      'while any other file gets a new draft with the older bytes that becomes current only when a person files or approves it. ' +
      'Refused while a page is in review, or while another file has an open draft. Empty body.',
    method: 'POST',
    path: '/api/documents/[id]/versions/[versionId]/restore',
    params: versionParams,
    body: restoreRequestSchema,
    load: () => import('@/app/api/documents/[id]/versions/[versionId]/restore/route'),
  },
] as const satisfies readonly AgentOperation[]
