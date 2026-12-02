import { z } from 'zod'
import type { AgentOperation } from '../operation'

const photoParams = z.object({
  id: z.string().describe('The document id, from a project document listing or workspace-search.'),
})

export const sitePhotoOperations = [
  {
    name: 'site-photo-check',
    domain: 'review',
    summary: 'Say which open marks a site photo shows',
    description:
      'Shows the photo in `id` and its project’s open marks to a model: each mark it shows, `verdict` fixed, still or ' +
      'unclear, stored on the mark. Never resolves: where `proposal` is resolve, ask the person first.',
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
] as const satisfies readonly AgentOperation[]
