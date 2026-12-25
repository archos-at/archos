'use client'

import type { JSX } from 'react'
import { useSyncExternalStore } from 'react'
import { notFound } from 'next/navigation'
import { FilePreviewDialog } from '@/features/documents/components/file-preview-dialog'
import type { FileItem } from '@/features/documents/components/project-file-workspace'
import type { BimModelHeaderView } from '@/features/bim/hooks/use-bim-model'
import { BIM_RULES, runBimRules, type BimCheckConfirmation } from '@/lib/bim/rules'
import { BUILDING_ELEMENTS, BUILDING_IFC, STOREYS } from './sample-building'
import { notesAnswer } from './sample-notes'

const PROJECT_ID = 'proj-model-check'
const MODEL_ID = 'dev-model-check'
const MILLIMETRE = 0.001
const FILENAME = 'Buerohaus-Lindengasse_V4.ifc'

const FILE: FileItem = {
  id: 'dev-model-check-file',
  filename: FILENAME,
  displayName: null,
  fileSize: 48_900_000,
  contentType: 'application/octet-stream',
  status: 'completed',
  folderId: null,
  createdAt: '2026-08-04T08:30:00Z',
  errorMessage: null,
  summary: null,
  pageCount: null,
  chunkCount: 6,
  contentTypes: ['text'],
  tags: [],
  topics: null,
  capture: null,
}

const storeys = STOREYS.map(({ name, elevation }, index) => ({
  globalId: `storey-${index}`,
  expressId: index,
  name,
  elevation,
  elementCount: BUILDING_ELEMENTS.filter((element) => element.storeyName === name).length,
}))

const MODEL: BimModelHeaderView = {
  id: MODEL_ID,
  documentId: FILE.id,
  projectId: PROJECT_ID,
  filename: FILENAME,
  displayName: null,
  status: 'ready',
  schemaVersion: 'IFC4',
  elementCount: BUILDING_ELEMENTS.length,
  errorMessage: null,
  extractedAt: null,
  newerVersion: null,
  summary: {
    schema: 'IFC4',
    header: { name: FILENAME, description: [], author: [], organization: [], preprocessorVersion: null, originatingSystem: null, timeStamp: null },
    units: {
      length: { symbol: 'mm', siScale: MILLIMETRE },
      area: { symbol: 'm²', siScale: 1 },
      volume: { symbol: 'm³', siScale: 1 },
    },
    projectName: 'Bürohaus Lindengasse',
    siteName: null,
    buildingNames: ['Bürohaus'],
    storeys,
    spatial: null,
    typeCounts: {},
    propertySetNames: [],
    quantitySetNames: [],
    materialNames: [],
    totals: { entities: 2_000, elements: BUILDING_ELEMENTS.length, spaces: 8, storeys: 2 },
    quantityTotals: { netFloorAreaM2: null, grossFloorAreaM2: null, netVolumeM3: null },
    health: null,
    parseMs: 400,
    fileSizeBytes: 48_900_000,
    truncatedAt: null,
  },
  arrivedAt: '2026-08-04T08:34:00Z',
}

let confirmations: BimCheckConfirmation[] = []

interface ModelQuery {
  op: string
  globalId?: string
  buildingClass?: number
  mainUse?: string
}

function answer(query: ModelQuery): unknown {
  if (query.op === 'elements') return { elements: BUILDING_ELEMENTS, total: BUILDING_ELEMENTS.length }
  if (query.op === 'element') return { element: BUILDING_ELEMENTS.find((element) => element.globalId === query.globalId) ?? null }
  if (query.op !== 'compliance') return {}
  return {
    compliance: runBimRules(BUILDING_ELEMENTS, {
      bases: Object.fromEntries(BIM_RULES.map((rule) => [rule.id, { kind: 'verdict' as const }])),
      buildingClass: query.buildingClass ?? null,
      mainUse: query.mainUse ?? null,
      storeys: STOREYS.map(({ name, elevation }) => ({ name, elevation })),
      lengthScale: MILLIMETRE,
    }),
  }
}

async function confirmationsAnswer(init?: RequestInit): Promise<Response> {
  const body = init?.body ? (JSON.parse(String(init.body)) as { ruleId: string; modelId: string; note?: string | null }) : null
  if (body) confirmations = confirmations.filter((held) => held.ruleId !== body.ruleId)
  if (body && init?.method === 'POST') {
    confirmations = [
      ...confirmations,
      { ruleId: body.ruleId, modelId: body.modelId, note: body.note ?? null, confirmedByName: 'A. Muster', confirmedAt: '2026-08-04T10:00:00Z' } as BimCheckConfirmation,
    ]
  }
  return Response.json({ confirmations })
}

if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') {
  const shimmed = window as unknown as { __modelCheckShim?: boolean }
  if (!shimmed.__modelCheckShim) {
    shimmed.__modelCheckShim = true
    const real = window.fetch.bind(window)
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url.endsWith(`/api/bim/models/${MODEL_ID}/query`)) return Response.json(answer(JSON.parse(String(init?.body))))
      if (url.endsWith(`/api/bim/models/${MODEL_ID}/source`)) return Response.json({ url: URL.createObjectURL(new Blob([BUILDING_IFC])) })
      if (url.includes(`/api/projects/${PROJECT_ID}/bim/models`)) return Response.json({ models: [MODEL] })
      if (url.includes(`/api/projects/${PROJECT_ID}/bim/checks`)) return confirmationsAnswer(init)
      if (url.includes(`/api/projects/${PROJECT_ID}/profile`)) {
        return Response.json({ facts: { building_class: { value: 'GK 3' }, main_use: { value: 'office' } } })
      }
      if (url.includes(`/api/documents/${FILE.id}/annotations`)) return notesAnswer(FILE.id, url, init)
      return real(input, init)
    }
  }
}

const subscribeNever = () => () => {}

export default function ModelCheckDevPage(): JSX.Element | null {
  if (process.env.NODE_ENV !== 'development') notFound()
  const mounted = useSyncExternalStore(subscribeNever, () => true, () => false)
  if (!mounted) return null
  return <FilePreviewDialog file={FILE} projectId={PROJECT_ID} projectName="Bürohaus Lindengasse" canManage onClose={() => {}} />
}
