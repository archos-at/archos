import {
  designSystemGetQuerySchema,
  designSystemParamsSchema,
  designSystemResolveQuerySchema,
} from '@/lib/document-design/design-system-wire'
import type { AgentOperation } from '../operation'

export const designSystemOperations = [
  {
    name: 'design-system-resolve',
    domain: 'organization',
    summary: 'Which design system a project’s files get',
    description:
      'Call before you make a file for the office (a report, a deck, a sheet, a chart) so it takes the office’s look. ' +
      'With `projectId` (from project-list), the system that project’s files get; without it, the office’s. Returns ' +
      '`designSystem`: `id`, `name`, `scope` (`project`, `organization`, or `platform`: the brand default), `revision` ' +
      'and `locale`. Read it with design-system-get by `id`.',
    method: 'GET',
    path: '/api/design-systems/resolved',
    query: designSystemResolveQuerySchema,
    load: () => import('@/app/api/design-systems/resolved/route'),
  },
  {
    name: 'design-system-get',
    domain: 'organization',
    summary: 'Read a design system: slots, rules, fonts and compiled files',
    description:
      'The office’s look as data, to set your own files in it; `id` from design-system-resolve. Returns `designSystem`: ' +
      '`design` (colour, type and page slots, each with a `usage` line), `readme` (the rules), `manifest` (fonts with ' +
      'licence and `embed`, `lifted` colours, `revision`, `locale`) and `files` (`path`, `bytes`, `sha256`). Small ' +
      '`build/` files (Office theme, Word and Excel styles, Typst, Vega) come as `text`; pass `path` for any other ' +
      'file’s bytes, such as `build/print.css` or an embeddable font.',
    method: 'GET',
    path: '/api/design-systems/[id]',
    params: designSystemParamsSchema,
    query: designSystemGetQuerySchema,
    binaryResponse: ['application/octet-stream'],
    load: () => import('@/app/api/design-systems/[id]/route'),
  },
] as const satisfies readonly AgentOperation[]
