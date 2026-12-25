import { sql } from 'drizzle-orm'
import { check, foreignKey, index, pgTable, primaryKey, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import type { CadUpdateOutcome, CadUpdatePart } from '@/lib/cad/update-wire'
import { cadDevices } from './cad'

const moment = (name: string) => timestamp(name, { withTimezone: true })

/** What the platform says of one version of the connector, for every office alike. */
export const cadReleaseVersions = pgTable(
  'cad_release_versions',
  {
    version: text('version').primaryKey(),
    share: smallint('share'),
    withdrawnAt: moment('withdrawn_at'),
    withdrawnReason: text('withdrawn_reason'),
    updatedBy: text('updated_by').notNull(),
    updatedByEmail: text('updated_by_email'),
    updatedAt: moment('updated_at').notNull().defaultNow(),
  },
  (table) => ({
    versionShape: check('cad_release_versions_version_shape', sql`${table.version} ~ '^[0-9]{1,9}(\\.[0-9]{1,9}){1,3}$'`),
    shareRange: check('cad_release_versions_share_range', sql`${table.share} IS NULL OR ${table.share} BETWEEN 0 AND 100`),
    withdrawnSaysWhy: check('cad_release_versions_withdrawn_says_why', sql`(${table.withdrawnAt} IS NULL) = (${table.withdrawnReason} IS NULL)`),
    reasonLength: check('cad_release_versions_reason_length', sql`${table.withdrawnReason} IS NULL OR char_length(${table.withdrawnReason}) BETWEEN 1 AND 500`),
  })
)
export type CadReleaseVersion = typeof cadReleaseVersions.$inferSelect

/** What the connector of a computer told of an update, once for each version, part, outcome and reason. */
export const cadDeviceUpdates = pgTable(
  'cad_device_updates',
  {
    organizationId: text('organization_id').notNull(),
    userId: text('user_id').notNull(),
    deviceId: uuid('device_id').notNull(),
    version: text('version').notNull(),
    part: text('part').$type<CadUpdatePart>().notNull(),
    outcome: text('outcome').$type<CadUpdateOutcome>().notNull(),
    reason: text('reason').notNull().default(''),
    fromVersion: text('from_version'),
    happenedAt: moment('happened_at').notNull(),
    receivedAt: moment('received_at').notNull().defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ name: 'cad_device_updates_pk', columns: [table.deviceId, table.version, table.part, table.outcome, table.reason] }),
    device: foreignKey({ name: 'cad_device_updates_device_fk', columns: [table.deviceId], foreignColumns: [cadDevices.id] }).onDelete('cascade'),
    partKnown: check('cad_device_updates_part_known', sql`${table.part} IN ('connector', 'installer')`),
    outcomeKnown: check(
      'cad_device_updates_outcome_known',
      sql`${table.outcome} IN ('staged', 'started', 'installed', 'failed', 'rolled_back', 'withdrawn')`
    ),
    reasonShape: check('cad_device_updates_reason_shape', sql`${table.reason} ~ '^([a-z][a-z0-9_]{0,39})?$'`),
    versionLength: check('cad_device_updates_version_length', sql`char_length(${table.version}) BETWEEN 1 AND 40`),
    newestIdx: index('idx_cad_device_updates_newest').on(table.deviceId, table.happenedAt.desc()),
  })
)
