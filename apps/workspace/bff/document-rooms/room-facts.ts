import type { RoomUse, RoomView } from './wire'

const OUTDOOR_USES: ReadonlySet<RoomUse | null> = new Set<RoomUse | null>(['balcony', 'terrace', 'outside'])
const OUTDOOR_NAME = /balkon|loggia|terrass|balcon|terrace/i
const PRINTED_AREA = /(\d{1,3}(?:\.\d{3})+|\d{1,5})[.,](\d{1,3})\s?(?:m²|m2|qm)/i
const SAME = 1e-9

export interface PrintedArea {
  value: number
  resolution: number
}

export const roundArea = (value: number): number => Math.round(value * 100) / 100

export function outdoor(room: Pick<RoomView, 'use' | 'name'>): boolean {
  return OUTDOOR_USES.has(room.use) || OUTDOOR_NAME.test(room.name ?? '')
}

export function printedArea(room: Pick<RoomView, 'printedArea'>): PrintedArea | null {
  const found = room.printedArea ? PRINTED_AREA.exec(room.printedArea) : null
  return found ? { value: Number(`${found[1].replaceAll('.', '')}.${found[2]}`), resolution: 10 ** -found[2].length } : null
}

export function stampAgrees(area: number, stamp: PrintedArea): boolean {
  return Math.abs(roundArea(area) - stamp.value) <= stamp.resolution / 2 + SAME
}
