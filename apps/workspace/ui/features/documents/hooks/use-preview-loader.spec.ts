import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@/test-utils'
import { surfaceOf } from '@/lib/documents/file-surface'
import type { FileItem } from '../file-types'
import { usePreviewLoader } from './use-preview-loader'

const capture = vi.hoisted(() => vi.fn())
vi.mock('@/lib/analytics/posthog', () => ({ capturePosthog: capture }))

const fetchMock = vi.fn()
const pdf = { id: 'd1', filename: 'Plan.pdf', contentType: 'application/pdf' } as FileItem
const load = () => renderHook(() => usePreviewLoader({ file: pdf, surface: surfaceOf(pdf) }))

beforeEach(() => {
  capture.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllGlobals()
})

describe('a preview that fails to load (usePreviewLoader)', () => {
  it('records why, so a failure no one reports can still be found', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 500 }))
    const { result } = load()
    act(() => result.current.loadPreview())
    await waitFor(() => expect(result.current.previewFailed).toBe(true))
    expect(capture).toHaveBeenCalledWith('document_preview_failed', expect.objectContaining({ document_id: 'd1', stage: 'status', status: 500, attempt: 1 }))
  })

  it('counts the attempts, so the second failure can offer a reload instead of the same retry', async () => {
    fetchMock.mockRejectedValue(new TypeError('network'))
    const { result } = load()
    act(() => result.current.loadPreview())
    await waitFor(() => expect(result.current.previewFailures).toBe(1))
    act(() => result.current.loadPreview())
    await waitFor(() => expect(result.current.previewFailures).toBe(2))
    expect(capture).toHaveBeenLastCalledWith('document_preview_failed', expect.objectContaining({ stage: 'request', attempt: 2 }))
  })

  it('a viewer that cannot show the file counts as a failure too', () => {
    const { result } = load()
    act(() => result.current.handlePdfFailed())
    expect(result.current.previewFailures).toBe(1)
    expect(capture).toHaveBeenCalledWith('document_preview_failed', expect.objectContaining({ stage: 'viewer' }))
  })

  it('a preview that loads starts the count over', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('network'))
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ url: 'https://files/plan.pdf' })))
    const { result } = load()
    act(() => result.current.loadPreview())
    await waitFor(() => expect(result.current.previewFailures).toBe(1))
    act(() => result.current.loadPreview())
    await waitFor(() => expect(result.current.previewUrl).toBe('https://files/plan.pdf'))
    expect(result.current.previewFailures).toBe(0)
  })
})

describe('a document whose stored file is missing (usePreviewLoader)', () => {
  it('says so instead of failing, and offers no retry that would fail the same way', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ code: 'FILE_MISSING' }), { status: 410 }))
    const { result } = load()
    act(() => result.current.loadPreview())
    await waitFor(() => expect(result.current.previewMissing).toBe(true))
    expect([result.current.previewFailed, result.current.previewGone, result.current.previewFailures]).toEqual([false, false, 0])
    expect(capture).not.toHaveBeenCalledWith('document_preview_failed', expect.anything())
  })

  it('tells a missing file apart from a document that is gone', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 404 }))
    const { result } = load()
    act(() => result.current.loadPreview())
    await waitFor(() => expect(result.current.previewGone).toBe(true))
    expect(result.current.previewMissing).toBe(false)
  })
})

describe('a preview that opens (usePreviewLoader)', () => {
  const open = (shown: Partial<FileItem>) => {
    const file = { id: 'd2', filename: 'x', contentType: null, ...shown } as FileItem
    return renderHook(() => usePreviewLoader({ file, surface: surfaceOf(file) }))
  }
  const opened = () => capture.mock.calls.filter(([event]) => event === 'document_opened')

  it('counts an image once, drawn by the browser', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ url: 'https://files/a.gif' })))
    const { result } = open({ filename: 'a.gif', contentType: 'image/gif' })
    act(() => result.current.loadPreview())
    await waitFor(() => expect(result.current.previewUrl).toBe('https://files/a.gif'))
    act(() => result.current.loadPreview())
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(result.current.previewUrl).toBe('https://files/a.gif'))
    expect(opened()).toEqual([['document_opened', { kind: 'image', library: 'browser' }]])
  })

  it('leaves a picture shown as a page to the document viewer, which counts it', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ url: 'https://files/a.png' })))
    const { result } = open({ filename: 'a.png', contentType: 'image/png' })
    act(() => result.current.loadPreview())
    await waitFor(() => expect(result.current.previewUrl).toBe('https://files/a.png'))
    expect(opened()).toEqual([])
  })

  it('names an office file and a drawing by what they were, not by the PDF rendition', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ url: 'https://files/r.pdf', contentType: 'application/pdf' })))
    const office = open({ filename: 'a.docx' })
    act(() => office.result.current.loadPreview())
    await waitFor(() => expect(opened()).toHaveLength(1))
    expect(opened()[0][1]).toEqual({ kind: 'office', library: 'rendition' })
    capture.mockReset()
    const drawing = open({ id: 'd3', filename: 'a.dxf' })
    act(() => drawing.result.current.loadPreview())
    await waitFor(() => expect(opened()).toHaveLength(1))
    expect(opened()[0][1]).toEqual({ kind: 'dxf', library: 'rendition' })
  })

  it('counts a text preview, and leaves a PDF to its viewer', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ text: 'hallo' })))
    const text = open({ filename: 'a.md', contentType: 'text/markdown' })
    act(() => text.result.current.loadPreview())
    await waitFor(() => expect(opened()).toHaveLength(1))
    expect(opened()[0][1]).toEqual({ kind: 'text', library: 'inline' })
    capture.mockReset()
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ url: 'https://files/plan.pdf' })))
    const { result } = load()
    act(() => result.current.loadPreview())
    await waitFor(() => expect(result.current.previewUrl).toBe('https://files/plan.pdf'))
    expect(opened()).toHaveLength(0)
  })

  it('counts nothing for a preview that failed', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 500 }))
    const { result } = open({ filename: 'a.png', contentType: 'image/png' })
    act(() => result.current.loadPreview())
    await waitFor(() => expect(result.current.previewFailed).toBe(true))
    expect(opened()).toHaveLength(0)
  })
})

describe('a file without a preview, opened while another one loads (usePreviewLoader)', () => {
  it('stops loading, so the file shows its own state instead of a skeleton', async () => {
    fetchMock.mockImplementation(() => new Promise<Response>(() => {}))
    const zip = { id: 'd3', filename: 'Pläne.zip', contentType: 'application/zip' } as FileItem
    const { result, rerender } = renderHook(({ file }) => usePreviewLoader({ file, surface: surfaceOf(file) }), {
      initialProps: { file: pdf },
    })
    act(() => result.current.loadPreview())
    expect(result.current.isLoading).toBe(true)

    rerender({ file: zip })
    act(() => result.current.loadPreview())

    expect(result.current.isLoading).toBe(false)
  })
})
