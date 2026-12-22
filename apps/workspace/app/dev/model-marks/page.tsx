'use client'

import type { JSX } from 'react'
import { SAMPLE_IFC } from '../file-preview-model/sample-model'
import { AGENT_KIND } from '@/lib/agent-kind'
import { Suspense, useEffect, useMemo } from 'react'
import { I18nProvider } from '@/i18n'
import { PersonInks } from '@/components/ui/person-inks'
import { FilePreviewDialog } from '@/features/documents/components/file-preview-dialog'
import { CadClientProvider, CadOfficeProvider, NO_OFFICE } from '@/features/cad'
import { fakeCadClient, isSceneName, model as openModel, sceneNamed } from '../_fixtures/cad'
import type { FileItem } from '@/features/documents/components/project-file-workspace'
import type { BimModelHeaderView } from '@/features/bim/hooks/use-bim-model'
import type { BimViewerElement } from '@/features/bim/lib/model-index'
import type { AnnotationReplyView, AnnotationView } from '@/lib/annotations/types'
import { frameBox } from '@/lib/annotations/view-frame'
import type { ViewpointInput, ViewpointView } from '@/lib/annotations/viewpoint-wire'
import {
  ANNA,
  INKS,
  JAKOB,
  LENA,
  ME,
  NAMES,
  base,
  minutesAgo,
  reply,
} from '../annotations/fixtures'

const PROJECT_ID = 'dev-project'
const DOCUMENT_ID = 'dev-model-doc'
const BUILDING = '/dev/model-marks/building'

const MODEL: BimModelHeaderView = {
  id: 'dev-model',
  documentId: DOCUMENT_ID,
  projectId: PROJECT_ID,
  filename: 'sample-building_V2.ifc',
  displayName: null,
  status: 'ready',
  schemaVersion: 'IFC4',
  elementCount: 15,
  errorMessage: null,
  summary: null,
  updatedAt: '2026-12-01T09:30:00.000Z',
  filed: { version: 2, at: minutesAgo(35), by: ANNA.name },
}

const FILE: FileItem = {
  id: DOCUMENT_ID,
  filename: MODEL.filename,
  displayName: null,
  fileSize: null,
  contentType: 'application/octet-stream',
  status: 'completed',
  folderId: null,
  createdAt: MODEL.updatedAt,
  errorMessage: null,
  summary: null,
  pageCount: null,
  chunkCount: null,
  contentTypes: null,
  tags: null,
  topics: null,
  capture: null,
}

const wallTagged = (tag: string): string => {
  const line = SAMPLE_IFC.split('\n').find((entry) => entry.includes('IFCWALL(') && entry.includes(`'${tag}'`))
  const found = line ? /IFCWALL\('([^']+)'/.exec(line) : null
  if (!found) throw new Error(`the sample model has no wall ${tag}`)
  return found[1]
}
const UPPER_SOUTH_WALL = wallTagged('W-07')
const EAST_WALL = wallTagged('W-03')
const NORTH_WALL = wallTagged('W-01')
const NORTH_WALL_BOX = { min: { x: -4, y: 2.7, z: 0 }, max: { x: 4, y: 3, z: 3 } }
const GONE = ['0MissingElement0000001', '0MissingElement0000002']

const params =
  typeof window === 'undefined'
    ? new URLSearchParams()
    : new URLSearchParams(window.location.search)
const READ_ONLY = params.has('readonly')
const NEWER: BimModelHeaderView = { ...MODEL, filed: { version: 3, at: minutesAgo(2), by: JAKOB.name } }
let newerAsked = false

const onView = {
  ...base,
  documentId: DOCUMENT_ID,
  anchor: 'view' as const,
  sourceTopicGuid: null,
  page: 1,
  shape: 'point' as const,
  canEdit: !READ_ONLY,
  canDelete: !READ_ONLY,
}

const summary = (id: string, hasSnapshot: boolean, selectionCount: number, hasSection = false) => ({
  id: `vp-${id}`,
  versionId: null,
  selectionCount,
  hasSection,
  hasSnapshot,
})

