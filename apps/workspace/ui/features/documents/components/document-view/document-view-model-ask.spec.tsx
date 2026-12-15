import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render, waitFor } from '@testing-library/react'
import { askFrameOn, dropAskFrame, type AskedElement } from '@/features/chat/ask-frame'
import { openCanvasFocus } from '@/features/chat/lib/canvas-bridge'
import { useFilePreviewStore } from '../../stores/file-preview-store'
import { DocumentView } from './document-view'
import { mockFile } from './document-view.fixtures'

const asked = vi.hoisted(() => ({ ask: undefined as ((element: AskedElement) => void) | null | undefined }))
vi.mock('@/features/bim/model-view', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/features/bim/model-view')>()
  return {
    ...real,
    useModelViewController: (options: Parameters<typeof real.useModelViewController>[0]) => {
      asked.ask = options.ask
      return real.useModelViewController(options)
    },
  }
})
vi.mock('@/features/bim/components/model-view', () => ({ ModelView: () => <div data-testid="model-view" /> }))
vi.mock('@/features/bim/hooks/use-bim-model', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useProjectBimModels: () => ({ data: null, isLoading: false, error: null, reload: () => {} }),
  useDocumentBimModel: () => ({ data: null, isLoading: false, error: null, reload: () => {} }),
}))
const nav = vi.hoisted(() => ({ push: vi.fn<(href: string) => void>() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/files',
  useSearchParams: () => new URLSearchParams(),
}))

const MODEL = { ...mockFile, id: 'doc-ifc', filename: 'Haus-A.ifc', displayName: null, contentType: 'application/octet-stream' }
const DOOR: AskedElement = { globalId: '2O2Fr$t4X7Zf8NOew3FLOH', name: 'Tür T03', ifcClass: 'IfcDoor', storey: 'EG' }

afterEach(() => {
  dropAskFrame()
  useFilePreviewStore.setState({ file: null, mode: 'modal', hidden: false })
  asked.ask = undefined
  vi.restoreAllMocks()
})

describe('„Ask" about an element of a model', () => {
  it("on a page, opens the person's conversation about the model beside the view, carrying the element", async () => {
    const threads: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.endsWith('/thread')) threads.push(url)
      return { ok: true, status: 200, json: async () => ({ conversationId: 'conv-ifc' }) } as Response
    })
    render(<DocumentView placement="page" file={MODEL} projectId="proj-1" />)
    act(() => asked.ask?.(DOOR))

    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/app/projects/proj-1/chat?session=conv-ifc'))
    expect(threads).toEqual(['/api/documents/doc-ifc/thread'])
    expect(askFrameOn('doc-ifc')).toMatchObject({ element: DOOR })
  })

  it('beside the chat, holds the element for the question typed there', () => {
    useFilePreviewStore.setState({ file: MODEL, mode: 'peek', hidden: false })
    render(<DocumentView placement="beside" file={MODEL} projectId="proj-1" />)
    act(() => asked.ask?.(DOOR))

    expect(openCanvasFocus()).toMatchObject({ documentId: 'doc-ifc', fileName: 'Haus-A.ifc', region: null, element: DOOR })
  })

  it('is not offered to someone who may not chat in the project', () => {
    render(<DocumentView placement="page" file={MODEL} projectId="proj-1" lifecyclePermissions={['project:view']} />)

    expect(asked.ask).toBeNull()
  })
})
