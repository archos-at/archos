import { sql } from 'drizzle-orm'
import { check, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core'
import type { WorkMode } from '@/lib/autonomy/wire'

export const workModes = pgTable(
  'work_modes',
  {
    organizationId: text('organization_id').notNull(),
    userId: text('user_id').notNull(),
    mode: text('mode').$type<WorkMode>().notNull(),
    since: timestamp('since', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.organizationId, table.userId] }),
    modeKnown: check('work_modes_mode_known', sql`${table.mode} IN ('ask', 'report')`),
  })
)
export type WorkModeRow = typeof workModes.$inferSelect
