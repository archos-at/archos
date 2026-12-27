import { useState } from 'react'
import type { FolderNavigation } from '@/features/documents/components/file-browser-pane'
import type { FileItem, FolderItem } from '@/features/documents/components/project-file-workspace'
import type { PageOpening } from '@/lib/pages/opening-wire'
import { documentSearchAnswer, fileSearchHit } from '@/test-utils/search-answers'

export function makeFile(id: string, filename: string, summary: string, extra: Record<string, unknown> = {}): FileItem {
  return {
    id,
    filename,
    displayName: null,
    fileSize: 2_400_000,
    contentType: 'application/pdf',
    status: 'completed',
    folderId: null,
    createdAt: '2026-06-14T09:00:00Z',
    errorMessage: null,
    summary,
    pageCount: 24,
    chunkCount: 48,
    contentTypes: ['text', 'table'],
    tags: null,
    topics: null,
    capture: null,
    ...extra,
  }
}

export const FILES: FileItem[] = [
  makeFile('p1', 'Brandschutzkonzept_Wohnbau-Nord.pdf', 'Brandschutzkonzept für den Wohnbau Nord (GK 4).', {
    fileSize: 3_800_000,
    folderId: 'f-brand',
  }),
  makeFile('p2', 'Fluchtwegplan_EG-2OG.pdf', 'Fluchtwegplan für Erdgeschoss bis 2. Obergeschoss.', {
    fileSize: 1_200_000,
    folderId: 'f-brand-plan',
  }),
  makeFile('p3', 'Grundriss_Regelgeschoss.dwg', 'CAD-Grundriss des Regelgeschosses.', {
    contentType: 'application/acad',
    fileSize: 5_600_000,
  }),
  makeFile('p4', 'Fassadenschnitt_Nord.png', 'Fassadenschnitt der Nordseite mit Fluchtbalkon.', {
    contentType: 'image/png',
    fileSize: 4_100_000,
  }),
  makeFile('p5', 'Statik_Positionsplan.pdf', 'Positionsplan der Tragstruktur mit Lastannahmen.', {
    fileSize: 2_900_000,
    folderId: 'f-statik',
    marks: { open: 1, proposed: 0, forYou: 0 },
  }),
  makeFile('p10', 'Einreichplan_Grundriss_EG_Index-C.pdf', 'Einreichplan Grundriss Erdgeschoss, Index C.', {
    fileSize: 1_900_000,
    marks: { open: 4, proposed: 3, forYou: 2 },
  }),
  makeFile('p6', 'Energieausweis.pdf', 'Energieausweis mit Heizwärmebedarf und Effizienzklasse.', {
    status: 'processing',
    fileSize: 900_000,
  }),
  makeFile('p7', 'Baustellenfoto_Rohbau.jpg', 'Baustellenfoto des Rohbaus, Nordfassade.', {
    contentType: 'image/jpeg',
    fileSize: 5_300_000,
  }),
  makeFile('p8', 'Projektplan_Sanierung.md', 'Ablauf der Sanierung in Phasen, mit offenen Punkten je Gewerk.', {
    contentType: 'text/markdown',
    authoredBy: 'user',
    fileSize: 31_000,
    pageCount: null,
    contentTypes: ['text'],
  }),
  makeFile('p9', 'Zeitplan_Gewerke.csv', 'Gewerke mit Start- und Endterminen je Bauabschnitt.', {
    contentType: 'text/csv',
    fileSize: 18_000,
    pageCount: null,
    contentTypes: ['table'],
  }),
]

const PLAN_OPENING: PageOpening = [
  { kind: 'callout', tone: 'warning', icon: null, blocks: [{ kind: 'text', runs: [{ text: 'Der ' }, { text: 'Fluchtweg im Hof', look: 'strong' }, { text: ' ist noch nicht freigegeben.' }] }] },
  { kind: 'heading', level: 2, runs: [{ text: 'Phase 1' }] },
  { kind: 'item', mark: 'done', depth: 0, runs: [{ text: 'Bestand aufnehmen' }] },
  { kind: 'item', mark: 'open', depth: 0, runs: [{ text: 'Dach abdichten' }] },
  { kind: 'table', rows: [['Gewerk', 'Beginn'], ['Zimmerer', 'März']] },
]

export const PAGE_THUMBNAIL =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260">
       <rect width="400" height="260" fill="#ffffff"/>
       <g fill="none" stroke="#1f2937" stroke-width="2">
         <path d="M40 220h320"/>
         <path d="M110 220V80l90-46 90 46v140"/>
         <path d="M110 174h180M110 128h180M110 80h180"/>
         <rect x="140" y="182" width="34" height="38"/>
         <rect x="226" y="182" width="34" height="38"/>
       </g>
       <g fill="none" stroke="#9ca3af" stroke-width="1.5">
         <path d="M40 226l10-10M64 226l10-10M88 226l10-10M302 226l10-10M326 226l10-10M350 226l10-10"/>
         <circle cx="62" cy="118" r="18"/><path d="M62 136v34"/>
         <circle cx="344" cy="130" r="14"/><path d="M344 144v26"/>
       </g>
     </svg>`
  )

const LETTER_LINES = [118, 128, 138, 148, 166, 176, 186, 196, 206, 224, 234]
  .map((y, index) => `<path d="M34 ${y}h${index % 4 === 3 ? 96 : 132}"/>`)
  .join('')

export const LETTER_THUMBNAIL =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 283">
       <rect width="200" height="283" fill="#ffffff"/>
       <g fill="#1f2937"><rect x="34" y="28" width="58" height="7"/><rect x="34" y="40" width="40" height="4" fill="#6b7280"/></g>
       <g fill="none" stroke="#9ca3af" stroke-width="2"><path d="M34 70h64M34 78h52M34 86h58"/><path d="M128 70h38"/></g>
       <rect x="34" y="100" width="96" height="5" fill="#1f2937"/>
       <g fill="none" stroke="#c4c7cc" stroke-width="2.4">${LETTER_LINES}</g>
       <g fill="none" stroke="#6b7280" stroke-width="1.6"><path d="M34 258c8-10 14 6 22-4s12 2 20-6"/></g>
     </svg>`
  )