const SEEDED: AnnotationView[] = [
  {
    ...onView,
    id: 'mark-1',
    number: 1,
    kind: 'defect',
    title: 'Lintel over the upper window missing',
    body: 'The opening in the upper south wall has no lintel in the model. Please add it before the structural check.',
    x: 0.42,
    y: 0.38,
    createdBy: ANNA.userId,
    createdByName: ANNA.name,
    createdAt: minutesAgo(60 * 26),
    assigneeUserId: JAKOB.userId,
    assigneeName: JAKOB.name,
    dueOn: '2026-12-12',
    replies: [reply('mark-1', JAKOB, 90, 'Seen it, I will add it with the next revision.')],
    viewpoint: summary('mark-1', true, 3),
  },
  {
    ...onView,
    id: 'mark-2',
    number: 2,
    kind: 'question',
    title: null,
    body: 'Is the east wall load-bearing, or can the opening be widened to 1.40 m?',
    x: 0.66,
    y: 0.52,
    createdBy: ME.userId,
    createdByName: ME.name,
    createdAt: minutesAgo(200),
    replies: [],
    viewpoint: summary('mark-2', false, 1, true),
  },
  {
    ...onView,
    id: 'mark-3',
    number: 3,
    kind: 'hint',
    title: 'Slab thickness',
    body: 'Slab thickness on the upper floor matches the structural drawing.',
    x: 0.5,
    y: 0.5,
    status: 'resolved',
    createdBy: LENA.userId,
    createdByName: LENA.name,
    closedBy: ME.userId,
    closedByName: ME.name,
    closedAt: minutesAgo(30),
    viewpoint: summary('mark-3', false, 0),
  },
  {
    ...onView,
    id: 'mark-4',
    number: 4,
    kind: 'defect',
    title: 'Duct crosses the east wall',
    body: 'The supply duct runs through the east wall without an opening.',
    x: 0.7,
    y: 0.45,
    createdBy: ME.userId,
    createdByName: ME.name,
    createdAt: minutesAgo(15),
    sourceTopicGuid: '3f2504e0-4f89-11d3-9a0c-0305e82c3301',
    imported: {
      author: 'm.berger@hvac-partner.example',
      date: minutesAgo(60 * 24 * 3),
      words: [
        { key: 'type', value: 'Clash' },
        { key: 'assignee', value: 'm.berger@hvac-partner.example' },
      ],
    },
    replies: [
      {
        ...reply('mark-4', ME, 15, 'Opening requested from the structural engineer.'),
        imported: { author: 'm.berger@hvac-partner.example', date: minutesAgo(60 * 24 * 2) },
      },
    ],
    viewpoint: summary('mark-4', false, 1),
  },
  {
    ...onView,
    id: 'mark-5',
    number: 5,
    kind: 'question',
    title: null,
    body: 'The north wall has no window opening on the ground floor. Is that intended?',
    x: 0.5,
    y: 0.5,
    status: 'proposed',
    authorKind: AGENT_KIND,
    createdBy: ME.userId,
    createdByName: ME.name,
    createdAt: minutesAgo(2),
    replies: [],
    viewpoint: summary('mark-5', false, 1),
  },
]

const CAMERA: ViewpointView['camera'] = {
  type: 'perspective',
  position: { x: 4, y: -13, z: 8 },
  direction: { x: -0.33, y: 0.86, z: -0.39 },
  up: { x: -0.14, y: 0.37, z: 0.92 },
  fieldOfView: 45,
  aspectRatio: 1.6,
}

const PLAN: ViewpointView['camera'] = {
  type: 'orthographic',
  position: { x: 0, y: 0, z: 20 },
  direction: { x: 0, y: 0, z: -1 },
  up: { x: 0, y: 1, z: 0 },
  viewToWorldScale: 12,
  aspectRatio: 1.6,
}

