import { useCallback, useEffect, useRef, useState } from 'react'
import { capturePosthog } from '@/lib/analytics/posthog'
import type { FileSurface } from '@/lib/documents/file-surface'
import { isDrawingRenditionSource } from '@/lib/documents/preview-types'
import type { FileItem } from '../file-types'

export type PreviewFailureStage = 'request' | 'status' | 'viewer'

export type PreviewOpenedKind = 'image' | 'text' | 'office' | 'dxf'

type Absence = 'gone' | 'missing' | null

export function absenceOf(status: number): Absence {
  if (status === 404) return 'gone'
  if (status === 410) return 'missing'
  return null
}

export function previewOpenedKind(
  file: Pick<FileItem, 'contentType' | 'filename'>,
  surface: FileSurface
): { kind: PreviewOpenedKind; library: 'browser' | 'inline' | 'rendition' } | null {
  if (surface.kind === 'text') return { kind: 'text', library: 'inline' }
  if (surface.kind === 'picture') return { kind: 'image', library: 'browser' }
  if (surface.kind !== 'pages' || !surface.converted) return null
  return { kind: isDrawingRenditionSource(file) ? 'dxf' : 'office', library: 'rendition' }
}

export function usePreviewLoader({ file, surface, loadsItself = false }: { file: FileItem; surface: FileSurface; loadsItself?: boolean }) {
  const isTextual = surface.kind === 'text'
  const canPreview = surface.kind === 'pages' || surface.kind === 'picture'
  const isOfficeRendition = surface.kind === 'pages' && surface.converted
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [previewFailed, setPreviewFailed] = useState(false)
  const [previewGone, setPreviewGone] = useState(false)
  const [previewMissing, setPreviewMissing] = useState(false)
  const [previewText, setPreviewText] = useState<{ text: string; truncated: boolean } | null>(null)
  const [previewFailures, setPreviewFailures] = useState(0)
  const failures = useRef(0)
  const opened = useRef<string | null>(null)

  const opensAs = previewOpenedKind(file, surface)
  const openedKind = opensAs?.kind ?? null
  const openedLibrary = opensAs?.library ?? null
  const countOpened = useCallback(() => {
    if (opened.current === file.id) return
    opened.current = file.id
    if (openedKind && openedLibrary) capturePosthog('document_opened', { kind: openedKind, library: openedLibrary })
  }, [file.id, openedKind, openedLibrary])

  const countFailures = useCallback((count: number) => {
    failures.current = count
    setPreviewFailures(count)
  }, [])

  useEffect(() => {
    countFailures(0)
  }, [file.id, countFailures])

  const fail = useCallback(
    (stage: PreviewFailureStage, status: number | null) => {
      setPreviewFailed(true)
      const attempt = failures.current + 1
      countFailures(attempt)
      capturePosthog('document_preview_failed', {
        document_id: file.id,
        stage,
        status,
        attempt,
        content_type: file.contentType ?? null,
      })
    },
    [file.id, file.contentType, countFailures]
  )

  const previewRequest = useRef<AbortController | null>(null)
  const loadPreview = useCallback(() => {
    previewRequest.current?.abort()
    const request = new AbortController()
    previewRequest.current = request
    const { signal } = request
    setPreviewFailed(false)
    setPreviewGone(false)
    setPreviewMissing(false)
    setPreviewUrl(null)
    setPreviewImageUrl(null)

    if (loadsItself) {
      setPreviewText(null)
      setIsLoading(false)
      countOpened()
      return
    }

    if (isTextual) {
      setPreviewText(null)
      setIsLoading(true)
      let absent: Absence = null
      let status: number | null = null
      fetch(`/api/documents/${file.id}/text`, { signal })
        .then(async (r) => {
          status = r.status
          absent = absenceOf(r.status)
          if (absent) return null
          return r.ok ? await r.json() : null
        })
        .then((data) => {
          if (signal.aborted) return
          if (typeof data?.text === 'string') {
            setPreviewText({ text: data.text, truncated: data.truncated === true })
            countFailures(0)
            countOpened()
          } else if (absent === 'gone') {
            setPreviewGone(true)
          } else if (absent === 'missing') {
            setPreviewMissing(true)
          } else {
            fail('status', status)
          }
        })
        .catch(() => {
          if (signal.aborted) return
          setPreviewText(null)
          fail('request', status)
        })
        .finally(() => {
          if (!signal.aborted) setIsLoading(false)
        })
      return
    }

    setPreviewText(null)
    if (!canPreview) {
      setIsLoading(false)
      return
    }

    setIsLoading(true)
    let absent: Absence = null
    let noRendition = false
    let status: number | null = null
    fetch(`/api/documents/${file.id}/preview`, { signal })
      .then(async (r) => {
        status = r.status
        if (isOfficeRendition && (r.status === 415 || r.status === 502)) {
          noRendition = true
          return null
        }
        absent = absenceOf(r.status)
        if (absent) return null
        return r.ok ? await r.json() : null
      })
      .then((data) => {
        if (signal.aborted) return
        if (isOfficeRendition && data?.url && data.contentType !== 'application/pdf') {
          noRendition = true
        }
        if (noRendition) return
        if (data?.url) {
          setPreviewUrl(data.url)
          setPreviewImageUrl(typeof data.imageUrl === 'string' ? data.imageUrl : null)
          countFailures(0)
          countOpened()
        } else if (absent === 'gone') {
          setPreviewGone(true)
        } else if (absent === 'missing') {
          setPreviewMissing(true)
        } else {
          fail('status', status)
        }
      })
      .catch(() => {
        if (signal.aborted) return
        fail('request', status)
      })
      .finally(() => {
        if (!signal.aborted) setIsLoading(false)
      })
  }, [file.id, canPreview, isTextual, loadsItself, isOfficeRendition, fail, countFailures, countOpened])

  const handlePdfFailed = useCallback(() => {
    setPreviewUrl(null)
    setPreviewImageUrl(null)
    fail('viewer', null)
  }, [fail])

  return {
    previewUrl,
    previewImageUrl,
    isLoading,
    previewFailed,
    previewFailures,
    previewGone,
    previewMissing,
    previewText,
    setPreviewUrl,
    setPreviewImageUrl,
    setIsLoading,
    setPreviewFailed,
    setPreviewGone,
    setPreviewText,
    previewRequest,
    loadPreview,
    handlePdfFailed,
  }
}
