import { act, render, screen } from '@testing-library/react'
import type { ComponentType } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { onDemand } from './on-demand'

interface Named {
  name: string
}
const Plan: ComponentType<Named> = ({ name }) => <p>plan {name}</p>
const Waiting: ComponentType<Named> = ({ name }) => <p>waiting for {name}</p>

describe('a component that loads on demand', () => {
  it('shows the waiting frame until its code is there', async () => {
    const View = onDemand(async () => Plan, Waiting)
    render(<View name="A1" />)
    expect(screen.getByText('waiting for A1')).toBeInTheDocument()
    expect(await screen.findByText('plan A1')).toBeInTheDocument()
  })

  it('shows at once what was prefetched, and loads it once', async () => {
    const load = vi.fn(async () => Plan)
    const View = onDemand(load, Waiting)
    await View.prefetch()
    render(<View name="A1" />)
    expect(screen.getByText('plan A1')).toBeInTheDocument()
    await act(async () => {})
    expect(load).toHaveBeenCalledOnce()
  })

  it('tries again after a prefetch that failed', async () => {
    const load = vi.fn<() => Promise<ComponentType<Named>>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(Plan)
    const View = onDemand(load, Waiting)
    await View.prefetch()
    render(<View name="A1" />)
    expect(await screen.findByText('plan A1')).toBeInTheDocument()
  })
})
