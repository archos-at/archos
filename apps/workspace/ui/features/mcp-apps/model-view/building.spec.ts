import { expect, it } from 'vitest'
import type { ShapePart } from '@/lib/bim/model-shape-wire'
import { buildingIn } from './building'
import { FIRST_LOOK, framing, type Box } from './camera'

const WHOLE: Box = [0, 0, 0, 10, 3, 8]
const element = (globalId: string) => ({ globalId, ifcType: 'IfcWall', box: WHOLE })
const PART = { whole: WHOLE, box: WHOLE, elements: [element('w-0'), element('w-1'), element('w-2')], corners: new Uint16Array(12), triangles: new Uint32Array(3), lines: new Uint32Array(2) } as unknown as ShapePart

/** A context that answers one element number, but only out of a buffer the canvas does not blend. */
function contextWith(slot: number) {
  let bound: unknown = null
  const own: Record<string, unknown> = {
    FRAMEBUFFER: 'FRAMEBUFFER',
    bindFramebuffer: (_target: unknown, buffer: unknown) => (bound = buffer),
    getProgramParameter: () => true,
    readPixels: (...args: unknown[]) => (args[6] as Uint8Array).set([bound === null ? 99 : slot, 0, 1, 255]),
  }
  const context = new Proxy(own, { get: (held, name: string) => held[name] ?? (/^[A-Z]/.test(name) ? name : () => ({ made: name })) })
  return { context, drawsInto: () => bound }
}

it('reads the picked element from a buffer that blends no two element numbers, and gives the canvas back', () => {
  const { context, drawsInto } = contextWith(2)
  const canvas = { width: 200, height: 100, clientWidth: 100, getContext: () => context } as unknown as HTMLCanvasElement
  const building = buildingIn(canvas)
  building?.add(PART)
  const picked = building?.at(50, 25, { camera: framing(WHOLE, 2, FIRST_LOOK), cut: null, line: [0, 0, 0, 255] })
  expect(picked?.globalId).toBe('w-2')
  expect(drawsInto()).toBeNull()
})
