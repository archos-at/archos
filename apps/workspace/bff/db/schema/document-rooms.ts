import { sql } from 'drizzle-orm'
import { boolean, foreignKey, index, integer, jsonb, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import type {
  RoomCarryOutcome,
  RoomMethod,
  RoomPageState,
  RoomPremise,
  RoomReadTrigger,
  RoomScale,
  RoomUse,
  StoredMeasurement,
  StoredNoNumber,
} from '@/lib/document-rooms/wire'
import { documents } from './documents'
import { documentVersions } from './document-versions'

type Place = [number, number]

export const documentRoomPages = pgTable(
  'document_room_pages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    documentId: uuid('document_id').notNull(),
    versionId: uuid('version_id').notNull(),
    page: integer('page').notNull(),
    state: text('state').$type<RoomPageState>().notNull(),
    generation: integer('generation').notNull().default(1),
    calibrations: text('calibrations').notNull().default(''),
    scales: jsonb('scales').$type<RoomScale[]>().notNull().default([]),
    modelRead: boolean('model_read').notNull().default(false),
    capped: boolean('capped').notNull().default(false),
    reason: text('reason'),
    trigger: text('trigger').$type<RoomReadTrigger>().notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    readAt: timestamp('read_at', { withTimezone: true }),
    roomsGeneration: integer('rooms_generation'),
    roomsCalibrations: text('rooms_calibrations'),
    carryFrom: integer('carry_from'),
    attempts: integer('attempts').notNull().default(0),
    retryAt: timestamp('retry_at', { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: 'document_room_pages_document_fk',
      columns: [table.documentId, table.organizationId],
      foreignColumns: [documents.id, documents.organizationId],
    }).onDelete('cascade'),
    unique('document_room_pages_tenant_key').on(table.id, table.organizationId),
    foreignKey({
      name: 'document_room_pages_version_fk',
      columns: [table.versionId, table.documentId],
      foreignColumns: [documentVersions.id, documentVersions.documentId],
    }).onDelete('cascade'),
    uniqueIndex('uniq_document_room_pages_page').on(table.organizationId, table.versionId, table.page),
    index('idx_document_room_pages_document').on(table.documentId),
  ]
)

export const documentRooms = pgTable(
  'document_rooms',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    documentId: uuid('document_id').notNull(),
    versionId: uuid('version_id').notNull(),
    pageId: uuid('page_id').notNull(),
    page: integer('page').notNull(),
    generation: integer('generation').notNull(),
    position: integer('position').notNull(),
    label: text('label'),
    name: text('name'),
    use: text('use').$type<RoomUse>(),
    labelAt: jsonb('label_at').$type<Place>().notNull(),
    outline: jsonb('outline').$type<Place[]>().notNull().default([]),
    alternative: jsonb('alternative').$type<Place[]>().notNull().default([]),
    method: text('method').$type<RoomMethod>(),
    stamp: jsonb('stamp').$type<string[]>().notNull().default([]),
    printedArea: text('printed_area'),
    stampsInside: integer('stamps_inside').notNull().default(0),
    measurement: jsonb('measurement').$type<StoredMeasurement>(),
    noNumber: jsonb('no_number').$type<StoredNoNumber>(),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'document_rooms_document_fk',
      columns: [table.documentId, table.organizationId],
      foreignColumns: [documents.id, documents.organizationId],
    }).onDelete('cascade'),
    unique('document_rooms_tenant_key').on(table.id, table.organizationId),
    foreignKey({
      name: 'document_rooms_version_fk',
      columns: [table.versionId, table.documentId],
      foreignColumns: [documentVersions.id, documentVersions.documentId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'document_rooms_page_fk',
      columns: [table.pageId, table.organizationId],
      foreignColumns: [documentRoomPages.id, documentRoomPages.organizationId],
    }).onDelete('cascade'),
    uniqueIndex('uniq_document_rooms_position').on(table.organizationId, table.pageId, table.generation, table.position),
    index('idx_document_rooms_document').on(table.documentId),
  ]
)

export const documentRoomCorrections = pgTable(
  'document_room_corrections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    documentId: uuid('document_id').notNull(),
    versionId: uuid('version_id').notNull(),
    roomId: uuid('room_id').notNull(),
    outline: jsonb('outline').$type<Place[]>().notNull(),
    measurement: jsonb('measurement').$type<StoredMeasurement>(),
    noNumber: jsonb('no_number').$type<StoredNoNumber>(),
    premise: jsonb('premise').$type<RoomPremise>().notNull(),
    carriedFrom: uuid('carried_from'),
    carryOutcome: text('carry_outcome').$type<RoomCarryOutcome>(),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    revertedAt: timestamp('reverted_at', { withTimezone: true }),
    revertedBy: text('reverted_by'),
  },
  (table) => [
    foreignKey({
      name: 'document_room_corrections_document_fk',
      columns: [table.documentId, table.organizationId],
      foreignColumns: [documents.id, documents.organizationId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'document_room_corrections_version_fk',
      columns: [table.versionId, table.documentId],
      foreignColumns: [documentVersions.id, documentVersions.documentId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'document_room_corrections_room_fk',
      columns: [table.roomId, table.organizationId],
      foreignColumns: [documentRooms.id, documentRooms.organizationId],
    }).onDelete('cascade'),
    index('idx_document_room_corrections_room').on(table.organizationId, table.roomId, sql`${table.createdAt} desc`),
    uniqueIndex('uniq_document_room_corrections_carried')
      .on(table.organizationId, table.roomId, table.carriedFrom)
      .where(sql`${table.carriedFrom} IS NOT NULL`),
    index('idx_document_room_corrections_document').on(table.documentId),
  ]
)

export type DocumentRoomPageRow = typeof documentRoomPages.$inferSelect
export type DocumentRoomRow = typeof documentRooms.$inferSelect
export type NewDocumentRoomRow = typeof documentRooms.$inferInsert
export type DocumentRoomCorrectionRow = typeof documentRoomCorrections.$inferSelect
