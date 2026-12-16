import { describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import type { Drawing2D } from '@ifc-lite/drawing-2d'
import type { RendererLike } from '../components/ifc-viewer-canvas-helpers'
import { usePlanExport } from './use-plan-export'

const drawing = {
  config: { plane: { axis: 'y', position: 1, flipped: false } },
  bounds: { min: { x: 0, y: 0 }, max: { x: 4, y: 3 } },
  cutPolygons: [],
  lines: [{ line: { start: { x: 0, y: 0 }, end: { x: 4, y: 0 } }, category: 'cut', visibility: 'visible', entityId: 9, ifcType: 'IfcWall', modelIndex: 0 }],
  planSymbols: [],
} as unknown as Drawing2D
vi.mock('../lib/plan-drawing', () => ({ drawPlan: async () => drawing }))

const renderer = {
  getScene: () => ({ getEntityBoundingBox: () => ({ min: { x: 0, y: 0, z: 0 }, max: { x: 4, y: 2.5, z: 3 } }) }),
} as unknown as RendererLike

describe('usePlanExport', () => {
  it('writes the DXF in the code page it declares, rooms named with their area', async () => {
    const onPlan = vi.fn()
    renderHook(() =>
      usePlanExport({
        rendererRef: { current: renderer },
        openingsRef: { current: null },
        request: { nonce: 1, format: 'dxf', title: 'Haus', onPlan },
        cutMetres: 1,
        hidden: null,
        rooms: [{ globalId: 'k', name: 'Küche', area: '12,00 m²' }],
        elements: [{ globalId: 'k', expressId: 1, ifcType: 'IfcSpace', name: 'Küche', storeyName: 'EG' }],
      })
    )
    await waitFor(() => expect(onPlan).toHaveBeenCalled())
    const bytes = new Uint8Array(await (onPlan.mock.calls[0]![0] as Blob).arrayBuffer())
    const text = new TextDecoder('windows-1252').decode(bytes)
    expect(text).toContain('ANSI_1252')
    expect(text).toContain('IFC-ROOMS')
    expect(text).toContain('Küche')
    expect(text).toContain('12,00 m²')
    expect(bytes).not.toContain(0xc3)
  })
})
