import { z } from 'zod'
import { sitePhotoDecisionRequestSchema } from '@/lib/annotations/site-photo-wire'
import type { AgentOperation } from '../operation'
import { documentParams } from './document-params'

const photoParams = documentParams.extend({
  id: z.string().describe('The site photo’s document id (not an issue’s), from document-list or workspace-search.'),
})

export const sitePhotoOperations = [
  {
    name: 'site-photo-check',
    domain: 'review',
    summary: 'Say which open marks a site photo shows',
    description:
      'Shows the photo in `id` and its project’s open marks to a model: each mark it shows, `verdict` fixed, still or ' +
      'unclear, stored on the mark. An uploaded photo is checked on its own: read issue-get `view: site-photo-check` first. ' +
      'Never resolves.',
    method: 'POST',
    path: '/api/documents/[id]/site-photo-check',
    params: photoParams,
    idempotent: true,
    load: () => import('@/app/api/documents/[id]/site-photo-check/route'),
  },
  {
    name: 'site-photo-check-get',
    domain: 'review',
    summary: 'Read a site photo’s last check',
    description: 'The marks the photo in `id` was found to show, with each verdict.',
    method: 'GET',
    path: '/api/documents/[id]/site-photo-check',
    params: photoParams,
    load: () => import('@/app/api/documents/[id]/site-photo-check/route'),
  },
  {
    name: 'site-photo-proposal-decide',
    domain: 'review',
    summary: 'Close a mark a site photo shows fixed, or say not yet',
    description:
      '`close` resolves the mark `annotationId` the photo `id` shows fixed, with a note naming the photo; `not_yet` ' +
      'drops the proposal for this photo. Only on the person’s word.',
    method: 'POST',
    path: '/api/documents/[id]/site-photo-check/[annotationId]',
    params: photoParams.extend({ annotationId: z.string().describe('The mark’s id, from issue-get `view: site-photo-check`.') }),
    body: sitePhotoDecisionRequestSchema,
    load: () => import('@/app/api/documents/[id]/site-photo-check/[annotationId]/route'),
  },
] as const satisfies readonly AgentOperation[]
