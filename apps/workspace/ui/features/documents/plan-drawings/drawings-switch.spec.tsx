import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PRODUCT_NAME } from '@/lib/brand'
import type { DrawingsResponse, DrawingView, DrawnVersion } from '@/lib/plan-drawings/wire'
import { copyDrawingsHere, deleteDrawing, readDrawings, saveDrawing } from '@/lib/plan-drawings/client'
import { DrawingsLayer } from './drawings-layer'
import { DrawingsSwitch } from './drawings-switch'
import { keptSame, usePlanDrawings } from './use-plan-drawings'

vi.mock('@/lib/plan-drawings/client', () => ({
  copyDrawingsHere: vi.fn(async () => ({ copied: 1 })),
  deleteDrawing: vi.fn(async () => ({ deleted: true })),
  readDrawings: vi.fn(),
  saveDrawing: vi.fn(async () => ({ drawing: null })),
}))
vi.mock('@/shared/components/PlanDrawing/plan-drawing', () => ({
  PlanDrawingPicture: ({ drawing, isFaded, tag }: { drawing: DrawingView; isFaded: boolean; tag?: string }) => (
    <span data-testid="picture">{[drawing.id, isFaded && 'faded', tag].filter(Boolean).join(' ')}</span>
  ),
}))

const drawing = (id: string, more: Partial<DrawingView> = {}): DrawingView => ({
  id,
  versionId: 'v2',
  page: 1,
  form: 'scene',
  elements: [],
  title: null,
  authorKind: 'person',
  createdBy: 'user_1',
  authorName: 'Anna Berger',
  mine: true,
  mayDelete: true,
  copied: false,
  revision: 1,
  updatedAt: '2026-12-01T10:00:00Z',
  ...more,
})
const version = (more: Partial<DrawnVersion>): DrawnVersion => ({
  documentId: 'doc',
  filename: 'EG_C.pdf',
  versionId: 'v2',
  number: 2,
  code: 'C',
  current: true,
  drawings: 2,
  authors: ['Anna Berger', PRODUCT_NAME],
  ...more,
})
const answer = (more: Partial<DrawingsResponse> = {}): DrawingsResponse => ({
  documentId: 'doc',
  versionId: 'v2',
  mayDraw: true,
  drawings: [drawing('own'), drawing('agent', { authorKind: 'agent', mine: false, authorName: PRODUCT_NAME, title: 'Fluchtweg' }), drawing('elsewhere', { page: 2 })],
  nextCursor: null,
  versions: [version({}), version({ documentId: 'older-doc', versionId: 'v1', code: 'B', current: false, drawings: 1, filename: 'EG_B.pdf' })],
  ...more,
})

const changed = new Set<() => void>()
const room = {
  onDrawingsChanged: (listener: () => void) => {
    changed.add(listener)
    return () => void changed.delete(listener)
  },
}

function Plan() {
  const drawings = usePlanDrawings('doc', { enabled: true, room })
  return (
    <>
      <DrawingsSwitch drawings={drawings} />
      <DrawingsLayer page={1} drawings={drawings} />
      <button onClick={() => drawings.draw(1)}>draw</button>
      <button onClick={() => void drawings.save([{ type: 'freedraw' }])}>save</button>
    </>
  )
}

const pictures = () => screen.queryAllByTestId('picture').map((node) => node.textContent)

beforeEach(() => {
  vi.clearAllMocks()
  changed.clear()
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 1000 })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: 700 })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly told: (entries: { target: Element }[]) => void) {}
      observe(target: Element) {
        this.told([{ target }])
      }
      unobserve() {}
      disconnect() {}
    }
  )
  vi.mocked(readDrawings).mockImplementation(async (id) =>
    id === 'older-doc' ? answer({ documentId: id, versionId: 'v1', drawings: [drawing('old', { versionId: 'v1' })] }) : answer()
  )
})

