import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'

import { buildModelQuery, parseModelView, type BimModelView } from '@/features/bim/lib/model-link'
import { dropModelView, onModelViewHanded, readModelView } from '@/features/bim/lib/model-view-handoff'
import type { BimModelHeaderView } from '@/features/bim/lib/model-header'
import type { FileItem } from '../file-types'
import { modelFile } from '../lib/model-file'
import { useModelLink } from './use-model-link'

const routerReplace = vi.fn()
let search = new URLSearchParams()
let projectModels: BimModelHeaderView[] | null = []
const toastError = vi.fn()
vi.mock('sonner', () => ({ toast: { error: (...a: unknown[]) => toastError(...a) } }))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: routerReplace, push: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/app/projects/p1/files',
  useSearchParams: () => search,
}))

vi.mock('@/features/bim/hooks/use-project-bim-models', () => ({
  useProjectBimModels: (projectId: string | null) => ({
    data: projectId ? projectModels : null,
    isLoading: false,
    error: null,
    reload: () => {},
  }),
}))

function header(overrides: Partial<BimModelHeaderView>): BimModelHeaderView {
  return {
    id: 'm-1',
    documentId: 'doc-1',
    projectId: 'p1',
    filename: 'Haus-A.ifc',
    displayName: null,
    status: 'ready',
    schemaVersion: 'IFC4',
    elementCount: 10,
    errorMessage: null,
    arrivedAt: '2026-01-01T00:00:00.000Z',
    summary: null,
    ...overrides,
  } as BimModelHeaderView
}

const LISTED = modelFile(header({}))

function linkTo(view: BimModelView, extra = ''): void {
  search = new URLSearchParams(`${buildModelQuery(view).slice(1)}${extra}`)
}

function useLink(files: readonly FileItem[], openId: string | null, open: (file: FileItem) => void) {
  return useModelLink({ enabled: true, files, projectId: 'p1', openId, open })
}

beforeEach(() => {
  routerReplace.mockReset()
  toastError.mockReset()
  projectModels = []
  for (const id of ['doc-1', 'doc-2', 'doc-9']) dropModelView(id)
})

describe('useModelLink', () => {
  it('opens a model the file list holds, by its name', () => {
    linkTo({ model: 'Haus-A.ifc' })
    const open = vi.fn()
    renderHook(() => useLink([LISTED], null, open))
    expect(open).toHaveBeenCalledWith(LISTED)
    expect(readModelView('doc-1').model).toBeUndefined()
  })

  it('finds a model the list does not hold through the project lookup', () => {
    projectModels = [header({ id: 'm-9', documentId: 'doc-9', filename: 'Nebengebäude.ifc' })]
    linkTo({ model: 'Nebengebäude.ifc' })
    const open = vi.fn()
    renderHook(() => useLink([], null, open))
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: 'doc-9', filename: 'Nebengebäude.ifc' }))
  })

  it('opens the newest model for a name nothing matches, and keeps the name so the view can say so', () => {
    projectModels = [
      header({ id: 'm-1', documentId: 'doc-1', filename: 'Alt.ifc', arrivedAt: '2026-01-01T00:00:00.000Z' }),
      header({ id: 'm-2', documentId: 'doc-2', filename: 'Neu.ifc', arrivedAt: '2026-06-01T00:00:00.000Z' }),
    ]
    linkTo({ model: 'Gone.ifc' })
    const open = vi.fn()
    renderHook(() => useLink([], null, open))
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: 'doc-2' }))
    expect(readModelView('doc-2').model).toBe('Gone.ifc')
  })

  it('says so when the link names a model and the project has none', () => {
    linkTo({ model: 'Gone.ifc', storey: 'OG' })
    const open = vi.fn()
    renderHook(() => useLink([], null, open))
    expect(open).not.toHaveBeenCalled()
    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/Modell|model/), { id: 'link-gone' })
    expect(routerReplace).toHaveBeenCalledWith('/app/projects/p1/files', { scroll: false })
  })

  it('hands the tab, storey, highlights, annotation and camera over to the view', () => {
    const query = `${buildModelQuery({
      model: 'Haus-A.ifc',
      tab: 'quantities',
      storey: 'OG',
      mark: 'mark-1',
      highlights: [{ status: 'fail', globalIds: ['g-1', 'g-2'] }],
    }).slice(1)}&view=north&proj=ortho`
    search = new URLSearchParams(query)
    renderHook(() => useLink([LISTED], null, vi.fn()))
    const handed = readModelView('doc-1')
    expect(handed).toEqual({ ...parseModelView(query), model: undefined })
    expect(handed).toMatchObject({
      tab: 'quantities',
      storey: 'OG',
      mark: 'mark-1',
      highlights: [{ status: 'fail', globalIds: ['g-1', 'g-2'] }],
    })
    expect(handed.camera).toMatchObject({ view: 'north', orthographic: true })
  })

  it('strips the link down to ?doc=<id> once the model is open', () => {
    linkTo({ model: 'Haus-A.ifc', storey: 'OG' }, '&doc=doc-1')
    const { rerender } = renderHook(({ openId }: { openId: string | null }) => useLink([LISTED], openId, vi.fn()), {
      initialProps: { openId: null as string | null },
    })
    expect(routerReplace).not.toHaveBeenCalled()
    rerender({ openId: 'doc-1' })
    expect(routerReplace).toHaveBeenCalledWith('/app/projects/p1/files?doc=doc-1', { scroll: false })
  })

  it('applies a second link to the model already open', () => {
    const handed: string[] = []
    const stop = onModelViewHanded((documentId) => handed.push(documentId))
    const open = vi.fn()
    linkTo({ model: 'Haus-A.ifc', storey: 'EG' })
    const { rerender } = renderHook(() => useLink([LISTED], 'doc-1', open))
    dropModelView('doc-1')

    linkTo({ model: 'Haus-A.ifc', storey: 'OG' })
    rerender()
    stop()
    expect(handed).toEqual(['doc-1', 'doc-1'])
    expect(readModelView('doc-1').storey).toBe('OG')
    expect(open).toHaveBeenCalledTimes(2)
  })
})
