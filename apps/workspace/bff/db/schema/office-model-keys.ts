import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'

export const officeModelKeys = pgTable('office_model_keys', {
  organizationId: text('organization_id').primaryKey(),
  id: uuid('id').notNull(),
  openrouterHash: text('openrouter_hash').notNull(),
  secretBackend: text('secret_backend').notNull(),
  vaultObjectId: text('vault_object_id'),
  encryptedKey: text('encrypted_key'),
  keyFingerprint: text('key_fingerprint').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export type OfficeModelKey = typeof officeModelKeys.$inferSelect
export type NewOfficeModelKey = typeof officeModelKeys.$inferInsert