describe('the drawings on a plan', () => {
  it('shows this page’s drawings, the agent’s with its name, until the switch hides them', async () => {
    render(<Plan />)
    await waitFor(() => expect(pictures()).toEqual(['own', `agent ${PRODUCT_NAME}`]))
    await userEvent.click(screen.getByRole('switch'))
    expect(pictures()).toEqual([])
  })

  it('has no switch on a plan nobody drew on', async () => {
    vi.mocked(readDrawings).mockResolvedValue(answer({ drawings: [], versions: [] }))
    render(<Plan />)
    await waitFor(() => expect(readDrawings).toHaveBeenCalled())
    expect(screen.queryByTestId('plan-drawings-switch')).toBeNull()
  })

  it('lays an older version’s drawings under them, faded, and copies them on request', async () => {
    render(<Plan />)
    await userEvent.click(await screen.findByRole('button', { name: /version|fassung/i }))
    const menu = await screen.findByTestId('plan-drawings-menu')
    const older = within(menu).getByRole('switch', { name: /Index B/ })
    expect(within(menu).queryByText(/copy|übernehmen/i)).toBeNull()
    await userEvent.click(older)
    await waitFor(() => expect(pictures()).toEqual(['old faded Index B', 'own', `agent ${PRODUCT_NAME}`]))
    expect(readDrawings).toHaveBeenLastCalledWith('older-doc', 'v1')
    await userEvent.click(within(menu).getByText(/copy|übernehmen/i))
    expect(copyDrawingsHere).toHaveBeenCalledWith('doc', { from: { documentId: 'older-doc', versionId: 'v1' } })
    await waitFor(() => expect(pictures()).not.toContain('old faded Index B'))
  })

  it('is only the switch where nothing else can be chosen', async () => {
    vi.mocked(readDrawings).mockResolvedValue(answer({ drawings: [drawing('own')], versions: [version({})] }))
    render(<Plan />)
    await screen.findByRole('switch')
    expect(screen.queryByRole('button', { name: /version|fassung/i })).toBeNull()
  })

  it('stands off where only an older version was drawn on, and shows that one when switched on', async () => {
    const versions = answer().versions.filter((one) => !one.current)
    vi.mocked(readDrawings).mockImplementation(async (id) => answer({ drawings: id === 'older-doc' ? [drawing('old', { versionId: 'v1' })] : [], versions }))
    render(<Plan />)
    const all = await screen.findByRole('switch')
    expect(all).not.toBeChecked()
    await userEvent.click(all)
    await waitFor(() => expect(pictures()).toEqual(['old faded Index B']))
    expect(all).toBeChecked()
  })

  it('removes the agent’s drawing after asking', async () => {
    render(<Plan />)
    await userEvent.click(await screen.findByRole('button', { name: /version|fassung/i }))
    await userEvent.click(await screen.findByRole('button', { name: /remove drawing|zeichnung entfernen/i }))
    expect(deleteDrawing).not.toHaveBeenCalled()
    const question = await screen.findByRole('dialog', { name: /this drawing|diese zeichnung/i })
    await userEvent.click(within(question).getByRole('button', { name: /remove|entfernen/i }))
    await waitFor(() => expect(deleteDrawing).toHaveBeenCalledWith('doc', 'agent'))
  })

  it('leaves your own drawing to the canvas while you draw, and saves in place of what you read', async () => {
    render(<Plan />)
    await waitFor(() => expect(pictures()).toHaveLength(2))
    await userEvent.click(screen.getByText('draw'))
    expect(pictures()).toEqual([`agent ${PRODUCT_NAME}`])
    await userEvent.click(screen.getByText('save'))
    expect(saveDrawing).toHaveBeenCalledWith('doc', {
      versionId: 'v2',
      page: 1,
      elements: [{ type: 'freedraw' }],
      replaces: [{ id: 'own', revision: 1 }],
    })
    await waitFor(() => expect(pictures()).toHaveLength(2))
  })

  it('reads again when somebody else draws', async () => {
    render(<Plan />)
    await waitFor(() => expect(pictures()).toHaveLength(2))
    vi.mocked(readDrawings).mockResolvedValue(answer({ drawings: [drawing('new')] }))
    for (const tell of changed) tell()
    await waitFor(() => expect(pictures()).toEqual(['new']))
  })
})

it('keeps the elements of a drawing that did not change, so its picture stays', () => {
  const was = drawing('a')
  const [same, other] = keptSame([was, drawing('b')], [drawing('a'), drawing('b', { revision: 2 })])
  expect(same.elements).toBe(was.elements)
  expect(other.revision).toBe(2)
})
