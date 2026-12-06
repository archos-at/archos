import { sql } from 'drizzle-orm'
import { boolean, check, foreignKey, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid, type AnyPgColumn } from 'drizzle-orm/pg-core'
import {
  MAX_CLIPPING_PLANES,
  MAX_SNAPSHOT_BYTES,
  MAX_VIEWPOINT_COLORINGS,
  MAX_VIEWPOINT_SELECTION,
  MAX_VISIBILITY_EXCEPTIONS,
  SNAPSHOT_TYPES,
  VIEWPOINT_ORIGINS,
  type ClippingPlane,
  type SnapshotType,
  type ViewpointCamera,
  type ViewpointComponents,
  type ViewpointOrigin,
  type ViewpointPin,
} from '@/lib/annotations/viewpoint-wire'
import { documentAnnotations } from './document-annotations'
import { documentVersions } from './document-versions'
import { documents } from './documents'

const list = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(', '))
const n = (value: number) => sql.raw(String(value))

export const annotationViewpoints = pgTable(
  'annotation_viewpoints',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    documentId: uuid('document_id').notNull(),
    annotationId: uuid('annotation_id').notNull(),
    versionId: uuid('version_id'),
    origin: text('origin').$type<ViewpointOrigin>().notNull(),
    camera: jsonb('camera').$type<ViewpointCamera>(),
    clippingPlanes: jsonb('clipping_planes').$type<ClippingPlane[]>().notNull().default([]),
    selectionIds: text('selection_ids').array().notNull().default(sql`'{}'::text[]`),
    defaultVisibility: boolean('default_visibility').notNull().default(true),
    exceptionIds: text('exception_ids').array().notNull().default(sql`'{}'::text[]`),
    coloring: jsonb('coloring').$type<ViewpointComponents['coloring']>().notNull().default([]),
    pin: jsonb('pin').$type<ViewpointPin>(),
    sourceGuid: uuid('source_guid'),
    carriedFromId: uuid('carried_from_id'),
    bucket: text('bucket'),
    snapshotKey: text('snapshot_key'),
    snapshotType: text('snapshot_type').$type<SnapshotType>(),
    snapshotBytes: integer('snapshot_bytes'),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    documentFk: foreignKey({
      name: 'annotation_viewpoints_document_fk',
      columns: [table.documentId, table.organizationId],
      foreignColumns: [documents.id, documents.organizationId],
    }).onDelete('cascade'),
    annotationFk: foreignKey({
      name: 'annotation_viewpoints_annotation_fk',
      columns: [table.annotationId],
      foreignColumns: [documentAnnotations.id],
    }).onDelete('cascade'),
    versionFk: foreignKey({
      name: 'annotation_viewpoints_version_fk',
      columns: [table.versionId],
      foreignColumns: [documentVersions.id],
    }).onDelete('set null'),
    carriedFromFk: foreignKey({
      name: 'annotation_viewpoints_carried_from_fk',
      columns: [table.carriedFromId],
      foreignColumns: [table.id as AnyPgColumn],
    }).onDelete('set null'),
    originKnown: check('annotation_viewpoints_origin_known', sql`${table.origin} IN (${list(VIEWPOINT_ORIGINS)})`),
    cameraKnown: check(
      'annotation_viewpoints_camera_known',
      sql`(${table.camera} IS NULL AND cardinality(${table.selectionIds}) > 0) OR (jsonb_typeof(${table.camera}) = 'object' AND ${table.camera}->>'type' IN ('perspective', 'orthographic'))`
    ),
    planesBounded: check(
      'annotation_viewpoints_planes_bounded',
      sql`jsonb_typeof(${table.clippingPlanes}) = 'array' AND jsonb_array_length(${table.clippingPlanes}) <= ${n(MAX_CLIPPING_PLANES)}`
    ),
    selectionBounded: check(
      'annotation_viewpoints_selection_bounded',
      sql`cardinality(${table.selectionIds}) <= ${n(MAX_VIEWPOINT_SELECTION)} AND array_position(${table.selectionIds}, NULL) IS NULL`
    ),
    exceptionsBounded: check(
      'annotation_viewpoints_exceptions_bounded',
      sql`cardinality(${table.exceptionIds}) <= ${n(MAX_VISIBILITY_EXCEPTIONS)} AND array_position(${table.exceptionIds}, NULL) IS NULL`
    ),
    coloringBounded: check(
      'annotation_viewpoints_coloring_bounded',
      sql`jsonb_typeof(${table.coloring}) = 'array' AND jsonb_array_length(${table.coloring}) <= ${n(MAX_VIEWPOINT_COLORINGS)}`
    ),
    pinObject: check('annotation_viewpoints_pin_object', sql`${table.pin} IS NULL OR jsonb_typeof(${table.pin}) = 'object'`),
    carriedFromOther: check(
      'annotation_viewpoints_carried_from_other',
      sql`${table.carriedFromId} IS NULL OR ${table.carriedFromId} <> ${table.id}`
    ),
    carriedFromOnCarry: check(
      'annotation_viewpoints_carried_from_on_carry',
      sql`${table.carriedFromId} IS NULL OR ${table.origin} = 'carried'`
    ),
    importedHasGuid: check('annotation_viewpoints_imported_has_guid', sql`${table.sourceGuid} IS NULL OR ${table.origin} = 'imported'`),
    snapshotComplete: check(
      'annotation_viewpoints_snapshot_complete',
      sql`(${table.snapshotKey} IS NULL) = (${table.snapshotType} IS NULL) AND (${table.snapshotKey} IS NULL) = (${table.snapshotBytes} IS NULL) AND (${table.snapshotKey} IS NULL OR ${table.bucket} IS NOT NULL)`
    ),
    snapshotTypeKnown: check(
      'annotation_viewpoints_snapshot_type_known',
      sql`${table.snapshotType} IS NULL OR ${table.snapshotType} IN (${list(SNAPSHOT_TYPES)})`
    ),
    snapshotBounded: check(
      'annotation_viewpoints_snapshot_bounded',
      sql`${table.snapshotBytes} IS NULL OR ${table.snapshotBytes} BETWEEN 1 AND ${n(MAX_SNAPSHOT_BYTES)}`
    ),
    annotationIdx: index('idx_annotation_viewpoints_annotation').on(table.organizationId, table.annotationId, table.createdAt),
    documentIdx: index('idx_annotation_viewpoints_document').on(table.documentId),
    sourceUniq: uniqueIndex('uniq_annotation_viewpoints_source')
      .on(table.annotationId, table.sourceGuid)
      .where(sql`${table.sourceGuid} IS NOT NULL`),
  })
)

export type AnnotationViewpointRow = typeof annotationViewpoints.$inferSelect
export type NewAnnotationViewpointRow = typeof annotationViewpoints.$inferInsert
