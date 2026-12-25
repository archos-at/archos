import { archive, ARCHIVE_POSE } from './archive'
import { drawingOf, type Colours, type Pose } from './drawing'
import { house } from './house'
import { COLOUR_TOKENS, svgPen } from './pens'
import { POSES } from './poses'

/** The still picture of each visual: what stands there before its script runs, and without it. */
export const POSTERS = {
  revision: { width: 1100, height: 900, building: house, pose: POSES.closed },
  sources: { width: 1000, height: 640, building: archive, pose: ARCHIVE_POSE },
  clearance: { width: 1000, height: 640, building: house, pose: POSES.section },
  model: { width: 1000, height: 800, building: house, pose: POSES.exploded },
  'way-out': { width: 1400, height: 520, building: house, pose: POSES.ground },
  'way-out-upright': { width: 700, height: 1080, building: house, pose: POSES.groundUpright },
} as const

export type PosterName = keyof typeof POSTERS

export function posterSvg(name: PosterName, colour: (token: string) => string): string {
  const { width, height, building, pose } = POSTERS[name]
  const colours = Object.fromEntries(Object.entries(COLOUR_TOKENS).map(([key, token]) => [key, colour(token)])) as Record<keyof Colours, string>
  const metre = width / (pose as Pose).across
  const { pen, markup } = svgPen(metre, width / 2, height / 2)
  drawingOf(building).draw(pen, pose, colours, metre)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${markup()}</svg>`
}
