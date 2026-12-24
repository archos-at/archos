'use client'

import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { toast } from 'sonner'
import { CitedPassageBox, DocumentTextDialog } from '@/features/chat/cited-source-viewers'
import { PdfDocumentView, PdfViewerDialog } from '@/features/knowledge/file-preview'
import { LawTextDialog } from '@/features/knowledge/law-text'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { filesCopy } from '@/i18n/namespaces/files'
import { startDocumentDownload } from '@/lib/documents/download'
import { passageInWords } from '@/lib/documents/passage-in-words'
import { readDocumentText, type DocumentText } from '@/lib/documents/text-client'
import { textTypeNamed } from '@/lib/documents/text-file-name'
import { EVIDENCE_INK } from '@/shared/cards/look'
import { CitedWords } from '../../components/document-view/cited-words'
import { FileTextPage } from '../../components/file-text-page'
import { useRoomBeside } from '../hooks/use-room-beside'
import type { PageSource } from '../lib/cited-documents'
import { baseFileUrl, type CitedViewer } from '../lib/cited-viewer'
import { CitedSourcePane } from './cited-source-pane'

type Sheets = Extract<CitedViewer, { kind: 'sheets' }>
type Text = Extract<CitedViewer, { kind: 'text' }>
export type ShownViewer = Sheets | Text | Extract<CitedViewer, { kind: 'law' }>

interface Shown<Viewer> {
  readonly source: PageSource
  readonly viewer: Viewer
  readonly beside: HTMLElement | null
  readonly returnFocusTo: HTMLElement | null
  readonly onClose: () => void
}

const NOT_DRAWN = [415, 502]

async function readText({ documentId, fileName }: Text, signal: AbortSignal): Promise<DocumentText> {
  if (documentId) return readDocumentText(documentId, { signal })
  const response = await fetch(baseFileUrl(fileName), { signal })
  if (!response.ok) throw new Error(`base document text ${response.status}`)
  return { text: await response.text(), truncated: false }
}

function useFailure(onClose: () => void): () => void {
  const tChat = useTranslations(chatCopy)
  const latest = useRef(() => undefined as void)
  useEffect(() => {
    latest.current = () => {
      toast.error(tChat('sourcePreview.loadFailed'))
      onClose()
    }
  })
  const [fail] = useState(() => () => latest.current())
  return fail
}

/** Whether the sheets of a file can be shown; one the server cannot draw is downloaded instead. */
function useDrawn(documentId: string | null, fileName: string | undefined, onClose: () => void): boolean {
  const [drawn, setDrawn] = useState<string | null>(null)
  const fail = useFailure(onClose)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    if (documentId === null) return
    const leaving = new AbortController()
    fetch(`/api/documents/${encodeURIComponent(documentId)}/preview`, { signal: leaving.signal })
      .then(async ({ ok, status }) => {
        if (ok) return setDrawn(documentId)
        if (!NOT_DRAWN.includes(status) || !(await startDocumentDownload(documentId, fileName))) return fail()
        close.current()
      })
      .catch(() => {
        if (!leaving.signal.aborted) fail()
      })
    return () => leaving.abort()
  }, [documentId, fail, fileName])
  return documentId === null || drawn === documentId
}

function CitedSheets({ source: { ref, citation, found }, viewer, beside, returnFocusTo, onClose }: Shown<Sheets>): JSX.Element | null {
  const height = useRoomBeside(beside)
  const isDrawn = useDrawn(viewer.drawnFrom, ref.document.fileName, onClose)
  const { title, tint, fileName = title } = ref.document
  const { page = null, regions } = ref.locus ?? {}
  if (!isDrawn) return null
  const place = {
    title,
    src: viewer.src,
    picture: viewer.isPicture,
    page,
    highlight: regions?.length ? undefined : citation.quote,
    highlightColor: regions?.length ? EVIDENCE_INK : `var(--source-${tint})`,
    regions,
  }
  if (beside && height !== null) {
    return (
      <CitedSourcePane beside={beside} height={height} title={title} href={found?.href ?? null} onClose={onClose}>
        <PdfDocumentView {...place} bleed controls="plan" />
      </CitedSourcePane>
    )
  }
  return <PdfViewerDialog open onOpenChange={(open) => !open && onClose()} fileName={fileName} {...place} returnFocusTo={returnFocusTo} />
}

function CitedText({ source: { key, ref, citation, found }, viewer, beside, onClose }: Shown<Text>): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const height = useRoomBeside(beside)
  const fail = useFailure(onClose)
  const [text, setText] = useState<DocumentText | null>(null)
  const words = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const leaving = new AbortController()
    readText(viewer, leaving.signal).then(setText, () => {
      if (!leaving.signal.aborted) fail()
    })
    return () => leaving.abort()
  }, [viewer, fail])
  const cited = useMemo(() => (citation.quote ? { words: citation.quote, key } : null), [citation.quote, key])
  if (!text) return null
  const { title, tint } = ref.document
  const contentType = textTypeNamed(viewer.fileName)
  if (beside && height !== null) {
    return (
      <CitedSourcePane beside={beside} height={height} title={title} href={found?.href ?? null} onClose={onClose}>
        <div className="bg-desk min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
          {cited && <CitedWords cited={cited} sourceRef={words} />}
          <FileTextPage text={text.text} truncated={text.truncated} contentType={contentType} truncatedLabel={t('preview.textTruncated')} sourceRef={words} className="mx-auto" />
        </div>
      </CitedSourcePane>
    )
  }
  return (
    <DocumentTextDialog
      title={title}
      text={text}
      contentType={contentType}
      entries={[]}
      above={citation.quote && <CitedPassageBox snippet={passageInWords(viewer.fileName, citation.quote)} signal={tint} />}
      onClose={onClose}
    />
  )
}

/** A cited source at the place it is cited for: beside the page where there is room, else over it. */
export function CitedSourceViewer({ viewer, ...shown }: Shown<ShownViewer>): JSX.Element {
  switch (viewer.kind) {
    case 'sheets':
      return <CitedSheets {...shown} viewer={viewer} />
    case 'text':
      return <CitedText {...shown} viewer={viewer} />
    case 'law': {
      const { source, onClose } = shown
      const { title, tint } = source.ref.document
      return <LawTextDialog open onOpenChange={(open) => !open && onClose()} url={viewer.url} title={title} highlight={source.citation.quote} highlightColor={`var(--source-${tint})`} />
    }
  }
}
