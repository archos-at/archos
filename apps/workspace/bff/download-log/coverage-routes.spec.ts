// @disk-inputs: app/**, bff/**, i18n.ts, i18n.tsx, i18n/**, package.json.ts, package.json.tsx, package.json/index.ts, package.json/index.tsx, shared/**, test-utils.ts, test-utils.tsx, tests/fixtures/backend-tools.schema.json.ts, tests/fixtures/backend-tools.schema.json.tsx, tests/fixtures/backend-tools.schema.json/index.ts, tests/fixtures/backend-tools.schema.json/index.tsx, tests/mocks/server.ts, tests/test-utils/index.ts, tests/test-utils/index.tsx, types/**, ui/**, utils/**, workers/app-database.js.ts, workers/app-database.js.tsx, workers/app-database.js/index.ts, workers/app-database.js/index.tsx, workers/database-unavailable.js.ts, workers/database-unavailable.js.tsx, workers/database-unavailable.js/index.ts, workers/database-unavailable.js/index.tsx, workers/driver-values.js.ts, workers/driver-values.js.tsx, workers/driver-values.js/index.ts, workers/driver-values.js/index.tsx, workers/files-caller-token.ts, workers/files-caller-token.tsx, workers/files-caller-token/index.ts, workers/files-caller-token/index.tsx, workers/job-queue.js.ts, workers/job-queue.js.tsx, workers/job-queue.js/index.ts, workers/job-queue.js/index.tsx, workers/langfuse-traces.js.ts, workers/langfuse-traces.js.tsx, workers/langfuse-traces.js/index.ts, workers/langfuse-traces.js/index.tsx, workers/maintenance-sql.js.ts, workers/maintenance-sql.js.tsx, workers/maintenance-sql.js/index.ts, workers/maintenance-sql.js/index.tsx, workers/token-safe-destination.ts, workers/token-safe-destination.tsx, workers/token-safe-destination/index.ts, workers/token-safe-destination/index.tsx
/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import { callsTo, nodesOf, parseSource, parseSourceText, ts } from '@/test-utils/source-ast'
import { CALLERS, OBJECT_READERS, ROUTE_FILES, functionsInSource, type TopLevelFunction } from './coverage.fixtures'

const functionsIn = (rel: string, text: string) => functionsInSource(parseSourceText(text, rel))

const ROUTE_KEY = (file: string): string => relative(join(process.cwd(), 'app', 'api'), file).replace(/\\/g, '/')

type RouteDisposition = { via: string } | { exempt: string }

