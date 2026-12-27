import { z } from 'zod'
import { copyDrawingsRequestSchema, drawingsPdfQuerySchema, drawRequestSchema, listDrawingsQuerySchema } from '@/lib/plan-drawings/wire'
import type { AgentOperation } from '../operation'

const documentParams = z.object({ id: z.string().describe('The document id.') })

export const planDrawingOperations = [
  {
    name: 'plan-drawing-list',
    domain: 'review',
    summary: 'List the drawings people and the agent made on a plan',
    description:
      'The drawings over the pages of one version, with author, page and Excalidraw `elements`: `form` `skeleton` is what drawing-change ' +
      '`act: draw` takes, `scene` a person’s own hand, in thousandths of the page width both ways. `versions` names every version of this ' +
      'plan, and of the plans it replaced, that was drawn on.',
    method: 'GET',
    path: '/api/documents/[id]/drawings',
    params: documentParams,
    query: listDrawingsQuerySchema,
    load: () => import('@/app/api/documents/[id]/drawings/route'),
  },
  {
    name: 'plan-drawing-pdf',
    domain: 'review',
    summary: 'Get a plan as a PDF with the drawings in it',
    description:
      'One version of a plan as a PDF with everything drawn on it written into its pages, `older` versions’ drawings faded and named. ' +
      'The stored file stays as it is. An attached resource (base64 `blob`) up to 5 MiB. 422 `no-drawings` where nobody drew.',
    method: 'GET',
    path: '/api/documents/[id]/drawings/pdf',
    params: documentParams,
    query: drawingsPdfQuerySchema,
    binaryResponse: ['application/pdf'],
    load: () => import('@/app/api/documents/[id]/drawings/pdf/route'),
  },
  {
    name: 'plan-drawing-draw',
    domain: 'review',
    summary: 'Draw over a page of a plan',
    description:
      'Lays a drawing over one page of one version (`versionId`, default the current one), marked with who drew it. It is not an issue: ' +
      'nobody has to answer it, and the file stays as it is. Returns the drawing.',
    method: 'POST',
    path: '/api/documents/[id]/drawings',
    params: documentParams,
    body: drawRequestSchema,
    examples: [
      {
        params: { id: '5b1e7c2a-9d4f-4c3b-8a6e-2f1d0c9b8a7e' },
        body: {
          page: 1,
          title: 'Escape route',
          elements: [
            { type: 'rectangle', x: 230, y: 465, width: 440, height: 82, strokeColor: '#7048e8' },
            { type: 'text', x: 310, y: 560, text: 'Escape route 1.20 m', strokeColor: '#7048e8' },
          ],
        },
      },
    ],
    load: () => import('@/app/api/documents/[id]/drawings/route'),
  },
  {
    name: 'plan-drawing-copy',
    domain: 'review',
    summary: 'Copy the drawings of an older version onto this one',
    description: 'Copies every drawing of an older version (`from`, an entry of document-read `how: drawings`); those copied before are left out.',
    method: 'POST',
    path: '/api/documents/[id]/drawings/copy',
    params: documentParams,
    body: copyDrawingsRequestSchema,
    idempotent: true,
    load: () => import('@/app/api/documents/[id]/drawings/copy/route'),
  },
  {
    name: 'plan-drawing-delete',
    domain: 'review',
    summary: 'Remove a drawing from a plan',
    description: 'Removes one drawing for good: your own, or one the agent made.',
    method: 'DELETE',
    path: '/api/documents/[id]/drawings/[drawingId]',
    params: documentParams.extend({ drawingId: z.string().describe('From document-read `how: drawings`.') }),
    load: () => import('@/app/api/documents/[id]/drawings/[drawingId]/route'),
  },
] as const satisfies readonly AgentOperation[]
