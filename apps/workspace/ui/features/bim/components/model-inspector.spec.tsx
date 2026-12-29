import { describe, expect, it, mock } from 'bun:test'
import { render, screen } from '@testing-library/react'
import type { BimElementDetail } from '../hooks/use-bim-model'
import { ModelInspector } from './model-inspector'

const wall = {
  globalId: 'wall-1',
  ifcType: 'IfcWall',
  name: 'Wall north',
  storeyName: 'Level 1',
  tag: null,
  materials: [],
  quantities: {},
  properties: {},
  classifications: [],
  predefinedType: null,
  typeName: null,
} as unknown as BimElementDetail

const props = {
  error: null,
  projectId: null,
  modelFilename: null,
  onClose: mock(),
  onHide: mock(),
  sheet: { placement: 'side' as const, collapse: { snap: 'peek' as const, onSnapChange: mock(), expandLabel: 'open', collapseLabel: 'close' } },
}

describe('ModelInspector', () => {
  it('keeps the last element in its place, out of reach, while the next one is read', () => {
    const { rerender } = render(<ModelInspector {...props} element={wall} isLoading={false} />)

    rerender(<ModelInspector {...props} element={null} isLoading />)

    expect(screen.getByRole('heading', { name: 'Wall north' })).toBeTruthy()
    expect(document.querySelector('[aria-busy="true"]')?.hasAttribute('inert')).toBe(true)
  })

  it('does not bring an element back after one that was not there', () => {
    const { rerender } = render(<ModelInspector {...props} element={wall} isLoading={false} />)

    rerender(<ModelInspector {...props} element={null} isLoading={false} />)
    rerender(<ModelInspector {...props} element={null} isLoading />)

    expect(screen.queryByRole('heading', { name: 'Wall north' })).toBeNull()
  })
})
