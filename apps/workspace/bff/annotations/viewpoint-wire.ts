import { z } from 'zod'

export const ANNOTATION_ANCHORS = ['page', 'view'] as const
export type AnnotationAnchor = (typeof ANNOTATION_ANCHORS)[number]

export const MAX_CLIPPING_PLANES = 6
export const MAX_VIEWPOINT_SELECTION = 500
export const MAX_VISIBILITY_EXCEPTIONS = 2000
export const MAX_VIEWPOINT_COLORINGS = 16
export const MAX_SNAPSHOT_BYTES = 1_500_000
export const MAX_SNAPSHOT_EDGE_PX = 1500

export const CAMERA_KINDS = ['perspective', 'orthographic'] as const
export type CameraKind = (typeof CAMERA_KINDS)[number]

export const SNAPSHOT_TYPES = ['image/jpeg', 'image/png'] as const
export type SnapshotType = (typeof SNAPSHOT_TYPES)[number]

export const VIEWPOINT_ORIGINS = ['captured', 'imported', 'carried'] as const
export type ViewpointOrigin = (typeof VIEWPOINT_ORIGINS)[number]

const COORDINATE_LIMIT = 1e7

export const vec3Schema = z
  .object({ x: z.number().finite(), y: z.number().finite(), z: z.number().finite() })
  .strict()
  .refine((v) => Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)) <= COORDINATE_LIMIT, 'coordinate out of range')
export type Vec3 = z.infer<typeof vec3Schema>

export const IFC_GLOBAL_ID = /^[0-9A-Za-z_$]{22}$/
export const globalIdSchema = z.string().regex(IFC_GLOBAL_ID, 'not an IFC GlobalId')

const uniqueIds = (ids: readonly string[]) => new Set(ids).size === ids.length
const globalIds = (max: number) => z.array(globalIdSchema).max(max).refine(uniqueIds, 'each element once')

export const vectorLength = (v: Vec3) => Math.hypot(v.x, v.y, v.z)
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x })

const cameraShared = {
  position: vec3Schema,
  direction: vec3Schema,
  up: vec3Schema,
  aspectRatio: z.number().finite().min(0.1).max(10),
}

export const cameraSchema = z
  .discriminatedUnion('type', [
    z.object({ type: z.literal('perspective'), ...cameraShared, fieldOfView: z.number().finite().min(1).max(179) }).strict(),
    z
      .object({
        type: z.literal('orthographic'),
        ...cameraShared,
        viewToWorldScale: z.number().finite().gt(0).max(COORDINATE_LIMIT).describe('Metres of the model the view spans vertically.'),
      })
      .strict(),
  ])
  .superRefine((camera, context) => {
    const direction = vectorLength(camera.direction)
    const up = vectorLength(camera.up)
    if (direction === 0) context.addIssue({ code: 'custom', message: 'direction must not be zero', path: ['direction'] })
    if (up === 0) context.addIssue({ code: 'custom', message: 'up must not be zero', path: ['up'] })
    if (direction > 0 && up > 0 && vectorLength(cross(camera.direction, camera.up)) / (direction * up) < 1e-6) {
      context.addIssue({ code: 'custom', message: 'up must not be parallel to direction', path: ['up'] })
    }
  })
  .describe('IFC world coordinates: X east, Y north, Z up, metres.')
export type ViewpointCamera = z.infer<typeof cameraSchema>

export const clippingPlaneSchema = z
  .object({
    location: vec3Schema,
    direction: vec3Schema.refine((v) => vectorLength(v) > 0, 'direction must not be zero').describe('Toward the hidden half, as BCF has it.'),
  })
  .strict()
export type ClippingPlane = z.infer<typeof clippingPlaneSchema>

