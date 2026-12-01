import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@/test-utils'
import type { FileItem } from '../file-types'
import { usePreviewLoader } from './use-preview-loader'

const capture = vi.hoisted(() => vi.fn())
vi.mock('@/lib/analytics/posthog', () => ({ capturePosthog: capture }))

const fetchMock = vi.fn()
const pdf = { id: 'd1', filename: 'Plan.pdf', contentType: 'application/pdf' } as FileItem
const load = () => renderHook(() => usePreviewLoader({ file: pdf, canPreview: true, isTextual: false, isOfficeRendition: false }))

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
