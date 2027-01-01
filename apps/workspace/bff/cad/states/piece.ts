import { z } from 'zod'

export const PIECE_FORMAT = 1
/** Points travel as whole tenths of a millimetre, so that the noise of a floating-point kernel is no change. */
export const UNITS_PER_METRE = 10_000

export const MAX_PIECE_BYTES = 8 * 1024 * 1024
const MOST_ELEMENTS = 100_000

const guid = z.string().regex(/^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$/)
const ifcId = z.string().regex(/^[0-3][0-9A-Za-z_$]{21}$/)
export const contentHash = z.string().regex(/^[0-9a-f]{64}$/)
const name = z.string().max(1000)

const ring = z.array(z.number().int().nonnegative()).min(3)
const face = z.strictObject({ surface: z.number().int().min(-1), rings: z.array(ring).min(1) })
const body = z.strictObject({
  points: z.array(z.number().int().safe()),
  faces: z.array(face),
})

const classification = z.strictObject({ system: name, edition: name, code: name, name })
const property = z.strictObject({ set: name, name, valueType: name, value: z.string().max(10_000), enumerated: z.boolean() })

export const cadPiece = z.strictObject({
  format: z.literal(PIECE_FORMAT),
  guid,
  type: name,
  elementId: name.nullable(),
  story: z.number().int().nullable(),
  ifcType: name.nullable(),
  attributes: z.record(name, z.string().max(10_000)),
  properties: z.array(property).max(2000),
  quantities: z.record(name, z.number()),
  materials: z.array(name).max(200),
  host: guid.nullable(),
  surfaces: z.array(guid).max(2000),
  bodies: z.array(body).max(20_000),
  classifications: z.array(classification).max(200).optional().describe('Absent where the machine did not read them.'),
})
export type CadPiece = z.output<typeof cadPiece>

const share = z.number().min(0).max(1)

/** What the elements of one state have in common: storeys, colours, and where the building stands. */
export const cadStateFrame = z.strictObject({
  format: z.literal(PIECE_FORMAT),
  projectName: name,
  project: ifcId.nullable(),
  site: ifcId.nullable(),
  building: ifcId.nullable(),
  north: z.number().nullable(),
  storeys: z.array(z.strictObject({ index: z.number().int(), name, elevation: z.number(), globalId: ifcId.nullable() })).max(500),
  hidden: z.array(guid).max(MOST_ELEMENTS),
  surfaces: z.record(guid, z.strictObject({ name, color: z.tuple([share, share, share]), transparency: share })),
})
export type CadStateFrame = z.output<typeof cadStateFrame>

export const cadStateList = z.record(guid, contentHash).refine((list) => Object.keys(list).length <= MOST_ELEMENTS, {
  error: `A state holds at most ${MOST_ELEMENTS} elements.`,
})
export type CadStateList = z.output<typeof cadStateList>

/** What made a state worth keeping. `opened`: found on opening, before anyone changed anything. */
export const CAD_STATE_OCCASIONS = ['opened', 'change', 'saved', 'calm', 'closing'] as const
export type CadStateOccasion = (typeof CAD_STATE_OCCASIONS)[number]
