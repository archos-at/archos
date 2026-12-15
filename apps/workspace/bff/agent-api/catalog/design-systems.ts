import {
  designSystemCheckSchema,
  designSystemCreateSchema,
  designSystemFileParamsSchema,
  designSystemGetQuerySchema,
  designSystemImportSchema,
  designSystemListQuerySchema,
  designSystemParamsSchema,
  designSystemResolveQuerySchema,
  designSystemUpdateSchema,
  designSystemWriteParamsSchema,
  projectDesignSystemParamsSchema,
  projectDesignSystemSetSchema,
} from '@/lib/document-design/design-system-wire'
import type { AgentOperation } from '../operation'
import { rawBodySchema } from '../upload-wire'

const SAVED =
  'Returns `designSystem` (`id`, `revision`, `lifted` colours, `unusedFiles`: faces no slot names yet). Compiled first: a ' +
  'refused system is a 422 with `details.problems` and nothing is saved.'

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
  {
    name: 'design-system-list',
    domain: 'organization',
    summary: 'List the office’s design systems',
    description:
      'The office’s own system, each project’s own (with `projectId`) and the brand default (`platform-default`), each ' +
      'with `id`, `name`, `scope` and `revision`; `nextCursor` pages. The office’s applies to every project without its own. Read one with ' +
      'design-system-get.',
    method: 'GET',
    path: '/api/design-systems',
    query: designSystemListQuerySchema,
    load: () => import('@/app/api/design-systems/route'),
  },
  {
    name: 'design-system-check',
    domain: 'organization',
    summary: 'Check a proposed design system without saving it',
    description:
      'Compiles a proposed `design` with the files of `from` (an id from design-system-list) and saves nothing. Returns ' +
      '`accepted`, the compiler’s `problems` (such as text under 4.5:1) and the `lifted` colours. Then design-system-create ' +
      'or design-system-update.',
    method: 'POST',
    path: '/api/design-systems/check',
    body: designSystemCheckSchema,
    readOnly: true,
    load: () => import('@/app/api/design-systems/check/route'),
  },
  {
    name: 'design-system-import',
    domain: 'organization',
    summary: 'Propose a design system from the office’s own files',
    description:
      'Reads a letterhead, template or past PDFs (`files`: `name`, `contentBase64`) and saves nothing. Returns `design` and ' +
      '`readme` from the brand default’s files, `sources` (where each slot came from; null: the brand default), `lifted` ' +
      'colours, `faces` and `files` found, with their `path` for design-system-file-put. Then design-system-check, then ' +
      'design-system-create.',
    method: 'POST',
    path: '/api/design-systems/import',
    body: designSystemImportSchema,
    readOnly: true,
    load: () => import('@/app/api/design-systems/import/route'),
  },
  {
    name: 'design-system-create',
    domain: 'organization',
    summary: 'Create the office’s or a project’s design system',
    description:
      'Starts from the files, design and README of `from` (default the brand default) and takes `design`, `readme` and ' +
      '`name` where given. With `projectId`, the project’s own system; else the office’s. Each holds one (409). ' +
      SAVED,
    method: 'POST',
    path: '/api/design-systems',
    body: designSystemCreateSchema,
    load: () => import('@/app/api/design-systems/route'),
  },
  {
    name: 'design-system-update',
    domain: 'organization',
    summary: 'Change a design system’s slots or rules',
    description:
      'Replaces `design` (all slots; a face’s licence `embed`) and/or `readme`; `id` from design-system-list. To name a ' +
      'new face, put its file with design-system-file-put first. ' +
      SAVED,
    method: 'PATCH',
    path: '/api/design-systems/[id]',
    params: designSystemWriteParamsSchema,
    body: designSystemUpdateSchema,
    idempotent: true,
    load: () => import('@/app/api/design-systems/[id]/route'),
  },
  {
    name: 'design-system-file-put',
    domain: 'organization',
    summary: 'Add or replace a font, logo or template of a design system',
    description:
      'Stores `body.contentBase64` (at most 16 MiB; 24 MiB a system) at `path`. A face is used once a slot names it ' +
      'with design-system-update. ' +
      SAVED,
    method: 'PUT',
    path: '/api/design-systems/[id]/files/[...path]',
    params: designSystemFileParamsSchema,
    body: rawBodySchema,
    bodyEncoding: 'raw',
    idempotent: true,
    load: () => import('@/app/api/design-systems/[id]/files/[...path]/route'),
  },
  {
    name: 'design-system-file-delete',
    domain: 'organization',
    summary: 'Remove a file from a design system',
    description:
      'Removes the file at `path` (from design-system-get `files`). A file a slot still names is refused (422); change the ' +
      'slot with design-system-update first.',
    method: 'DELETE',
    path: '/api/design-systems/[id]/files/[...path]',
    params: designSystemFileParamsSchema,
    load: () => import('@/app/api/design-systems/[id]/files/[...path]/route'),
  },
  {
    name: 'project-design-system-set',
    domain: 'organization',
    summary: 'Give a project a design system of its own, or the office’s',
    description:
      'Copies the system `designSystemId` (from design-system-list) as the project’s own, replacing any it had; `null` ' +
      'removes it, so the project takes the office’s. Returns `designSystem` or null; design-system-resolve confirms.',
    method: 'PUT',
    path: '/api/projects/[id]/design-system',
    params: projectDesignSystemParamsSchema,
    body: projectDesignSystemSetSchema,
    load: () => import('@/app/api/projects/[id]/design-system/route'),
  },
  {
    name: 'design-system-delete',
    domain: 'organization',
    summary: 'Delete a design system',
    description:
      'Deletes a stored system by `id` (from design-system-list). A project’s own: the project falls back to the office’s; ' +
      'the office’s: projects without their own fall back to the brand default.',
    method: 'DELETE',
    path: '/api/design-systems/[id]',
    params: designSystemWriteParamsSchema,
    load: () => import('@/app/api/design-systems/[id]/route'),
  },
] as const satisfies readonly AgentOperation[]
