// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import {
  READ_ONLY_DOCUMENT_ACTIONS,
  cancelOffer,
  documentActionEntries,
  offersKeyedAction,
  reingestOffer,
  type DocumentActionLabels,
} from './action-entries'

const LABELS: DocumentActionLabels = {
  open: 'Open',
  ask: 'Ask about this',
  select: 'Select',
  download: 'Download',
  downloadPdf: 'Download as PDF',
  rename: 'Rename…',
  move: 'Move to folder',
  copyOriginPath: 'Copy origin path',
  delete: 'Delete…',
  reingest: 'Read again',
  reingesting: 'Retrying…',
  cancel: 'Stop reading',
  cancelling: 'Stopping…',
}

const DOCUMENT = { id: 'doc-1', filename: 'Einreichplan_EG.pdf', displayName: null }

const handlers = {
  onDownload: vi.fn(),
  onRename: vi.fn(),
  onDelete: vi.fn(),
  onReingest: vi.fn(),
  onCancel: vi.fn(),
  onPickMoveTarget: vi.fn(),
}

function ids(document: Parameters<typeof documentActionEntries>[0]['document'], extra: Partial<Parameters<typeof documentActionEntries>[0]> = {}) {
  return documentActionEntries({
    document,
    labels: LABELS,
    ...handlers,
    ...extra,
  })
    .filter((entry) => entry.type === 'item')
    .map((entry) => entry.id)
}

