'use client'

import type { JSX } from 'react'
import { useEffect, useState } from 'react'
import { notFound } from 'next/navigation'
import { FilePreviewDialog } from '@/features/documents/components/file-preview-dialog'
import type { FileItem } from '@/features/documents/components/project-file-workspace'
import type { BimModelHeaderView } from '@/features/bim/hooks/use-bim-model'
import type { BimModelSummary } from '@/lib/bim/types'
import type { CadSharedModelView } from '@/lib/cad/states/state-wire'
import { SAMPLE_IFC } from './sample-model'

const PROJECT_ID = 'proj-demo'

const FIXTURE: FileItem = {
  id: 'dev-model-1',
  filename: 'Wohnhaus-Grungasse-14_V3.ifc',
  displayName: null,
  fileSize: 148_900_000,
  contentType: 'application/octet-stream',
  status: 'completed',
  folderId: null,
  createdAt: '2026-08-04T08:30:00Z',
  errorMessage: null,
  summary:
    'IFC4-Modell des Wohnhauses Grungasse 14 (Bauteil A), exportiert aus ArchiCAD 27. ' +
    'Vier Geschoße über Erdgeschoß, 1 842 Bauteile, davon 214 Wände, 96 Türen und 41 Räume ' +
    'mit veröffentlichten Flächen. Der Assistent beantwortet Fragen zum Gebäude aus diesem Modell.',
  pageCount: null,
  chunkCount: 6,
  contentTypes: ['text'],
  tags: ['Einreichplanung'],
  topics: null,
  capture: null,
}

const SUMMARY: BimModelSummary = {
  schema: 'IFC4',
  header: {
    name: FIXTURE.filename,
    description: [],
    author: ['A. Muster'],
    organization: ['Musterbüro ZT GmbH'],
    preprocessorVersion: null,
    originatingSystem: 'ArchiCAD 27',
    timeStamp: '2026-08-04T08:30:00',
  },
  units: {
    length: { symbol: 'mm', siScale: 0.001 },
    area: { symbol: 'm²', siScale: 1 },
    volume: { symbol: 'm³', siScale: 1 },
  },
  projectName: 'Wohnhaus Grungasse 14',
  siteName: null,
  buildingNames: ['Bauteil A'],
  storeys: [
    { globalId: 'storey-ground', expressId: 25, name: 'Erdgeschoss', elevation: 0, elementCount: 921 },
    { globalId: 'storey-upper', expressId: 29, name: 'Obergeschoss mit Galerie und Terrasse', elevation: 3, elementCount: 921 },
  ],
  spatial: null,
  typeCounts: {},
  propertySetNames: [],
  quantitySetNames: [],
  materialNames: [],
  totals: { entities: 41_208, elements: 1842, spaces: 41, storeys: 5 },
  quantityTotals: { netFloorAreaM2: 1240.5, grossFloorAreaM2: null, netVolumeM3: null },
  health: null,
  parseMs: 4_180,
  fileSizeBytes: 148_900_000,
  truncatedAt: null,
}

const MODEL: BimModelHeaderView = {
  id: 'dev-bim-1',
  documentId: FIXTURE.id,
  projectId: PROJECT_ID,
  filename: FIXTURE.filename,
  displayName: null,
  status: 'ready',
  schemaVersion: 'IFC4',
  elementCount: SUMMARY.totals.elements,
  errorMessage: null,
  summary: SUMMARY,
  extractedAt: null,
  newerVersion: null,
  updatedAt: '2026-08-04T08:34:00Z',
}

const NEWER_COMES_AFTER_MS = 20_000
const FIRST_AT = new Date(Date.now() - 120_000).toISOString()
const NEWER_AT = new Date().toISOString()
const TALLER_WINDOWS_IFC = SAMPLE_IFC.replaceAll(',1200.0);', ',2000.0);')

