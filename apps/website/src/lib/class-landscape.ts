import { classify, type Building, type ClassId } from './building-class'

export const DEPTH = 12
export const SHORTEST = 6
export const TALLEST = 9
export const LENGTH_STEP = 0.5
const USUAL_STOREY = 3
const LOWEST_STOREY = 2.4
const HIGHEST_STOREY = 5

const clamp = (value: number, least: number, most: number): number => Math.min(most, Math.max(least, value))
const toStep = (length: number): number => Math.round(length / LENGTH_STEP) * LENGTH_STEP

export const storeyHeight = ({ storeys, escapeLevel }: Building): number =>
  storeys > 1 && escapeLevel > 0 ? clamp(escapeLevel / (storeys - 1), LOWEST_STOREY, HIGHEST_STOREY) : USUAL_STOREY

export const lengthOf = ({ grossFloorArea, storeys }: Building): number => grossFloorArea / storeys / DEPTH

export function resized(building: Building, length: number, storeys: number): Building {
  const kept = clamp(Math.round(storeys), 1, TALLEST)
  return {
    ...building,
    storeys: kept,
    escapeLevel: Math.round(storeyHeight(building) * (kept - 1) * 100) / 100,
    grossFloorArea: Math.round(Math.max(SHORTEST, toStep(length)) * DEPTH * kept),
  }
}

export interface Zone {
  id: ClassId
  storey: number
  from: number
  to: number
}

export function zonesOf(building: Building, longest: number): Zone[] {
  const zones: Zone[] = []
  for (let storey = 1; storey <= TALLEST; storey += 1) {
    let zone: Zone = { id: classify(resized(building, SHORTEST, storey)), storey, from: 0, to: longest }
    for (let length = SHORTEST + LENGTH_STEP; length <= longest; length += LENGTH_STEP) {
      const id = classify(resized(building, length, storey))
      if (id === zone.id) continue
      zones.push({ ...zone, to: length - LENGTH_STEP })
      zone = { id, storey, from: length - LENGTH_STEP, to: longest }
    }
    zones.push(zone)
  }
  return zones
}

export interface Edge {
  way: 'higher' | 'lower' | 'longer' | 'shorter'
  id: ClassId
  length: number
}

const FARTHEST = 80

export function edgesOf(building: Building): Edge[] {
  const current = classify(building)
  const length = lengthOf(building)
  const edges: Edge[] = []
  const step = (way: Edge['way'], next: Building, at: number): boolean => {
    const id = classify(next)
    if (id !== current) edges.push({ way, id, length: at })
    return id !== current
  }
  if (building.storeys > 1) step('lower', resized(building, length, building.storeys - 1), length)
  if (building.storeys < TALLEST) step('higher', resized(building, length, building.storeys + 1), length)
  for (let at = toStep(length) - LENGTH_STEP; at >= SHORTEST; at -= LENGTH_STEP) {
    if (step('shorter', resized(building, at, building.storeys), at)) break
  }
  for (let at = toStep(length) + LENGTH_STEP; at <= FARTHEST; at += LENGTH_STEP) {
    if (step('longer', resized(building, at, building.storeys), at)) break
  }
  return edges
}

export interface Stage {
  width: number
  height: number
}

export const STAGE: Stage = { width: 1216, height: 580 }

const GROUND = 44
const SKY = 34
const NEIGHBOUR = 5
const round = (value: number): number => Math.round(value * 10) / 10

export interface Frame {
  scale: number
  left: number
  ground: number
  longest: number
}

export function frameOf(building: Building, { width, height }: Stage): Frame {
  const scale = (height - GROUND - SKY) / (TALLEST * storeyHeight(building))
  const left = Math.min(NEIGHBOUR * scale + 28, width * 0.12)
  return { scale, left, ground: height - GROUND, longest: Math.floor((width - left) / scale / LENGTH_STEP) * LENGTH_STEP }
}

export function cornerOf(building: Building, stage: Stage): { x: number; y: number } {
  const { scale, left, ground, longest } = frameOf(building, stage)
  return {
    x: left + Math.min(lengthOf(building), longest) * scale,
    y: ground - Math.min(building.storeys, TALLEST) * storeyHeight(building) * scale,
  }
}