export const UPLOADING_FILES: FileItem[] = [
  makeFile('u1', '240119_PerspektivischerSchnitt_Bauteil-A.pdf', '', {
    status: 'processing',
    summary: null,
    fileSize: 2_400_000,
  }),
  makeFile('u2', 'Baubeschreibung_Einreichung.pdf', '', {
    status: 'pending',
    inFlight: { stage: 'queued' },
    summary: null,
    fileSize: 1_700_000,
  }),
  makeFile('u3', 'Lageplan_Bestand.pdf', 'Lageplan des Bestands mit Grundstücksgrenzen und Zufahrt.', {
    fileSize: 3_100_000,
  }),
  makeFile('u4', 'Bauphysik_Nachweis.pdf', 'Bauphysikalischer Nachweis für die Außenbauteile.', {
    fileSize: 2_200_000,
  }),
]

const makeModel = (name: string, filename: string, summary: string) =>
  makeFile(`model-${name}`, filename, summary, { contentType: 'application/x-step', fileSize: 2_270_000, pageCount: null })

/** `drawing` never gets its picture and `empty` has none; the others are drawn by `model-picture/[name]`. */
export const MODEL_FILES: FileItem[] = [
  makeModel('house', 'Wohnhaus.ifc', 'Einfamilienhaus mit Tonnendach, ein Geschoss.'),
  makeModel('building', 'Bestand.ifc', 'Bestandsmodell mit Wänden, Decken und Öffnungen.'),
  makeModel('stair', 'Stiege_Kern-1.ifc', 'Dreiläufige Stiege im Kern 1.'),
  makeModel('drawing', 'Zubau.ifc', 'Zubau, eben eingelesen.'),
  makeModel('empty', 'Raumprogramm.ifc', 'Räume ohne Geometrie.'),
]

export const FOLDERS: FolderItem[] = [
  { id: 'f-brand', parentId: null, name: 'Brandschutz', path: '/Brandschutz' },
  { id: 'f-brand-plan', parentId: 'f-brand', name: 'Fluchtwege', path: '/Brandschutz/Fluchtwege' },
  { id: 'f-statik', parentId: null, name: 'Statik', path: '/Statik' },
  { id: 'f-arch', parentId: null, name: 'Architektur', path: '/Architektur', createdAt: '2026-07-01T09:00:00Z' },
]

if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') {
  const w = window as unknown as { __fileBrowserShim?: boolean }
  if (!w.__fileBrowserShim) {
    w.__fileBrowserShim = true
    const real = window.fetch.bind(window)
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (/\/api\/documents\/u1\/thumbnail$/.test(url)) {
        return Response.json({ url: PAGE_THUMBNAIL })
      }
      const model = /\/api\/documents\/model-(\w+)\/thumbnail$/.exec(url)?.[1]
      if (model === 'drawing') return Response.json({ url: null, pending: true })
      if (model) return Response.json({ url: model === 'empty' ? null : `/dev/file-browser/model-picture/${model}` })
      if (/\/api\/documents\/r-v3\/thumbnail$/.test(url)) return Response.json({ url: LETTER_THUMBNAIL })
      if (/\/api\/documents\/p8\/thumbnail$/.test(url)) return Response.json({ url: null, opening: PLAN_OPENING })
      if (/\/api\/documents\/p7\/thumbnail$/.test(url)) return new Response(null, { status: 500 })
      if (/\/api\/documents\/.+\/thumbnail$/.test(url)) return new Response(null, { status: 404 })
      if (/\/api\/search\?/.test(url)) {
        const variant = new URLSearchParams(window.location.search).get('variant')
        if (variant === 'search-failed') return new Response(null, { status: 500 })
        if (variant === 'search-list') {
          return Response.json(
            documentSearchAnswer([
              fileSearchHit(FILES[1], { text: 'Die nutzbare Fluchtwegbreite beträgt mindestens 1,20 m.', page: 2 }),
              fileSearchHit(FILES[0], { text: 'Der zweite Fluchtweg führt über die Nordfassade.', page: 11 }),
              fileSearchHit(FILES[4], { text: 'Lastannahmen für den Fluchtbalkon nach ÖNORM B 1991.', page: 7 }),
            ])
          )
        }
      }
      return real(input, init)
    }
  }
}

export function useFixtureFolderNav(
  folders: FolderItem[] = FOLDERS,
  initialFolderId: string | null = null
): FolderNavigation & { currentFolderId: string | null } {
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(initialFolderId)
  return {
    folders,
    currentFolderId,
    onNavigate: setCurrentFolderId,
    onCreateFolder: async () => false,
    onRenameFolder: async () => true,
    onDeleteFolder: async () => true,
  }
}
