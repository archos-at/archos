import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bimCopy } from '@/i18n/namespaces/bim'
import { useTranslations } from '@/i18n'
import type { FiledState } from '@/lib/bim/types'
import { render } from '@/test-utils'
import { useDrawnState } from '../hooks/use-newer-state'
import { ModelStand } from './model-stand'
import { model } from './model-view.fixtures'
import type { ModelViewController } from './use-model-view-controller'

const told = vi.hoisted(() => ({ change: () => undefined as void }))
vi.mock('@/features/realtime/use-shelf-live', () => ({
  useShelfLive: (_shelf: unknown, onChange: () => void) => {
    told.change = onChange
  },
}))

const reload = vi.fn()
const ANNA: FiledState = { version: 1, at: new Date().toISOString(), by: 'Anna' }
const BEN: FiledState = { version: 2, at: new Date().toISOString(), by: 'Ben' }

function Stand({ filed, modelId = 'm-1' }: { filed: FiledState | null; modelId?: string | null }) {
  const t = useTranslations(bimCopy)
  return <ModelStand model={{ t, locale: 'en', model: model({ filed }), modelId, projectId: 'p1', lookup: { reload } } as unknown as ModelViewController} />
}

const serve = (over: Parameters<typeof model>[0]) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ models: [model(over)] }))

afterEach(() => {
  vi.restoreAllMocks()
  reload.mockClear()
})

describe('from when the shown model is', () => {
  it('says the time, the person and that it is current', () => {
    render(<Stand filed={ANNA} />)
    expect(screen.getByTestId('model-stand').textContent).toMatch(/^As of \d.*, Anna · current$/)
  })

  it('names the day of an older state, and no person who is unknown', () => {
    render(<Stand filed={{ version: 3, at: '2025-03-04T12:00:00.000Z', by: null }} />)
    expect(screen.getByTestId('model-stand').textContent).toBe('As of 4 Mar 2025 · current')
  })

  it('offers a newer state once it was read, and does not swap it in by itself', async () => {
    serve({ filed: BEN, status: 'extracting' })
    render(<Stand filed={ANNA} />)
    act(() => told.change())
    await waitFor(() => expect(screen.getByTestId('model-stand').textContent).toContain('reading a newer state'))
    expect(screen.queryByRole('button')).not.toBeInTheDocument()

    serve({ filed: BEN })
    act(() => told.change())
    fireEvent.click(await screen.findByRole('button', { name: 'Show newest' }))
    expect(screen.getByTestId('model-stand').textContent).not.toContain('current')
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('says nothing while there is no model to speak of', () => {
    render(<Stand filed={ANNA} modelId={null} />)
    expect(screen.queryByTestId('model-stand')).not.toBeInTheDocument()
  })
})

it('reads the drawing again when the same model moves to another state, and only then', () => {
  const again = vi.fn()
  const Drawn = ({ id, version }: { id: string | null; version: number }) => {
    useDrawnState(id, version, again)
    return null
  }
  const { rerender } = render(<Drawn id="m-1" version={1} />)
  rerender(<Drawn id="m-1" version={1} />)
  rerender(<Drawn id="m-2" version={4} />)
  expect(again).not.toHaveBeenCalled()
  rerender(<Drawn id="m-2" version={5} />)
  expect(again).toHaveBeenCalledTimes(1)
})
