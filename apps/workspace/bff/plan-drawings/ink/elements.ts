import type { StoredElement } from '../wire'

export type Point = [number, number]

export interface SceneElement {
  id: string
  type: string
  x: number
  y: number
  width: number
  height: number
  angle: number
  strokeColor: string
  backgroundColor: string
  fillStyle: string
  strokeWidth: number
  strokeStyle: string
  roughness: number
  opacity: number
  seed: number
  roundness: { type: number; value?: number } | null
  isDeleted: boolean
  frameId: string | null
  points: Point[]
  pressures: number[]
  simulatePressure: boolean
  isFinished: boolean
  isElbowed: boolean
  startArrowhead: string | null
  endArrowhead: string | null
  text: string
  fontSize: number
  fontFamily: number
  textAlign: string
  lineHeight: number | null
  containerId: string | null
  name: string | null
}

const LARGEST = 1_000_000

const number = (value: unknown, otherwise: number, low = -LARGEST, high = LARGEST): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : otherwise

const word = (value: unknown, otherwise: string): string => (typeof value === 'string' ? value : otherwise)

const wordOrNone = (value: unknown): string | null => (typeof value === 'string' && value ? value : null)

function pointsOf(value: unknown): Point[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((point): Point[] => (Array.isArray(point) ? [[number(point[0], 0), number(point[1], 0)]] : []))
}

function roundnessOf(value: unknown): SceneElement['roundness'] {
  if (typeof value !== 'object' || value === null) return null
  const { type, value: radius } = value as { type?: unknown; value?: unknown }
  return { type: number(type, 0), ...(typeof radius === 'number' && { value: number(radius, 0, 0) }) }
}

/** An element as it was stored, with Excalidraw's own defaults for what it leaves out. */
export function elementOf(stored: StoredElement, index: number): SceneElement {
  return {
    id: word(stored.id, `element-${index}`),
    type: stored.type,
    x: number(stored.x, 0),
    y: number(stored.y, 0),
    width: number(stored.width, 0),
    height: number(stored.height, 0),
    angle: number(stored.angle, 0),
    strokeColor: word(stored.strokeColor, '#1e1e1e'),
    backgroundColor: word(stored.backgroundColor, 'transparent'),
    fillStyle: word(stored.fillStyle, 'solid'),
    strokeWidth: number(stored.strokeWidth, 2, 0.25, 100),
    strokeStyle: word(stored.strokeStyle, 'solid'),
    roughness: number(stored.roughness, 1, 0, 5),
    opacity: number(stored.opacity, 100, 0, 100),
    seed: number(stored.seed, index + 1, 1, 2 ** 31),
    roundness: roundnessOf(stored.roundness),
    isDeleted: stored.isDeleted === true,
    frameId: wordOrNone(stored.frameId),
    points: pointsOf(stored.points),
    pressures: Array.isArray(stored.pressures) ? stored.pressures.map((pressure) => number(pressure, 0.5, 0, 1)) : [],
    simulatePressure: stored.simulatePressure === true,
    isFinished: Boolean(stored.lastCommittedPoint),
    isElbowed: stored.elbowed === true,
    startArrowhead: wordOrNone(stored.startArrowhead),
    endArrowhead: stored.endArrowhead === undefined ? 'arrow' : wordOrNone(stored.endArrowhead),
    text: word(stored.text, ''),
    fontSize: number(stored.fontSize, 20, 1, 2000),
    fontFamily: number(stored.fontFamily, 5),
    textAlign: word(stored.textAlign, 'left'),
    lineHeight: typeof stored.lineHeight === 'number' ? number(stored.lineHeight, 1.25, 0.5, 10) : null,
    containerId: wordOrNone(stored.containerId),
    name: wordOrNone(stored.name),
  }
}