export const componentsSchema = z
  .object({
    selection: globalIds(MAX_VIEWPOINT_SELECTION),
    defaultVisibility: z.boolean().describe('Whether elements not listed in exceptions are shown.'),
    exceptions: globalIds(MAX_VISIBILITY_EXCEPTIONS),
    coloring: z
      .array(
        z
          .object({ color: z.string().regex(/^[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$/, 'RRGGBB or AARRGGBB'), globalIds: globalIds(MAX_VIEWPOINT_SELECTION) })
          .strict()
      )
      .max(MAX_VIEWPOINT_COLORINGS),
  })
  .strict()
export type ViewpointComponents = z.infer<typeof componentsSchema>

export const EMPTY_COMPONENTS: ViewpointComponents = { selection: [], defaultVisibility: true, exceptions: [], coloring: [] }

export const pinSchema = z.object({ point: vec3Schema, globalId: globalIdSchema.nullable().optional() }).strict()
export type ViewpointPin = z.infer<typeof pinSchema>

export const viewpointInputSchema = z
  .object({
    camera: cameraSchema.nullable().optional(),
    clippingPlanes: z.array(clippingPlaneSchema).max(MAX_CLIPPING_PLANES).default([]),
    components: componentsSchema.default(EMPTY_COMPONENTS),
    pin: pinSchema.nullable().optional(),
  })
  .strict()
  .refine((view) => Boolean(view.camera) || view.components.selection.length > 0, {
    message: 'a view without a camera selects the elements it shows',
    path: ['components', 'selection'],
  })
  .describe('A view of the model: camera, section planes, and the selected, hidden and coloured elements by IFC GlobalId.')
export type ViewpointInput = z.input<typeof viewpointInputSchema>
export type ParsedViewpoint = z.output<typeof viewpointInputSchema>

export const viewpointViewSchema = z.object({
  id: z.string(),
  annotationId: z.string(),
  versionId: z.string().nullable(),
  origin: z.enum(VIEWPOINT_ORIGINS),
  camera: cameraSchema.nullable(),
  clippingPlanes: z.array(clippingPlaneSchema),
  components: componentsSchema,
  pin: pinSchema.nullable(),
  hasSnapshot: z.boolean(),
  createdAt: z.string(),
})
export type ViewpointView = z.infer<typeof viewpointViewSchema>

export const viewpointSummarySchema = z.object({
  id: z.string(),
  versionId: z.string().nullable(),
  selectionCount: z.number().int(),
  hasSection: z.boolean(),
  hasSnapshot: z.boolean(),
})
export type ViewpointSummary = z.infer<typeof viewpointSummarySchema>

export const viewpointResponseSchema = z.object({ viewpoint: viewpointViewSchema })
export type ViewpointResponse = z.infer<typeof viewpointResponseSchema>

/** Where a document's view snapshots sit in its bucket; erasing the document empties this prefix. */
export const annotationViewpointPrefix = (organizationId: string, documentId: string): string =>
  `org/${organizationId}/annotation-viewpoints/${documentId}/`

export const viewpointQuerySchema = z
  .object({
    id: z.string().uuid().optional().describe('One view of the mark by its id; omitted: its newest.'),
    all: z.literal('1').optional().describe('`1`: every view of the mark, newest first, instead of one.'),
  })
  .strict()

export const viewpointSnapshotQuerySchema = z
  .object({ id: z.string().uuid().optional().describe('The view whose picture to read; omitted: the newest view.') })
  .strict()

/** A mark on a view is a point on page 1, its snapshot, and never a finding. */
export function checkViewpointAnchor(value: { viewpoint?: unknown; page: number; shape: string; finding?: unknown }, context: z.RefinementCtx) {
  if (value.viewpoint === undefined) return
  if (value.page !== 1 || value.shape !== 'point') {
    context.addIssue({ code: 'custom', message: 'a mark on a view is a point on page 1, its snapshot', path: ['viewpoint'] })
  }
  if (value.finding != null) context.addIssue({ code: 'custom', message: 'a finding sits on a page, not on a view', path: ['viewpoint'] })
}
