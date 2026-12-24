import { z } from 'zod'
import { arrangePageRequestSchema, createPageRequestSchema, editPageRequestSchema, pageRenditionQuerySchema } from '@/lib/pages/page-wire'
import type { AgentOperation } from '../operation'

const pageParams = z.object({
  id: z.string().describe('The page’s document id, from a document listing, workspace-search or another page’s `links`.'),
})

export const pageOperations = [
  {
    name: 'wiki-read',
    domain: 'documents',
    summary: 'Read a wiki page with its links and backlinks',
    description:
      'A page is a Markdown document people write in the workspace. `markdown` is its exact text now, with what someone is still typing; ' +
      '`parent` and `children` name the page it was made in and those made in it, `links` and `linkedFrom` what it names and what names it. ' +
      '`editRefusal` says why it cannot be edited, if it cannot. As `agent_edit` it holds an edit of yours that search uses once it was quiet for two minutes.',
    method: 'GET',
    path: '/api/documents/[id]/page',
    params: pageParams,
    load: () => import('@/app/api/documents/[id]/page/route'),
  },
  {
    name: 'wiki-sources-get',
    domain: 'documents',
    summary: 'Check the sources a wiki page cites: which quotes still stand',
    description:
      'Every document, guideline and address the page’s text cites, each place once, with `page`, `clause` and `quote`. `standing` says whether the quote still holds: ' +
      '`verbatim` it stands there, `absent` it no longer does, `unread` its text cannot be compared, `unquoted` the page names the place without its words, ' +
      '`no-document` the person has no such document. Mend a source with document-version-change `act: edit-page`.',
    method: 'GET',
    path: '/api/documents/[id]/page/sources',
    params: pageParams,
    load: () => import('@/app/api/documents/[id]/page/sources/route'),
  },
  {
    name: 'wiki-rendition-get',
    domain: 'documents',
    summary: 'Draw a page on sheets, as people see it, as PDF',
    description:
      'The page as people see it, with its icon, pictures, columns and open toggles, as a PDF: an attached resource (base64 `blob`) up to 5 MiB. ' +
      'It shows the text as it stands now, or that of `versionId`; formulas and diagrams stand as their source. ' +
      'To look at it yourself take document-look with the page’s file name, to read its text document-read `how: page`.',
    method: 'GET',
    path: '/api/documents/[id]/page/rendition',
    params: pageParams,
    query: pageRenditionQuerySchema,
    binaryResponse: ['application/pdf'],
    load: () => import('@/app/api/documents/[id]/page/rendition/route'),
  },
  {
    name: 'wiki-add',
    domain: 'documents',
    summary: 'Add a new wiki page, or take one over from Notion',
    description:
      'Makes a page on one `shelf`, in `folderId` or inside another page (`parentId`), with `title` and, if you have it, its first text ' +
      '(`markdown`, without the title). The page opens at once with its text, and search finds it after about two minutes. ' +
      'A Notion page moves over in two calls: fetch it there, then send its `title` and, as `markdown`, the whole `text` that answered, its tags included. ' +
      'Convert, shorten or rebuild nothing: Notion-flavored Markdown is read here, and the icon and the fields come along. ' +
      'It answers the `href` other pages link it by, and what stayed behind, which you tell the person.',
    method: 'POST',
    path: '/api/pages',
    shelfSelector: { in: 'body', required: true },
    body: createPageRequestSchema,
    load: () => import('@/app/api/pages/route'),
  },
  {
    name: 'wiki-duplicate',
    domain: 'documents',
    summary: 'Duplicate a wiki page',
    description:
      'Makes a second page beside it, with the text it has now, in the same folder and the same parent page, named after it with „(Kopie)“. ' +
      'Pages inside it, annotations and versions stay with the original.',
    method: 'POST',
    path: '/api/documents/[id]/page/duplicate',
    params: pageParams,
    load: () => import('@/app/api/documents/[id]/page/duplicate/route'),
  },
  {
    name: 'wiki-arrange',
    domain: 'documents',
    summary: 'Nest a page inside another, or give it an emoji',
    description:
      '`parentId` nests it under a page on the same shelf, null takes it out again; not into itself or into one below it. ' +
      '`icon` is one emoji that stands before its title wherever it is shown, null takes it off. Folder, text and links stay as they are.',
    method: 'PATCH',
    path: '/api/documents/[id]/page/arrangement',
    params: pageParams,
    body: arrangePageRequestSchema,
    idempotent: true,
    load: () => import('@/app/api/documents/[id]/page/arrangement/route'),
  },
  {
    name: 'wiki-edit',
    domain: 'review',
    summary: 'Add a paragraph to a wiki page, or change its text',
    description:
      'Make the smallest change that does it: `edits` replace exact text, `insert` adds new blocks at the start, the end or beside a line, ' +
      '`wholeText` writes everything anew. Take the text from document-read `how: page` first. If one part does not fit, nothing is changed and ' +
      'the refusal says what to send. Notion-flavored Markdown fits here too. It is on the page at once, marked as yours; search uses it after about two minutes, and the person can undo it on the page.',
    method: 'PATCH',
    path: '/api/documents/[id]/page',
    params: pageParams,
    body: editPageRequestSchema,
    examples: [
      {
        params: { id: '6d0c1c7e-4a55-4f3e-9d3f-0a1b2c3d4e5f' },
        body: { edits: [{ oldText: '- [ ] Book the surveyor', newText: '- [x] Book the surveyor' }], insert: [{ markdown: '- [ ] Call the engineer', after: '- [x] Book' }] },
      },
    ],
    load: () => import('@/app/api/documents/[id]/page/route'),
  },
] as const satisfies readonly AgentOperation[]