export function sizeAt(building: Building, stage: Stage, x: number, y: number): Building {
  const { scale, left, ground, longest } = frameOf(building, stage)
  const length = Math.min((x - left) / scale, longest)
  return resized(building, length, (ground - y) / (storeyHeight(building) * scale))
}

const box = (kind: string, x: number, y: number, width: number, height: number): string =>
  `<rect class="${kind}" x="${round(x)}" y="${round(y)}" width="${round(width)}" height="${round(height)}"/>`
const path = (kind: string, d: string): string => `<path class="${kind}" d="${d}"/>`
const text = (kind: string, x: number, y: number, value: string, anchor = 'start'): string =>
  `<text class="${kind}" x="${round(x)}" y="${round(y)}" text-anchor="${anchor}">${value}</text>`

const LABEL = 70

function zoneLabels(zones: readonly Zone[], names: Record<ClassId, string>, current: ClassId, place: (zone: Zone) => { x: number; y: number }): string {
  const byClass = new Map<ClassId, Zone[]>()
  for (const zone of zones) byClass.set(zone.id, [...(byClass.get(zone.id) ?? []), zone])
  return [...byClass.entries()]
    .map(([id, own]) => {
      const middle = own.reduce((sum, zone) => sum + zone.storey, 0) / own.length
      const nearest = own.toSorted((a, b) => Math.abs(a.storey - middle) - Math.abs(b.storey - middle) || b.to - a.to)[0]
      const { x, y } = place(nearest)
      return text(id === current ? 'land-name land-name-current' : 'land-name', x, y, names[id], 'end')
    })
    .join('')
}

export interface LandscapeCopy {
  short: Record<ClassId, string>
  level: string
  length: string
}

export function landscapeDrawing(building: Building, stage: Stage, copy: LandscapeCopy): string {
  const { scale, left, ground, longest } = frameOf(building, stage)
  const band = storeyHeight(building) * scale
  const current = classify(building)
  const zones = zonesOf(building, longest)
  const corner = cornerOf(building, stage)
  const right = (zone: Zone): number => (zone.to === longest ? stage.width : left + zone.to * scale)
  const isOpen = (zone: Zone): boolean => {
    const from = zone.storey > building.storeys ? left + zone.from * scale : Math.max(left + zone.from * scale, corner.x)
    return right(zone) - from > LABEL
  }
  const areas = zones.map((zone) => {
    const x = zone.from === 0 ? 0 : left + zone.from * scale
    const kind = `land-zone land-${zone.id}${zone.id === current ? ' land-current' : ''}`
    return box(kind, x, ground - zone.storey * band, right(zone) - x, band + 0.5)
  })
  const sky = box(`land-zone land-high_rise${current === 'high_rise' ? ' land-current' : ''}`, 0, 0, stage.width, ground - TALLEST * band + 0.5)
  const floors = Array.from({ length: Math.min(building.storeys, TALLEST) - 1 }, (_, i) => ground - (i + 1) * band)
  const top = floors.at(-1) ?? ground
  const mark = left - 14
  const next = building.position === 'freestanding' ? '' : box('land-neighbour', left - 22 - NEIGHBOUR * scale * 0.6, corner.y + band * 0.3, NEIGHBOUR * scale * 0.6 - 6, ground - corner.y - band * 0.3)
  const units = building.position === 'terraced' ? Array.from({ length: 3 }, (_, i) => left + ((corner.x - left) * (i + 1)) / 4) : []
  return [
    sky,
    ...areas,
    zoneLabels(zones.filter(isOpen), copy.short, current, (zone) => ({ x: right(zone) - 14, y: ground - (zone.storey - 0.5) * band + 8 })),
    next,
    box('land-house', left, corner.y, corner.x - left, ground - corner.y),
    path('land-floor', floors.map((y) => `M${round(left)} ${round(y)}H${round(corner.x)}`).join('')),
    path('land-floor', units.map((x) => `M${round(x)} ${round(corner.y)}V${round(ground)}`).join('')),
    path('land-ground', `M0 ${ground}H${stage.width}`),
    path('land-level', `M${mark} ${ground}V${round(top)}M${mark - 5} ${ground}H${mark + 5}M${mark - 5} ${round(top)}H${mark + 5}M${round(left)} ${round(top)}H${round(corner.x)}`),
    text('land-measure', left + 8, top - 8, copy.level),
    text('land-size', left, ground + 27, copy.length),
  ].join('')
}