const ROUTES: Record<string, RouteDisposition> = {
  'documents/[id]/download/route.ts': { via: 'getDocumentDownload' },
  'documents/[id]/preview/route.ts': { via: 'getDocumentPreview' },
  'documents/[id]/file/route.ts': { via: 'streamDocumentFile' },
  'documents/[id]/text/route.ts': { via: 'getDocumentTextPreview' },
  'documents/[id]/view/route.ts': { via: 'viewDocumentHtml' },
  'documents/[id]/versions/[versionId]/content/route.ts': { via: 'readVersionContent' },
  'documents/[id]/versions/diff/route.ts': { via: 'readVersionContent' },
  'documents/[id]/page/route.ts': { via: 'readWikiPage' },
  'documents/[id]/page/rendition/route.ts': { exempt: 'draws a page through renderWikiPage, whose readWikiPage or readVersionContent records the open, and storedPagePicture each picture in it.' },
  'documents/[id]/page/arrangement/route.ts': { exempt: 'nests a page or marks it and answers it through arrangePage, whose readWikiPage records the open.' },
  'documents/[id]/page/duplicate/route.ts': { exempt: 'copies a page and answers the copy through duplicatePage, whose readWikiPage records the open.' },
  'pages/route.ts': { exempt: 'creates a page and answers it through createPage, whose readWikiPage records the open.' },
  'documents/[id]/pages/[page]/picture/route.ts': { via: 'storedPagePicture' },
  'documents/upload-links/[id]/route.ts': { exempt: 'receives a file an agent or the file-drop view PUTs, and answers a browser’s preflight with headers alone; it hands out nothing.' },
  'bim/models/[modelId]/source/route.ts': { via: 'getModelSource' },
  'bim/models/[modelId]/shape/route.ts': { via: 'getModelShapePart' },
  'documents/zip/download/route.ts': {
    exempt: 'streams the ZIP the file service packs; each document in it is recorded as a download before the service is asked (zipEntryOf).',
  },
  'documents/[id]/thumbnail/route.ts': { exempt: 'a thumbnail, see OBJECT_READERS.thumbnailOf' },
  'documents/[id]/image/route.ts': { exempt: 'signed capability URL with no session, see OBJECT_READERS.originalImageOf and thumbnailOf' },
  'projects/[id]/bim/checks/export/route.ts': { exempt: 'a BCF file generated from rule checks; it holds no stored document.' },
  'platform/answer-feedback/export/route.ts': { exempt: 'platform feedback export for the platform owner; no tenant document.' },
  'platform/citation-health/export/route.ts': { exempt: 'platform citation statistics export; no tenant document.' },
  'platform/skills/[skillId]/export/route.ts': { exempt: 'a platform skill folder as a zip for the platform owner; no tenant document.' },
  'design-systems/[id]/route.ts': {
    exempt:
      'a file of a design system (compiled styles, an embeddable face), never a stored document; a save takes a logo, face or template out of one through storedDocument, which asks getAccessibleDocument and records the download, and answers no bytes of it.',
  },
  'design-systems/route.ts': {
    exempt:
      'answers the saved system’s name and revision; a logo, face or template it takes out of a stored document goes through storedDocument, which asks getAccessibleDocument and records the download.',
  },
  'design-systems/check/route.ts': {
    exempt:
      'answers the compiler’s verdict; a logo, face or template it takes out of a stored document goes through storedDocument, which asks getAccessibleDocument and records the download.',
  },
  'design-systems/preview/route.ts': {
    exempt:
      'answers a sample with invented content in the proposed look; a logo, face or template it takes out of a stored document goes through storedDocument, which asks getAccessibleDocument and records the download.',
  },
  'design-systems/import/route.ts': {
    exempt:
      'answers a proposed look; each stored document it reads goes through storedDocument, which asks getAccessibleDocument and records it as a download before the proposal leaves.',
  },
  'internal/design-system/route.ts': {
    exempt: 'a run’s design-system folder for the code runner, and a 304 to a cached revision; no stored document.',
  },
  'conversations/[id]/messages/[messageId]/export/route.ts': {
    exempt: 'renders one chat answer as a document; it is not a stored file, and the answer is the conversation’s own content.',
  },
  'documents/[id]/annotations/export/route.ts': {
    exempt: 'renders the document’s Anmerkungen and their threads as a Protokoll; none of the document’s bytes, and the audit event document.annotations.exported records it.',
  },
  'documents/[id]/drawings/pdf/route.ts': { via: 'exportPlanDrawings' },
  'documents/[id]/rooms/export/route.ts': {
    exempt: 'renders the rooms read on a plan as an Excel room list (numbers, names, areas, printed stamps); none of the document’s bytes, and the audit event document.rooms.exported records it.',
  },
  'projects/[id]/annotations/export/route.ts': {
    exempt: 'renders the open Anmerkungen of a project’s documents and their threads as one Protokoll; none of a document’s bytes, and the audit event project.annotations.exported records it.',
  },
  'documents/[id]/review/minutes/[minutesId]/bcf/route.ts': {
    exempt:
      'renders saved review minutes as a BCF archive: one markup.bcf per item, holding its title, kind, status, assignee, due date and decision as XML; no snapshot and none of the document’s bytes.',
  },
  'documents/[id]/annotations/[annotationId]/viewpoint/snapshot/route.ts': {
    exempt: 'the snapshot of a view someone set on a model, see OBJECT_READERS.snapshotBytes; none of the model file’s bytes.',
  },
  'documents/[id]/annotations/bcf/route.ts': {
    exempt:
      'renders a model’s annotations as a BCF archive: topics, comments, viewpoints by IFC GlobalId and their snapshots; none of the model file’s bytes, and the audit event document.annotations.bcf_exported records it.',
  },
  'guest/review/file/route.ts': {
    exempt:
      'a review guest’s PDF of the one sheet their link opens (ADR-0214), through streamPagesOf; the download log names members only, so it is not recorded there.',
  },
  'projects/[id]/server-files/save/route.ts': { via: 'saveToServer' },
  'projects/[id]/server-files/content/route.ts': { via: 'readServerFile' },
  'projects/[id]/server-files/browse/route.ts': { via: 'browseServer' },
  'search/office-server/route.ts': { exempt: 'finds files on the office’s server by name through browseServer, which lists names there and none of a file’s bytes.' },
  'projects/[id]/server-files/keep/route.ts': {
    exempt: 'files what lies on the office’s server into the project and answers names; keepHeld records each file as a download before it is filed.',
  },
  'projects/[id]/server-files/keep-plan/route.ts': {
    exempt: 'counts the files below a folder of the office’s server and their size; browseServer lists names there, none of a file’s bytes.',
  },
  'projects/[id]/server-files/keep-runs/route.ts': {
    exempt: 'lists the names below a folder for a job to copy and answers the run; the job files through keepHeld, which records each file as a download.',
  },
  'search/export/route.ts': {
    exempt: 'renders the documents a search finds as a Planliste (names, Plankopf facts, dates); none of a document’s bytes, and the audit event search.plan_list.exported records it.',
  },
  'conversations/[id]/live/route.ts': { exempt: 'server-sent events of a conversation.' },
  'stream/route.ts': { exempt: 'server-sent events.' },
  'realtime/route.ts': { exempt: 'server-sent events of the live channels (lib/realtime): presence, pointers and change hints; no file bytes.' },
  'health/route.ts': { exempt: 'the health probe; no files.' },
  'mcp/route.ts': {
    exempt:
      'the MCP server hands file bytes only by running the person-facing route that serves them (lib/agent-api/dispatch.ts calls its exported handler in-process), so the bytes pass through that route and its logged function, which records the hand-over as the person. What it reads on the office’s own server goes through browseServer and stageServerFile, which record it.',
  },
  'platform/mcp/route.ts': { exempt: 'the same MCP server for the platform’s own operators, see mcp/route.ts.' },
  'a2a/route.ts': {
    exempt:
      'the A2A server answers with JSON-RPC text: an ask, its answer text and the names of documents the agent filed, read through the ask routes as the person (lib/a2a/request-handler.ts); it never hands a file’s bytes.',
  },
  'file-server/invitation/[system]/route.ts': { exempt: 'hands out the published program for the office’s own server, or leads back to its page; none of an organization’s files.' },
  'v1/[...path]/route.ts': { exempt: 'proxy of the allowlisted JSON endpoints of the agent service (lib/proxy/v1-allowlist); no file bytes.' },
  'knowledge-base/documents/[fileName]/route.ts': { exempt: 'the platform’s shared knowledge base (norms), served from the agent service; not an organization’s document.' },
  'platform/knowledge/documents/[fileName]/route.ts': { exempt: 'the platform operator’s read of the same shared knowledge base, released or not; not an organization’s document.' },
  'internal/document-file/route.ts': {
    exempt:
      'agent service only: tells it where an object is; it fetches the object itself for a turn. An execute run copies those bytes into its working directory unlogged',
  },
  'internal/bim/source/route.ts': { exempt: 'agent service only: a presigned IFC for the model tool.' },
  'internal/document-versions/[versionId]/content/route.ts': { exempt: 'agent service only: opens a turn’s subject into its working directory.' },
}

