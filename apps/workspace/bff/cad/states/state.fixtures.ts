import { PIECE_FORMAT, UNITS_PER_METRE, cadPiece, cadStateFrame, type CadPiece, type CadStateFrame } from './piece'

export const GROUND = { index: 0, name: 'Erdgeschoss', elevation: 0, globalId: null }
export const UPPER = { index: 1, name: '1. Obergeschoss', elevation: 3.2, globalId: null }
export const PAINT = 'A8563212-8992-8E41-9157-7EE527D315A4'
export const GLASS = '0507DBA4-9801-442A-95B6-EE021AF04D56'
export const WALL = '4F53768D-3A99-44E4-ADEC-3E51FB371581'
export const WINDOW = 'D860AACF-9159-48AA-9BAA-B984B20B297B'
export const ROOM = '833F5E72-9D9B-48AC-8DA7-8F1F823FA5E8'

export const frame = (given: Partial<CadStateFrame> = {}): CadStateFrame =>
  cadStateFrame.parse({
    format: PIECE_FORMAT,
    projectName: 'Haus am Hang',
    project: null,
    site: null,
    building: null,
    north: Math.PI / 2,
    storeys: [UPPER, GROUND],
    hidden: [],
    surfaces: {
      [PAINT]: { name: 'Putz weiß', color: [0.9, 0.9, 0.9], transparency: 0 },
      [GLASS]: { name: 'Glas', color: [0.6, 0.8, 0.9], transparency: 0.7 },
    },
    ...given,
  })

const BOX_FACES = [
  [0, 2, 3, 1],
  [4, 5, 7, 6],
  [0, 1, 5, 4],
  [2, 6, 7, 3],
  [0, 4, 6, 2],
  [1, 3, 7, 5],
]

/** A box in metres, from one corner to the other; the surface of each face by its place in the piece. */
export function box(from: readonly number[], to: readonly number[], surface: (face: number) => number = () => 0): CadPiece['bodies'][number] {
  const corner = (at: number) => [0, 1, 2].map((axis) => Math.round(((at >> axis) & 1 ? to : from)[axis] * UNITS_PER_METRE))
  return {
    points: Array.from({ length: 8 }, (_, at) => corner(at)).flat(),
    faces: BOX_FACES.map((ring, at) => ({ surface: surface(at), rings: [ring] })),
  }
}

export const piece = (guid: string, given: Partial<CadPiece> = {}): CadPiece =>
  cadPiece.parse({
    format: PIECE_FORMAT,
    guid,
    type: 'Wall',
    elementId: 'AW_01',
    story: 0,
    ifcType: 'IfcWall',
    attributes: {},
    properties: [],
    quantities: {},
    materials: [],
    host: null,
    surfaces: [PAINT],
    bodies: [box([0, 0, 0], [5, 0.3, 3])],
    ...given,
  })
