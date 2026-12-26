import {
  designSystemCheckSchema,
  designSystemCreateSchema,
  designSystemDraftPreviewSchema,
  designSystemFileParamsSchema,
  designSystemGetQuerySchema,
  designSystemImportSchema,
  designSystemListQuerySchema,
  designSystemParamsSchema,
  designSystemPreviewSchema,
  designSystemResolveQuerySchema,
  designSystemUpdateSchema,
  designSystemWriteParamsSchema,
  projectDesignSystemParamsSchema,
  projectDesignSystemSetSchema,
} from '@/lib/document-design/design-system-wire'
import { DESIGN_SAMPLE_MEDIA_TYPES } from '@/shared/design-systems/preview'
import type { AgentOperation } from '../operation'
import { rawBodySchema } from '../upload-wire'

const SAVED =
  'Returns `designSystem` (`id`, `revision`, `lifted`, `unusedFiles`: faces no slot names). A refused system is a 422 ' +
  'with `details.problems`; nothing is saved.'

export const designSystemOperations = [
  {
    name: 'design-system-resolve',
    domain: 'organization',
    summary: 'Which design system a project’s files get',
    description:
      'Call before making a file for the office so it takes the office’s look. With `projectId` (project-list), the ' +
      'system that project’s files get; without, the office’s. Returns `designSystem`: `id`, `name`, `scope` ' +
      '(`project`, `organization`, `platform`), `revision`, `locale`, `design` (colour, type and layout slots, each ' +
      'with `usage`), `rules` (what to make a file by) and `readme` (the office’s own words, the part of them to edit): enough to set a file in it. Fonts, logo and compiled files: ' +
      'design-system-get `view: one` by `id`.',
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
      'The look as data, to set your own files in it; `id` from design-system-get `view: resolved`. Returns `designSystem`: `design` ' +
      '(slots, each with `usage`, and `language`, its choices), `readme` (the office’s own words), `rules` (both as the rules a file is made by), `manifest` (fonts with licence and `embed`, `lifted`, ' +
      '`revision`) and `files` (`path`, `bytes`, `sha256`; small `build/` files as `text`). `path` answers one file’s ' +
      'bytes, such as `build/print.css` or an embeddable font.',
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
      'The office’s system, each project’s own (`projectId`) and the brand default (`platform-default`): `id`, `name`, ' +
      '`scope`, `revision`; `nextCursor` pages. The office’s serves every project without its own. Then design-system-get `view: one`.',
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
      'Compiles a proposed `design` with the files of `from` (design-system-get `view: list`) and those `fromDocuments` takes, and saves nothing. Returns `accepted`, ' +
      '`problems` (such as text under 4.5:1) and `lifted`. Then design-system-change `act: create` or `update`.',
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
      'Reads a letterhead, template or past PDFs, each a stored `documentId` or `name` with `contentBase64`; saves ' +
      'nothing. Returns `design` over the brand default’s, `readme` (what a file still needs in words), `sources` (each slot’s origin; null: the default), ' +
      '`lifted` colours, `faces` and `files` found. A file of a stored document has its `documentId`: name both in `fromDocuments` and its `path` in the ' +
      '`slot`; one sent comes back as `contentBase64` for design-system-change `act: file-put`. Then design-system-get `view: check`, then `view: draft-preview`.',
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
      'Starts from `from` (default the brand default), taking `design`, `readme`, `name` and files `fromDocuments` where given. With ' +
      '`projectId` (project-list) the project’s own, else the office’s; one each (409). ' +
      SAVED,
    method: 'POST',
    path: '/api/design-systems',
    body: designSystemCreateSchema,
    load: () => import('@/app/api/design-systems/route'),
  },
  {
    name: 'design-system-update',
    domain: 'organization',
    summary: 'Change a design system’s slots, design language or words',
    description:
      'Replaces `design` (every slot; a face’s licence `embed`) and/or `readme`; `id` from design-system-get `view: list`. A new ' +
      '`color.accent` with `accentSoft` as it was saves a pale ground of the accent as `accentSoft`. A new face comes `fromDocuments`, or with ' +
      'design-system-change `act: file-put` first. Send the `revision` you read: 409 if somebody saved since. ' +
      SAVED,
    method: 'PATCH',
    destructive: true,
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
      'Stores `body.contentBase64` at `path` (16 MiB a file, 24 MiB a system). A face is used once design-system-change `act: update` ' +
      'names it. ' +
      SAVED,
    method: 'PUT',
    destructive: true,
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
      'Removes `path` (from the `files` design-system-get `view: one` lists). A file a slot names is refused (422); change the slot with ' +
      'design-system-change `act: update` first.',
    method: 'DELETE',
    path: '/api/design-systems/[id]/files/[...path]',
    params: designSystemFileParamsSchema,
    load: () => import('@/app/api/design-systems/[id]/files/[...path]/route'),
  },
  {
    name: 'design-system-preview',
    domain: 'organization',
    summary: 'Make a sample file in a design system',
    description:
      'Makes the `format` sample as files for the office are made: that format skill’s own script, with system `id` ' +
      '(design-system-get `view: list`) mounted. Returns the file (base64 `blob`); once per format for all four. Saves nothing; ' +
      'preview again after design-system-change `act: update`. 503: no sample can be made right now.',
    method: 'POST',
    path: '/api/design-systems/[id]/preview',
    params: designSystemParamsSchema,
    body: designSystemPreviewSchema,
    readOnly: true,
    binaryResponse: Object.values(DESIGN_SAMPLE_MEDIA_TYPES),
    load: () => import('@/app/api/design-systems/[id]/preview/route'),
  },
  {
    name: 'design-system-draft-preview',
    domain: 'organization',
    summary: 'Make a sample file in a design system nobody has saved yet',
    description:
      'Makes the `format` sample in a proposed `design`, with `from` and `fromDocuments` as design-system-get `view: check` takes them, before ' +
      'anything is saved. Returns `sample`: a link valid an hour (`url`) and a `stagedFileId`; look at its pages with document-look ' +
      '`run_file`, correct the draft, then design-system-change `act: create` or `update`. A refused draft is a 422 with `details.problems`.',
    method: 'POST',
    path: '/api/design-systems/preview',
    body: designSystemDraftPreviewSchema,
    readOnly: true,
    load: () => import('@/app/api/design-systems/preview/route'),
  },
  {
    name: 'project-design-system-set',
    domain: 'organization',
    summary: 'Give a project a design system of its own, or the office’s',
    description:
      'Copies `designSystemId` (design-system-get `view: list`) as the project’s own, replacing any; `null` removes it, so the ' +
      'project takes the office’s. Returns `designSystem` or null; design-system-get `view: resolved` confirms.',
    method: 'PUT',
    destructive: true,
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
      'Deletes stored system `id` (design-system-get `view: list`). A project’s own falls back to the office’s; the office’s to the ' +
      'brand default.',
    method: 'DELETE',
    path: '/api/design-systems/[id]',
    params: designSystemWriteParamsSchema,
    load: () => import('@/app/api/design-systems/[id]/route'),
  },
] as const satisfies readonly AgentOperation[]