describe('download log coverage: routes', () => {
  const calledAs = (name: string): string => name.slice(name.lastIndexOf('.') + 1).replace(/^(static )?([gs]et )?/, '')

  const seeds = new Set(
    Object.entries(OBJECT_READERS)
      .filter(([, disposition]) => 'logged' in disposition || ('servesPerson' in disposition && disposition.servesPerson))
      .map(([key]) => calledAs(key.split('::')[1]))
  )

  function reaching(functions: readonly TopLevelFunction[] = CALLERS): Set<string> {
    const names = new Set(seeds)
    const importedUnderItsOwnName = (name: string): boolean => name !== 'default'
    for (let grew = true; grew; ) {
      grew = false
      for (const fn of functions) {
        const name = calledAs(fn.name)
        if (/^app\/api\/.*route\.ts$/.test(fn.file) || names.has(name) || !importedUnderItsOwnName(name)) continue
        if ([...fn.identifiers].some((identifier) => identifier !== name && names.has(identifier))) {
          names.add(name)
          grew = true
        }
      }
    }
    return names
  }

  const RAW_RESPONSE_CONSTRUCTORS = new Set(['Response', 'NextResponse'])
  const RAW_BYTE_STREAMS = new Set(['streamKnowledgeBaseDocumentFor', 'streamKnowledgeBaseDocumentAsPlatform'])

  function handsRawResponse(source: ts.SourceFile): boolean {
    return (
      nodesOf(source, ts.isNewExpression).some(
        (node) => ts.isIdentifier(node.expression) && RAW_RESPONSE_CONSTRUCTORS.has(node.expression.text)
      ) || nodesOf(source, ts.isIdentifier).some((node) => RAW_BYTE_STREAMS.has(node.text))
    )
  }

  function detectedRoutes(): string[] {
    const names = reaching()
    return ROUTE_FILES.filter((file) => {
      const source = parseSource(file)
      return handsRawResponse(source) || nodesOf(source, ts.isIdentifier).some((node) => names.has(node.text))
    })
      .map(ROUTE_KEY)
      .sort()
  }

  it('follows a member by the name a caller writes for it, a getter and a static member too', () => {
    const names = reaching(
      functionsIn(
        'lib/example.ts',
        `
        export class Files {
          static async open(session, id) { return getDocumentDownload(session, id) }
          get original() { return getDocumentPreview(this.session, this.id) }
        }
        `
      )
    )
    expect(['open', 'original'].filter((name) => !names.has(name))).toEqual([])
  })

  it('does not follow a default export, which every importer calls something else', () => {
    const names = reaching(functionsIn('app/page.tsx', 'export default async function Page() { return getDocumentDownload(session, id) }\nexport default Page'))
    expect(names.has('default')).toBe(false)
  })

  it('finds the route surface', () => {
    expect(ROUTE_FILES.length).toBeGreaterThan(100)
  })

  it('lists every route that reaches a logged function, serves a thumbnail or image, or builds a raw Response', () => {
    const listed = new Set(Object.keys(ROUTES))
    const missing = detectedRoutes().filter((route) => !listed.has(route))
    expect(
      missing,
      'These routes can hand file bytes to a person and are not in ROUTES. Name the logged function they go ' +
        'through (`via`), or exempt them with the reason. When nearly every route is listed, an OBJECT_READERS entry ' +
        '(coverage.fixtures.ts) has `servesPerson` although no person-facing route hands out its bytes: remove the flag.'
    ).toEqual([])
  })

  it('the detection sees the routes that go through a logged function (it is not vacuous)', () => {
    const detected = new Set(detectedRoutes())
    const logged = Object.entries(ROUTES)
      .filter(([, disposition]) => 'via' in disposition)
      .map(([route]) => route)
    expect(logged.filter((route) => !detected.has(route))).toEqual([])
  })

  it('every listed route exists and names a function it really reaches', () => {
    for (const [route, disposition] of Object.entries(ROUTES)) {
      const file = join(process.cwd(), 'app', 'api', route)
      expect(existsSync(file), route).toBe(true)
      if ('via' in disposition) {
        expect(callsTo(parseSource(file), disposition.via), `${route} must call ${disposition.via}`).not.toHaveLength(0)
        const target = Object.entries(OBJECT_READERS).find(
          ([key, entry]) => key.endsWith(`::${disposition.via}`) && 'logged' in entry
        )
        expect(target, `${route} goes through ${disposition.via}, which must be a logged function`).toBeDefined()
      } else {
        expect(disposition.exempt.length, route).toBeGreaterThan(15)
      }
    }
  })
})
