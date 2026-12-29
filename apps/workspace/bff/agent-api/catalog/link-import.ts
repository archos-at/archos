import { z } from 'zod'
import { linkImportRequestSchema } from '@/lib/documents/link-import-wire'
import type { AgentOperation } from '../operation'

export const linkImportOperations = [
  {
    name: 'document-link-import',
    domain: 'documents',
    summary: 'Fetch files from public links into a project',
    description:
      'Fetches up to 20 files from public https addresses and files them in the project, a ZIP as the files it holds. Give the ' +
      'address of each file itself, as the page that links it gives it. Answers `filed` (url, documentId, filename) and ' +
      '`failed` with the reason: a file behind a sign-in has to be downloaded by a person. Follow the reading with ' +
      'document-get `view: status`.',
    method: 'POST',
    path: '/api/projects/[id]/documents/from-links',
    params: z.object({ id: z.guid().describe('The project id (a UUID), from project-list.') }),
    body: linkImportRequestSchema,
    links: 'document',
    examples: [
      {
        params: { id: '0d7b3a5e-7c1c-4a4e-9a63-6a4a1f5f1c11' },
        body: { links: [{ url: 'https://tenders.example.com/42/brief.pdf', name: 'Brief.pdf' }] },
      },
    ],
    load: () => import('@/app/api/projects/[id]/documents/from-links/route'),
  },
] as const satisfies readonly AgentOperation[]
