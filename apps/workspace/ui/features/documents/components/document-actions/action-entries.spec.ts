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
  allFiles: 'All Files',
}

const DOCUMENT = { id: 'doc-1', filename: 'Einreichplan_EG.pdf', displayName: null }

const handlers = {
  onDownload: vi.fn(),
  onRename: vi.fn(),
  onDelete: vi.fn(),
  onReingest: vi.fn(),
  onCancel: vi.fn(),
  onMove: vi.fn(),
}

function ids(document: Parameters<typeof documentActionEntries>[0]['document'], extra: Partial<Parameters<typeof documentActionEntries>[0]> = {}) {
  return documentActionEntries({
    document,
    labels: LABELS,
    ...handlers,
    ...extra,
  })
    .filter((entry) => entry.type === 'item' || entry.type === 'sub')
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

  it('carries download, rename and delete by default, with delete set apart', () => {
    const entries = documentActionEntries({
      document: DOCUMENT,
      labels: LABELS,
      ...handlers,
    })
    const itemIds = entries.filter((e) => e.type === 'item' || e.type === 'sub').map((e) => e.id)
    expect(itemIds).toEqual(['download', 'rename', 'delete'])
    const del = entries.find((e) => e.type === 'item' && e.id === 'delete')
    expect(del?.type === 'item' && del.variant).toBe('destructive')
    expect(entries.some((e) => e.type === 'separator')).toBe(true)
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

  it('offers only what the surface asked for', () => {
    expect(
      ids(DOCUMENT, { actions: ['rename', 'delete'] }),
    ).toEqual(['rename', 'delete'])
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
    expect(ids({ ...DOCUMENT, status: 'ready', authoredBy: 'user' })).toContain('reingest')
    expect(reingestOffer({ status: 'completed' })).toBe('reread')
    expect(reingestOffer({ status: 'failed' })).toBe('retry')
    expect(reingestOffer({ status: 'processing' })).toBe('retry')
    expect(ids({ ...DOCUMENT, status: 'completed' }, { canManage: false })).not.toContain('reingest')
  })

  it('keeps agent-authored documents to their own rules', () => {
    expect(ids({ ...DOCUMENT, status: 'completed', authoredBy: 'agent' })).not.toContain('reingest')
    expect(ids({ ...DOCUMENT, status: 'stored', authoredBy: 'agent' })).not.toContain('reingest')
  })

  it('does not offer move when there is nowhere to move it to', () => {
    expect(ids(DOCUMENT)).not.toContain('move')
    expect(ids(DOCUMENT, { folders: [{ id: 'f1', name: 'Brandschutz', parentId: null }] })).toContain(
      'move',
    )
  })

  it('lists the destinations a listing sorted once, in that order, marking where the file is', () => {
    const fireSafety = { id: 'f1', name: 'Brandschutz', parentId: null }
    const fluchtwege = { id: 'f2', name: 'Fluchtwege', parentId: 'f1' }
    const entries = documentActionEntries({
      document: { ...DOCUMENT, folderId: 'f2' },
      labels: LABELS,
      ...handlers,
      destinations: [
        { folder: fireSafety, label: 'Brandschutz' },
        { folder: fluchtwege, label: 'Brandschutz / Fluchtwege' },
      ],
    })
    const move = entries.find((entry) => entry.type === 'sub' && entry.id === 'move')
    expect(move?.type).toBe('sub')
    if (move?.type !== 'sub') return
    expect(move.items.map((item) => (item.type === 'item' ? [item.label, item.disabled] : null))).toEqual([
      ['All Files', false],
      ['Brandschutz', false],
      ['Brandschutz / Fluchtwege', true],
    ])
    expect(ids(DOCUMENT, { destinations: [] })).not.toContain('move')
  })

  it('offers open and ask only when the surface can do them', () => {
    expect(ids(DOCUMENT, { onOpen: vi.fn(), onAsk: vi.fn() })).toEqual([
      'open',
      'ask',
      'download',
      'rename',
      'delete',
    ])
  })

  it('offers copy origin path only when the file has one', () => {
    expect(ids(DOCUMENT, { onCopyOriginPath: vi.fn() })).not.toContain('copy-origin')
    expect(
      ids(
        { ...DOCUMENT, originPath: 'Wohnbau/EG.pdf' },
        { onCopyOriginPath: vi.fn() },
      ),
    ).toContain('copy-origin')
  })
})

describe('documentActionEntries — copying', () => {
  const labels = { ...LABELS, duplicate: 'Duplizieren', copyTo: 'Kopieren nach …' }
  const destinations = [{ folder: { id: 'f1', name: 'Pläne', parentId: null }, label: 'Pläne' }]

  it('offers „Duplizieren“ and „Kopieren nach …“ beside move where the surface can copy', () => {
    const onDuplicate = vi.fn()
    const onPickCopyTarget = vi.fn()
    const offered = ids(DOCUMENT, { labels, destinations, onDuplicate, onPickCopyTarget })
    expect(offered).toEqual(['download', 'rename', 'move', 'duplicate', 'copyTo', 'delete'])
    const entries = documentActionEntries({ document: DOCUMENT, labels, ...handlers, destinations, onDuplicate, onPickCopyTarget })
    for (const entry of entries) if (entry.type === 'item' && (entry.id === 'duplicate' || entry.id === 'copyTo')) entry.onSelect?.()
    expect(onDuplicate).toHaveBeenCalledOnce()
    expect(onPickCopyTarget).toHaveBeenCalledOnce()
  })

  it('lets a reader who may only read here copy the file elsewhere, never duplicate it here', () => {
    const offered = ids(DOCUMENT, { labels, destinations, actions: READ_ONLY_DOCUMENT_ACTIONS, onDuplicate: vi.fn(), onPickCopyTarget: vi.fn() })
    expect(offered).toContain('copyTo')
    expect(offered).not.toContain('duplicate')
  })

  it('offers no copy where the surface cannot copy', () => {
    expect(ids(DOCUMENT, { labels, destinations })).not.toContain('copyTo')
    expect(ids(DOCUMENT, { labels, destinations })).not.toContain('duplicate')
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

  it('hides the stop when the surface did not ask for it', () => {
    expect(ids({ ...DOCUMENT, status: 'processing' }, { actions: ['download'] })).not.toContain(
      'cancel',
    )
  })

  it('runs the surface’s cancel handler from the item', () => {
    const onCancel = vi.fn()
    const entry = documentActionEntries({
      document: { ...DOCUMENT, status: 'processing' },
      labels: LABELS,
      ...handlers,
      onCancel,
    }).find((e) => e.type === 'item' && e.id === 'cancel')
    if (entry?.type !== 'item') throw new Error('no cancel entry')
    expect(entry.label).toBe('Stop reading')
    entry.onSelect?.()
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('says the read is being stopped while the request is in flight', () => {
    const entry = documentActionEntries({
      document: { ...DOCUMENT, status: 'processing' },
      labels: LABELS,
      ...handlers,
      isCancelling: true,
    }).find((e) => e.type === 'item' && e.id === 'cancel')
    if (entry?.type !== 'item') throw new Error('no cancel entry')
    expect(entry.label).toBe('Stopping…')
    expect(entry.disabled).toBe(true)
  })
})

describe('documentActionEntries — picking several, and moving on a phone', () => {
  const folders = [{ id: 'f-1', name: 'Baustelle', parentId: null }]

  it('offers „Auswählen" only to a listing that can select, and only to someone who may manage', () => {
    expect(ids(DOCUMENT)).not.toContain('select')
    expect(ids(DOCUMENT, { onSelect: vi.fn() })).toContain('select')
    expect(ids(DOCUMENT, { onSelect: vi.fn(), canManage: false })).not.toContain('select')
  })

  it('runs the listing’s select handler', () => {
    const onSelect = vi.fn()
    const entry = documentActionEntries({ document: DOCUMENT, labels: LABELS, ...handlers, onSelect }).find(
      (e) => e.type === 'item' && e.id === 'select',
    )
    if (entry?.type !== 'item') throw new Error('no select entry')
    entry.onSelect?.()
    expect(onSelect).toHaveBeenCalledTimes(1)
  })

  it('keeps the move SUBMENU on a desk', () => {
    const entries = documentActionEntries({ document: DOCUMENT, labels: LABELS, ...handlers, folders })
    expect(entries.find((e) => (e.type === 'item' || e.type === 'sub') && e.id === 'move')?.type).toBe('sub')
  })

  it('makes „Verschieben" one item that opens the folder sheet where a submenu has no room', () => {
    const onPickMoveTarget = vi.fn()
    const entries = documentActionEntries({
      document: DOCUMENT,
      labels: LABELS,
      ...handlers,
      folders,
      onPickMoveTarget,
    })
    const move = entries.find((e) => (e.type === 'item' || e.type === 'sub') && e.id === 'move')
    expect(move?.type).toBe('item')
    if (move?.type === 'item') move.onSelect?.()
    expect(onPickMoveTarget).toHaveBeenCalledTimes(1)
    expect(handlers.onMove).not.toHaveBeenCalled()
  })

  it('offers no move at all without a folder to move to, sheet or not', () => {
    expect(ids(DOCUMENT, { onPickMoveTarget: vi.fn(), folders: [] })).not.toContain('move')
  })
})

describe('documentActionEntries — a folder the reader may only read', () => {
  it('heads the menu with a disabled „Read only“ entry, then what reading allows', () => {
    const entries = documentActionEntries({
      document: DOCUMENT,
      labels: { ...LABELS, readOnly: 'Read only' },
      actions: READ_ONLY_DOCUMENT_ACTIONS,
      onOpen: vi.fn(),
      ...handlers,
    })
    const first = entries[0]
    expect(first?.type === 'item' && [first.id, first.label, first.disabled]).toEqual(['read-only', 'Read only', true])
    expect(entries[1]?.type).toBe('separator')
    expect(ids(DOCUMENT, { labels: { ...LABELS, readOnly: 'Read only' }, actions: READ_ONLY_DOCUMENT_ACTIONS })).not.toContain('rename')
  })

  it('says nothing of it where the reader may write', () => {
    expect(ids(DOCUMENT, { labels: { ...LABELS, readOnly: 'Read only' } })).not.toContain('read-only')
  })

  it('offers F2 and Delete only where rename and delete are on the menu', () => {
    expect(offersKeyedAction('rename', READ_ONLY_DOCUMENT_ACTIONS, true)).toBe(false)
    expect(offersKeyedAction('delete', ['delete'], false)).toBe(false)
    expect(offersKeyedAction('delete', ['delete'], true)).toBe(true)
  })
})