/** `?scene=newer`: a newer version of the model comes while somebody looks at it. */
const FOLLOWED: BimModelHeaderView = {
  ...MODEL,
  extractedAt: FIRST_AT,
  filed: { version: 1, at: FIRST_AT, by: 'Anna Berger' },
  newerVersion: 'reading',
}
const NEWER: BimModelHeaderView = {
  ...FOLLOWED,
  extractedAt: NEWER_AT,
  filed: { version: 2, at: NEWER_AT, by: 'Anna Berger' },
  newerVersion: null,
}
const SHARED: CadSharedModelView = {
  id: 'dev-shared-1',
  name: 'Wohnhaus Grungasse 14',
  documentId: FIXTURE.id,
  sharing: 'on',
  newest: { at: NEWER_AT, by: 'Anna Berger', message: null },
  switchedOff: null,
  current: null,
  fileShowsNewest: true,
}

/** `?scene=paused`: copying the model was switched off after this version. */
const PAUSED: CadSharedModelView = {
  ...SHARED,
  sharing: 'paused',
  newest: { at: FIRST_AT, by: 'Anna Berger', message: null },
  switchedOff: { at: NEWER_AT, by: 'Anna Berger' },
}
const IN_CAPITALS: BimModelHeaderView = {
  ...FOLLOWED,
  newerVersion: null,
  summary: {
    ...SUMMARY,
    storeys: ['ERDGESCHOSS', 'OBERGESCHOSS', 'DACHGESCHOSS MIT TERRASSE'].map((name, index) => ({
      globalId: `storey-${index}`, expressId: 25 + index, name, elevation: index * 3, elementCount: 300,
    })),
  },
}
const COPIED_FILE: FileItem = {
  ...FIXTURE,
  filename: 'Wohnhaus-Grungasse-14_V3 2.ifc',
  versionState: 'published',
  versionCount: 3,
  modelCopy: { name: SHARED.name, at: FIRST_AT, by: 'Anna Berger', sharing: 'paused', switchedOff: PAUSED.switchedOff },
}

const scene = (): string | null => new URLSearchParams(window.location.search).get('scene')
const newerIsThere = (): boolean => performance.now() > NEWER_COMES_AFTER_MS
const listed = (): BimModelHeaderView =>
  scene() === 'paused' ? { ...IN_CAPITALS, filename: COPIED_FILE.filename } : scene() !== 'newer' ? MODEL : newerIsThere() ? NEWER : FOLLOWED

if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') {
  const w = window as unknown as { __filePreviewModelShim?: boolean }
  if (!w.__filePreviewModelShim) {
    w.__filePreviewModelShim = true
    const real = window.fetch.bind(window)
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url.includes(`/api/projects/${PROJECT_ID}/bim/models`)) {
        return Response.json({ models: [listed()] })
      }
      if (scene() && url.includes(`/api/projects/${PROJECT_ID}/cad`)) {
        return Response.json([scene() === 'paused' ? PAUSED : SHARED])
      }
      if (url.includes(`/api/documents/${FIXTURE.id}/model`)) {
        return Response.json({ model: { ...MODEL, projectId: null } })
      }
      if (/\/api\/bim\/models\/dev-bim-1\/query$/.test(url)) {
        return Response.json({ elements: [], total: 0 })
      }
      if (/\/api\/bim\/models\/dev-bim-1\/source$/.test(url)) {
        return Response.json({ url: URL.createObjectURL(new Blob([listed() === NEWER ? TALLER_WINDOWS_IFC : SAMPLE_IFC])) })
      }
      return real(input, init)
    }
  }
}

export default function FilePreviewModelDevPage(): JSX.Element {
  if (process.env.NODE_ENV !== 'development') {
    notFound()
  }

  const [officeShelf, setOfficeShelf] = useState(false)
  const [file, setFile] = useState(FIXTURE)
  useEffect(() => {
    if (scene() === 'paused') setFile(COPIED_FILE)
    setOfficeShelf(new URLSearchParams(window.location.search).get('shelf') === 'office_shelf')
  }, [])

  return officeShelf ? (
    <FilePreviewDialog file={FIXTURE} scope="officeShelf" canManage onClose={() => {}} />
  ) : (
    <FilePreviewDialog
      file={file}
      projectId={PROJECT_ID}
      projectName="Wohnbau Nord — Linz"
      canManage
      onClose={() => {}}
    />
  )
}