describe('documentActionEntries', () => {
  it('offers „Show in folder“ beside opening, only where the caller can show it', () => {
    const onShowInFolder = vi.fn()
    const labels = { ...LABELS, showInFolder: 'Show in folder' }
    expect(ids(DOCUMENT, { labels, onOpen: vi.fn(), onShowInFolder })).toEqual(['open', 'showInFolder', 'download', 'rename', 'delete'])
    expect(ids(DOCUMENT, { labels, actions: READ_ONLY_DOCUMENT_ACTIONS, onShowInFolder })).toContain('showInFolder')
    expect(ids(DOCUMENT, { labels, onOpen: vi.fn() })).not.toContain('showInFolder')
    const entry = documentActionEntries({ document: DOCUMENT, labels, ...handlers, onShowInFolder }).find((e) => e.type === 'item' && e.id === 'showInFolder')
    if (entry?.type === 'item') entry.onSelect?.()
    expect(onShowInFolder).toHaveBeenCalledOnce()
  })

  it('offers a link and a new tab where the shelf can be linked to, read-only readers included', () => {
    const linkable = {
      labels: { ...LABELS, copyLink: 'Copy link', openNewTab: 'Open in new tab' },
      onOpen: vi.fn(),
      onCopyLink: vi.fn(),
      onOpenNewTab: vi.fn(),
    }
    expect(ids(DOCUMENT, linkable)).toEqual(['open', 'openNewTab', 'download', 'rename', 'copy-link', 'delete'])
    expect(ids(DOCUMENT, { ...linkable, canManage: false })).toEqual(['open', 'openNewTab', 'download', 'copy-link'])
    expect(ids(DOCUMENT, { onOpen: vi.fn() })).not.toContain('copy-link')
  })

  it('offers „Schlagwörter …“ to whoever may change the file, and to no reader who may only read', () => {
    const tagged = { labels: { ...LABELS, tags: 'Tags …' }, onEditTags: vi.fn() }
    expect(ids(DOCUMENT, tagged)).toEqual(['download', 'rename', 'tags', 'delete'])
    expect(ids(DOCUMENT, { ...tagged, canManage: false })).not.toContain('tags')
  })

  it('offers the PDF form of a file that is read through one, beside the original (ADR-0152)', () => {
    const onDownloadPdf = vi.fn()
    expect(ids({ id: 'd', filename: 'Katasterauszug.dxf', displayName: null }, { onDownloadPdf })).toEqual([
      'download',
      'downloadPdf',
      'rename',
      'delete',
    ])
    expect(ids({ id: 'd', filename: 'Baubeschreibung.docx', displayName: null }, { onDownloadPdf })).toContain('downloadPdf')
    expect(ids({ id: 'd', filename: 'Lageplan', displayName: null, contentType: 'application/dxf' }, { onDownloadPdf })).toContain(
      'downloadPdf'
    )
    expect(ids({ id: 'd', filename: 'Katasterauszug.dxf', displayName: null }, { onDownloadPdf, canManage: false })).toEqual([
      'download',
      'downloadPdf',
    ])
  })

  it('offers no PDF form for a PDF, an image or a surface that cannot download one', () => {
    const onDownloadPdf = vi.fn()
    expect(ids(DOCUMENT, { onDownloadPdf })).not.toContain('downloadPdf')
    expect(ids({ id: 'd', filename: 'Foto.jpg', displayName: null, contentType: 'image/jpeg' }, { onDownloadPdf })).not.toContain(
      'downloadPdf'
    )
    expect(ids({ id: 'd', filename: 'Katasterauszug.dxf', displayName: null })).not.toContain('downloadPdf')
  })

  it('prints what the browser can put on paper: a PDF, a picture, or a file read through its PDF form', () => {
    const printing = { labels: { ...LABELS, print: 'Print' }, onPrint: vi.fn() }
    const file = (filename: string, contentType: string | null = null) => ({ id: 'd', filename, displayName: null, contentType })
    for (const printable of [file('Schnitt.pdf'), file('Foto.jpg', 'image/jpeg'), file('Lageplan.dxf'), file('Beschreibung.docx')]) {
      expect(ids(printable, { ...printing, canManage: false })).toContain('print')
    }
    for (const other of [file('Modell.ifc'), file('Plan.dwg'), file('Notiz.txt', 'text/plain'), { ...file('Schnitt.pdf'), status: 'quarantined' }]) {
      expect(ids(other, printing)).not.toContain('print')
    }
  })

  it('keeps download for a read-only viewer and drops the mutations', () => {
    expect(ids(DOCUMENT, { canManage: false })).toEqual(['download'])
  })

  it('renders nothing at all when a read-only viewer would see an empty menu', () => {
    expect(ids(DOCUMENT, { actions: ['rename', 'delete'], canManage: false })).toEqual([])
  })

  it('offers retry only for a failed document the viewer may manage', () => {
    expect(ids({ ...DOCUMENT, status: 'failed' })).toContain('reingest')
    expect(ids(DOCUMENT)).not.toContain('reingest')
    expect(ids({ ...DOCUMENT, status: 'failed' }, { canManage: false })).not.toContain('reingest')
  })

  it('offers retry on a still-settling row the backend may have lost', () => {
    expect(ids({ ...DOCUMENT, status: 'processing' })).toContain('reingest')
    expect(ids({ ...DOCUMENT, status: 'pending' })).toContain('reingest')
    expect(ids({ ...DOCUMENT, status: 'uploaded' })).toContain('reingest')
    expect(ids({ ...DOCUMENT, status: 'processing' }, { canManage: false })).not.toContain(
      'reingest'
    )
  })

  it('does not offer it while the bytes are still uploading', () => {
    expect(ids({ ...DOCUMENT, status: 'uploading' })).not.toContain('reingest')
    expect(reingestOffer({ status: 'uploading' })).toBeNull()
  })

  it('offers a re-read of an indexed document a person uploaded', () => {
    expect(ids({ ...DOCUMENT, status: 'completed' })).toContain('reingest')
    expect(ids({ ...DOCUMENT, status: 'completed', authoredBy: 'user' })).toContain('reingest')
    expect(reingestOffer({ status: 'completed' })).toBe('reread')
    expect(reingestOffer({ status: 'failed' })).toBe('retry')
    expect(reingestOffer({ status: 'processing' })).toBe('retry')
    expect(ids({ ...DOCUMENT, status: 'completed' }, { canManage: false })).not.toContain('reingest')
  })

  it('offers no re-read of a page, which is read whenever it is written in', () => {
    const page = { ...DOCUMENT, filename: 'Notiz.md', contentType: 'text/markdown', status: 'completed', authoredBy: 'user' as const }
    expect(reingestOffer(page)).toBeNull()
    expect(reingestOffer({ ...page, status: 'failed' })).toBe('retry')
  })

  it('offers no retry of a failure the service said would fail the same way, as the preview does not', () => {
    expect(reingestOffer({ status: 'failed', retryable: false })).toBeNull()
    expect(ids({ ...DOCUMENT, status: 'failed', retryable: false })).not.toContain('reingest')
    expect(reingestOffer({ status: 'failed', retryable: true })).toBe('retry')
  })

  it('keeps agent-authored documents to their own rules', () => {
    expect(ids({ ...DOCUMENT, status: 'completed', authoredBy: 'agent' })).not.toContain('reingest')
    expect(ids({ ...DOCUMENT, status: 'stored', authoredBy: 'agent' })).not.toContain('reingest')
  })

  it('offers a move only with a destination a listing sorted, and holds it while a move runs', () => {
    const fireSafety = { id: 'f1', name: 'Brandschutz', parentId: null }
    const entries = documentActionEntries({
      document: DOCUMENT,
      labels: LABELS,
      ...handlers,
      destinations: [{ folder: fireSafety, label: 'Brandschutz' }],
      isMoving: true,
    })
    const move = entries.find((entry) => entry.type === 'item' && entry.id === 'move')
    expect(move?.type === 'item' && move.disabled).toBe(true)
    expect(ids(DOCUMENT, { destinations: [] })).not.toContain('move')
  })
})