const VIEWS: Record<string, Omit<ViewpointView, 'annotationId'>> = {
  'mark-1': {
    id: 'vp-mark-1',
    versionId: null,
    origin: 'captured',
    camera: CAMERA,
    clippingPlanes: [],
    components: {
      selection: [UPPER_SOUTH_WALL, ...GONE],
      defaultVisibility: true,
      exceptions: [],
      coloring: [],
    },
    pin: { point: { x: -0.6, y: -3, z: 5.3 }, globalId: UPPER_SOUTH_WALL },
    hasSnapshot: true,
    createdAt: minutesAgo(60 * 26),
  },
  'mark-2': {
    id: 'vp-mark-2',
    versionId: null,
    origin: 'captured',
    camera: PLAN,
    clippingPlanes: [{ location: { x: 0, y: 0, z: 1.2 }, direction: { x: 0, y: 0, z: 1 } }],
    components: { selection: [EAST_WALL], defaultVisibility: true, exceptions: [], coloring: [] },
    pin: null,
    hasSnapshot: false,
    createdAt: minutesAgo(200),
  },
  'mark-3': {
    id: 'vp-mark-3',
    versionId: null,
    origin: 'captured',
    camera: CAMERA,
    clippingPlanes: [],
    components: { selection: [], defaultVisibility: true, exceptions: [], coloring: [] },
    pin: null,
    hasSnapshot: false,
    createdAt: minutesAgo(60 * 30),
  },
  'mark-5': {
    id: 'vp-mark-5',
    versionId: null,
    origin: 'captured',
    camera: frameBox(NORTH_WALL_BOX),
    clippingPlanes: [],
    components: { selection: [NORTH_WALL], defaultVisibility: true, exceptions: [], coloring: [] },
    pin: null,
    hasSnapshot: false,
    createdAt: minutesAgo(2),
  },
  'mark-4': {
    id: 'vp-mark-4',
    versionId: null,
    origin: 'imported',
    camera: CAMERA,
    clippingPlanes: [],
    components: { selection: [EAST_WALL], defaultVisibility: true, exceptions: [], coloring: [] },
    pin: null,
    hasSnapshot: false,
    createdAt: minutesAgo(15),
  },
}

