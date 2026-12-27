import type { FileItem } from '@/features/documents/components/project-file-workspace'
import type { SitePhotoCheck, SitePhotoMark } from '@/lib/annotations/site-photo-wire'
import type { AnnotationView } from '@/lib/annotations/types'
import { ANNA, base } from '../annotations/fixtures'

const PHOTO_VARIANTS = ['photo', 'photo-checked', 'photo-clear'] as const
type PhotoVariant = (typeof PHOTO_VARIANTS)[number]

export const isPhotoVariant = (value: string | undefined): value is PhotoVariant =>
  (PHOTO_VARIANTS as readonly string[]).includes(value ?? '')

export const photoFixture = (variant: PhotoVariant): FileItem => ({
  id: `dev-${variant}`,
  filename: 'Baustelle 2026-06-14 09-12-03.jpg',
  displayName: null,
  fileSize: 2_310_000,
  contentType: 'image/jpeg',
  status: 'completed',
  folderId: null,
  createdAt: '2026-06-14T09:12:03Z',
  errorMessage: null,
  summary:
    'Foto aus dem 2. Obergeschoss, Gang vor Wohnung 2.04: eingebaute Wohnungseingangstür, ' +
    'darüber die Brandschutzklappe in der Gangdecke, an der Wand ein Rettungszeichen.',
  pageCount: 1,
  chunkCount: 1,
  contentTypes: ['image'],
  tags: ['Foto'],
  topics: null,
  capture: null,
})

export const SITE_PHOTO_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">
       <defs>
         <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d9d4cc"/><stop offset="1" stop-color="#bfb8ad"/></linearGradient>
         <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8f877b"/><stop offset="1" stop-color="#6d665c"/></linearGradient>
       </defs>
       <rect width="1200" height="900" fill="url(#wall)"/>
       <polygon points="0,900 1200,900 1200,700 0,700" fill="url(#floor)"/>
       <rect x="0" y="0" width="1200" height="120" fill="#e9e5df"/>
       <rect x="520" y="40" width="160" height="60" rx="6" fill="#9a9389"/>
       <rect x="430" y="250" width="300" height="450" fill="#7b5b3e"/>
       <rect x="446" y="266" width="268" height="434" fill="#8a6847"/>
       <circle cx="684" cy="480" r="10" fill="#d8d2c8"/>
       <rect x="880" y="260" width="150" height="80" rx="4" fill="#2f8a4a"/>
       <rect x="905" y="282" width="40" height="36" fill="#f4f4f0"/>
     </svg>`
  )

const mark = (over: Partial<SitePhotoMark>): SitePhotoMark => ({
  annotationId: 'm-1',
  documentId: 'dev-plan-og2',
  documentName: 'Grundriss_2OG_Index-C.pdf',
  number: 3,
  kind: 'defect',
  body: 'Wohnungseingangstür 2.04 fehlt EI2 30-C Kennzeichnung',
  page: 1,
  verdict: 'fixed',
  dismissed: false,
  open: true,
  proposal: 'resolve',
  canEdit: true,
  ...over,
})

const CHECKED: SitePhotoCheck = {
  photoId: 'dev-photo-checked',
  outcome: 'checked',
  marks: [
    mark({}),
    mark({
      annotationId: 'm-2',
      number: 5,
      body: 'Brandschutzklappe in der Gangdecke: Revisionsöffnung nicht zugänglich',
      verdict: 'still',
      proposal: null,
    }),
    mark({
      annotationId: 'm-3',
      documentName: 'Brandschutzplan_2OG.pdf',
      number: 1,
      kind: 'question',
      body: 'Rettungszeichen über der Tür nachleuchtend?',
      verdict: 'unclear',
      proposal: null,
    }),
  ],
  asked: 12,
  more: false,
  leftOut: 0,
  checkedAt: '2026-06-14T10:02:00Z',
}

export function sitePhotoCheckAnswer(url: string, method: string): Promise<Response> | null {
  const match = /\/api\/documents\/(dev-photo[a-z-]*)\/site-photo-check$/.exec(url.split('?')[0] ?? '')
  if (!match) return null
  const photoId = match[1] ?? 'dev-photo'
  const clear: SitePhotoCheck = { ...CHECKED, photoId, marks: [] }
  if (method === 'POST') {
    const result = photoId === 'dev-photo-clear' ? clear : { ...CHECKED, photoId }
    return new Promise((resolve) => setTimeout(() => resolve(Response.json(result)), 1800))
  }
  if (photoId === 'dev-photo-checked') return Promise.resolve(Response.json(CHECKED))
  if (photoId === 'dev-photo-clear') return Promise.resolve(Response.json(clear))
  return Promise.resolve(Response.json({ ...clear, outcome: 'never', asked: 0, checkedAt: null }))
}

export async function sitePhotoJpeg(): Promise<Blob> {
  const picture = new Image()
  picture.src = SITE_PHOTO_SVG
  await picture.decode()
  const canvas = document.createElement('canvas')
  canvas.width = picture.naturalWidth
  canvas.height = picture.naturalHeight
  canvas.getContext('2d')?.drawImage(picture, 0, 0)
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('no JPEG'))), 'image/jpeg', 0.9)
  )
}

const photoMarks = (documentId: string): AnnotationView[] => [
  {
    ...base,
    documentId,
    revisionNumber: 1,
    id: `${documentId}-ann-1`,
    number: 1,
    shape: 'region',
    x: 0.36,
    y: 0.28,
    w: 0.25,
    h: 0.5,
    kind: 'question',
    body: 'Türblatt ohne sichtbares Brandschutz-Kennzeichen. Bitte das Typenschild am Falz fotografieren.',
    assigneeUserId: ANNA.userId,
    assigneeName: ANNA.name,
  },
  {
    ...base,
    documentId,
    revisionNumber: 1,
    id: `${documentId}-ann-2`,
    number: 2,
    shape: 'point',
    x: 0.5,
    y: 0.08,
    kind: 'hint',
    body: 'Brandschutzklappe: Revisionsöffnung frei zugänglich lassen.',
  },
]

export function photoAnnotationsAnswer(url: string): Response | null {
  const match = /\/api\/documents\/(dev-photo[a-z-]*)\/annotations$/.exec(url)
  return match ? Response.json({ annotations: photoMarks(match[1]), canAnnotate: true, canMeasure: true }) : null
}