describe('documentActionEntries — copying', () => {
  const labels = { ...LABELS, duplicate: 'Duplizieren', copyTo: 'Kopieren nach …' }
  const destinations = [{ folder: { id: 'f1', name: 'Pläne', parentId: null }, label: 'Pläne' }]

  it('lets a reader who may only read here copy the file elsewhere, never duplicate it here', () => {
    const offered = ids(DOCUMENT, { labels, destinations, actions: READ_ONLY_DOCUMENT_ACTIONS, onDuplicate: vi.fn(), onPickCopyTarget: vi.fn() })
    expect(offered).toContain('copyTo')
    expect(offered).not.toContain('duplicate')
  })
})

describe('cancelOffer — stopping a read', () => {
  it('offers a stop on a row that is being read and has not finished', () => {
    expect(ids({ ...DOCUMENT, status: 'pending' })).toContain('cancel')
    expect(ids({ ...DOCUMENT, status: 'processing' })).toContain('cancel')
    expect(cancelOffer({ status: 'pending' })).toBe(true)
    expect(cancelOffer({ status: 'processing' })).toBe(true)
  })

  it('offers no stop where there is no ingest job to stop', () => {
    expect(cancelOffer({ status: 'uploading' })).toBe(false)
    expect(cancelOffer({ status: 'completed' })).toBe(false)
    expect(cancelOffer({ status: 'failed' })).toBe(false)
    expect(cancelOffer({ status: 'cancelled' })).toBe(false)
    expect(cancelOffer({})).toBe(false)
  })

  it('offers no stop to someone who may not manage the document', () => {
    expect(ids({ ...DOCUMENT, status: 'processing' }, { canManage: false })).not.toContain('cancel')
  })
})

describe('documentActionEntries — picking several, and moving on a phone', () => {

  it('offers „Auswählen" only to a listing that can select, and only to someone who may manage', () => {
    expect(ids(DOCUMENT)).not.toContain('select')
    expect(ids(DOCUMENT, { onSelect: vi.fn() })).toContain('select')
    expect(ids(DOCUMENT, { onSelect: vi.fn(), canManage: false })).not.toContain('select')
  })
})

describe('documentActionEntries — a folder the reader may only read', () => {
  it('offers F2 and Delete only where rename and delete are on the menu', () => {
    expect(offersKeyedAction('rename', READ_ONLY_DOCUMENT_ACTIONS, true)).toBe(false)
    expect(offersKeyedAction('delete', ['delete'], false)).toBe(false)
    expect(offersKeyedAction('delete', ['delete'], true)).toBe(true)
  })
})