const SNAPSHOT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="750" viewBox="0 0 1200 750">
<rect width="1200" height="750" fill="#eef1f4"/><polygon points="200,520 600,640 1000,520 600,400" fill="#cfd6dd"/>
<polygon points="200,520 200,300 600,180 600,400" fill="#b4bec8"/><polygon points="600,400 600,180 1000,300 1000,520" fill="#9aa6b2"/>
<rect x="420" y="250" width="110" height="80" fill="#e8f0f7" stroke="#6b7785"/></svg>`

function parseElements(ifc: string): BimViewerElement[] {
  const elements: BimViewerElement[] = []
  for (const match of ifc.matchAll(
    /#(\d+)=IFC(WALL|SLAB|WINDOW|DOOR|SPACE)\('([^']{22})',#\d+,'([^']*)'/g
  )) {
    const [, id, type, globalId, name] = match
    elements.push({
      globalId: globalId ?? '',
      expressId: Number(id),
      ifcType: `Ifc${(type ?? '').charAt(0)}${(type ?? '').slice(1).toLowerCase()}`,
      name: name ?? null,
      storeyName: null,
    })
  }
  return elements
}

if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') {
  const w = window as unknown as { __modelMarksShim?: boolean }
  if (!w.__modelMarksShim) {
    w.__modelMarksShim = true
    let marks: AnnotationView[] = params.has('empty') ? [] : [...SEEDED]
    const pictures = new Map<string, Blob>()
    const views = new Map<string, ViewpointView>(
      Object.entries(VIEWS).map(([id, view]) => [id, { ...view, annotationId: id }])
    )
    let elements: Promise<BimViewerElement[]> | null = null
    const real = window.fetch.bind(window)
    const json = (value: unknown, status = 200) => Response.json(value, { status })
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const path = url.split('?')[0] ?? url
      const method = (init?.method ?? 'GET').toUpperCase()
      const body = () => JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      const annotations = `/api/documents/${DOCUMENT_ID}/annotations`
      if (url.includes('/query')) {
        const op = body().op
        if (op === 'elements') {
          elements ??= real(BUILDING)
            .then((response) => response.text())
            .then(parseElements)
          const list = await elements
          return json({ elements: list, total: list.length })
        }
        return json({ element: null }, 404)
      }
      if (url.includes('/source')) return json({ url: BUILDING })
      if (url.includes('/bim/models')) {
        if (!params.has('newer')) return json({ models: [MODEL] })
        const full = url.includes('detail=full')
        const answer = !full || newerAsked ? NEWER : MODEL
        newerAsked ||= !full
        return json({ models: [answer] })
      }
      if (url.includes('/profile')) return json({ facts: {} })
      if (path.endsWith('/api/realtime/send')) return new Response(null, { status: 204 })
      if (url.includes('/api/inbox/unread-anchors')) return json({ anchorIds: [] })
      if (path.endsWith('/api/inbox/read')) return json({ affected: 0, pending: 0 })
      if (/\/api\/assignments\/document\/.+\/candidates/.test(url)) {
        return json({
          candidates: [ANNA, JAKOB, LENA].map((person) => ({
            userId: person.userId,
            name: person.name,
            email: null,
            profilePictureUrl: null,
          })),
        })
      }
      if (path === `${annotations}/bcf`) {
        if (method === 'POST') {
          return json({
            importId: 'import-1',
            version: '2.1',
            otherModel: true,
            topics: [
              { guid: 'a', outcome: 'created', annotationId: 'mark-4', number: 4, notes: [{ key: 'type', value: 'Clash' }, { key: 'assignee', value: 'm.berger@hvac-partner.example' }, { key: 'missing', count: 2 }] },
              { guid: 'b', outcome: 'updated', annotationId: 'mark-1', number: 1, replies: 1, views: 0, status: null, notes: [{ key: 'statusKept', value: 'Open' }] },
              { guid: 'c', outcome: 'unchanged', annotationId: 'mark-2', number: 2, notes: [] },
              { guid: 'd', outcome: 'skipped', reason: 'no_view', notes: [] },
            ],
            counts: { created: 1, updated: 1, unchanged: 1, skipped: 1, failed: 0 },
          })
        }
        return new Response(new Uint8Array([0x50, 0x4b, 0x05, 0x06, ...new Array<number>(18).fill(0)]), {
          headers: {
            'content-type': 'application/octet-stream',
            'content-disposition': 'attachment; filename="building-annotations.bcfzip"',
          },
        })
      }
      if (path === annotations) {
        if (method === 'POST') {
          const input = body() as Pick<
            AnnotationView,
            'kind' | 'body' | 'title' | 'x' | 'y' | 'assigneeUserId' | 'dueOn'
          > & { viewpoint: ViewpointInput }
          const number = marks.reduce((most, mark) => Math.max(most, mark.number), 0) + 1
          const id = `mark-${number}`
          const selection = input.viewpoint.components?.selection ?? []
          const created: AnnotationView = {
            ...onView,
            id,
            number,
            kind: input.kind,
            title: input.title ?? null,
            body: input.body.trim(),
            x: input.x,
            y: input.y,
            assigneeUserId: input.assigneeUserId ?? null,
            assigneeName: input.assigneeUserId ? (NAMES[input.assigneeUserId] ?? null) : null,
            dueOn: input.dueOn ?? null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            viewpoint: summary(
              id,
              false,
              selection.length,
              (input.viewpoint.clippingPlanes ?? []).length > 0
            ),
          }
          views.set(id, {
            id: `vp-${id}`,
            annotationId: id,
            versionId: null,
            origin: 'captured',
            camera: input.viewpoint.camera ?? null,
            clippingPlanes: input.viewpoint.clippingPlanes ?? [],
            components: {
              selection,
              defaultVisibility: input.viewpoint.components?.defaultVisibility ?? true,
              exceptions: input.viewpoint.components?.exceptions ?? [],
              coloring: [],
            },
            pin: input.viewpoint.pin ?? null,
            hasSnapshot: false,
            createdAt: new Date().toISOString(),
          })
          marks = [...marks, created]
          return json({ annotation: created }, 201)
        }
        return json({ annotations: marks, canAnnotate: !READ_ONLY })
      }
      const snapshot = new RegExp(`${annotations}/([^/]+)/viewpoint/snapshot$`).exec(path)
      if (snapshot) {
        const id = snapshot[1] ?? ''
        if (method === 'PUT') {
          const file = (init?.body as FormData).get('file')
          if (file instanceof Blob) pictures.set(id, file)
          marks = marks.map((mark) =>
            mark.id === id && mark.viewpoint
              ? { ...mark, viewpoint: { ...mark.viewpoint, hasSnapshot: true } }
              : mark
          )
          const view = views.get(id)
          return view
            ? json({ viewpoint: { ...view, hasSnapshot: true } })
            : json({ error: 'Not found' }, 404)
        }
        const picture = pictures.get(id)
        if (picture) return new Response(picture, { headers: { 'content-type': picture.type } })
        return new Response(SNAPSHOT_SVG, { headers: { 'content-type': 'image/svg+xml' } })
      }
      const viewpoint = new RegExp(`${annotations}/([^/]+)/viewpoint$`).exec(path)
      if (viewpoint) {
        const view = views.get(viewpoint[1] ?? '')
        return view
          ? json({ viewpoint: view })
          : json({ error: 'Not found', code: 'NOT_FOUND' }, 404)
      }
      const replies = new RegExp(`${annotations}/([^/]+)/replies$`).exec(path)
      if (replies && method === 'POST') {
        const current = marks.find((mark) => mark.id === replies[1])
        if (!current) return json({ error: 'Not found' }, 404)
        const input = body()
        const added: AnnotationReplyView = {
          ...reply(current.id, ME, 0, String(input.body).trim()),
          id: `${current.id}-posted-${Date.now()}`,
        }
        const next = {
          ...current,
          replies: [...current.replies, added],
          updatedAt: new Date().toISOString(),
        }
        marks = marks.map((mark) => (mark.id === next.id ? next : mark))
        return json({ annotation: next, replyId: added.id, wake: 'none' }, 201)
      }
      const one = new RegExp(`${annotations}/([^/]+)$`).exec(path)
      if (one && method === 'PATCH') {
        const current = marks.find((mark) => mark.id === one[1])
        if (!current) return json({ error: 'Not found' }, 404)
        const change = body() as Partial<AnnotationView>
        const status = change.status ?? current.status
        const closing =
          status !== current.status && (status === 'resolved' || status === 'dismissed')
        const next: AnnotationView = {
          ...current,
          ...change,
          status,
          ...(change.assigneeUserId !== undefined
            ? {
                assigneeName: change.assigneeUserId ? (NAMES[change.assigneeUserId] ?? null) : null,
              }
            : {}),
          ...(closing
            ? { closedBy: ME.userId, closedByName: ME.name, closedAt: new Date().toISOString() }
            : {}),
          ...(status === 'open' ? { closedBy: null, closedByName: null, closedAt: null } : {}),
          updatedAt: new Date().toISOString(),
        }
        marks = marks.map((mark) => (mark.id === next.id ? next : mark))
        return json({ annotation: next })
      }
      if (url.startsWith('/api/')) return json({ error: 'Not faked in this preview' }, 404)
      return real(input, init)
    }
  }
}

/** A model in the one view with annotations on a real IFC fixture, the API faked: `?mark=mark-1`, `?empty=1`, `?readonly=1`,
 *  `?newer=1` once a newer state was filed, `?cad=<scene>` with the model open in the CAD program, `?locale=de`. */
function useSnapshotStandIn(): void {
  useEffect(() => {
    const picture = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(SNAPSHOT_SVG)}`
    const swap = () => {
      for (const image of document.querySelectorAll<HTMLImageElement>(
        'img[src*="/viewpoint/snapshot"]'
      ))
        image.src = picture
    }
    swap()
    const observer = new MutationObserver(swap)
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['src'],
    })
    return () => observer.disconnect()
  }, [])
}

export default function ModelMarksDevPage(): JSX.Element {
  useSnapshotStandIn()
  const name = params.get('cad')
  const scene = isSceneName(name) ? sceneNamed(name) : null
  const client = useMemo(
    () =>
      fakeCadClient({
        connection: { installers: [], devices: [], models: scene ? [openModel({ linkedProjectId: PROJECT_ID })] : [] },
        show: params.has('missing') ? 'missing' : undefined,
      }),
    [scene]
  )
  return (
    <I18nProvider initialLocale={params.get('locale') === 'de' ? 'de' : 'en'} fixedLocale>
      <PersonInks inks={INKS} />
      <CadClientProvider value={client}>
        <CadOfficeProvider value={scene && NO_OFFICE}>
          <Suspense fallback={null}>
            <FilePreviewDialog file={FILE} projectId={PROJECT_ID} canManage canCollaborate={!READ_ONLY} onClose={() => {}} />
          </Suspense>
        </CadOfficeProvider>
      </CadClientProvider>
    </I18nProvider>
  )
}
