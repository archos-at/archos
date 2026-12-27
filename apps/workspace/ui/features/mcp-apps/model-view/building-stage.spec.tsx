import { expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@/test-utils'
import type { ShapePart } from '@/lib/bim/model-shape-wire'
import { specApp } from '../host/spec-app'
import { BuildingStage } from './building-stage'

const PART = { whole: [0, 0, 0, 10, 3, 8], box: [0, 0, 0, 10, 3, 8], storeys: [], leftOut: 0, elements: [] } as unknown as ShapePart

let readable = 0
vi.mock('./building', () => ({ buildingIn: () => ({ add: vi.fn(), paint: vi.fn(), draw: vi.fn(), at: () => null }) }))
vi.mock('./shape-parts', () => ({
  buildingParts: async function* () {
    for (let part = 0; part < readable; part += 1) yield PART
    throw new Error('the next part failed')
  },
}))

function shows() {
  const onUndrawn = vi.fn()
  render(
    <BuildingStage app={specApp(() => ({ content: [] })).app} modelId="m-1" file="House.ifc" hostContext={undefined} marked={new Map()} picked={null} storey={null} onStorey={vi.fn()} onPick={vi.fn()} onUndrawn={onUndrawn} />,
  )
  return onUndrawn
}

it('says that a building which stopped loading halfway is not the whole one', async () => {
  readable = 2
  const onUndrawn = shows()
  expect(await screen.findByTestId('model-cut-short')).toHaveTextContent('Only part of the building')
  expect(screen.getByTestId('model-stage')).toHaveAttribute('data-parts', '2')
  expect(onUndrawn).not.toHaveBeenCalled()
})

it('gives up on a building of which nothing loaded', async () => {
  readable = 0
  const onUndrawn = shows()
  await waitFor(() => expect(onUndrawn).toHaveBeenCalled())
  expect(screen.queryByTestId('model-cut-short')).toBeNull()
})
