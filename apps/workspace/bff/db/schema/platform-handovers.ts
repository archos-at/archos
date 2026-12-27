import { sql } from 'drizzle-orm'
import { check, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core'
import { HANDOVER_ACTS, type HandoverAct } from '@/lib/agent-api/handover-wire'

/** The confirmations a platform operator handed over to their own agent; a row that is not there keeps asking. */
export const platformHandovers = pgTable(
  'platform_handovers',
  {
    userId: text('user_id').notNull(),
    act: text('act').$type<HandoverAct>().notNull(),
    handedOverAt: timestamp('handed_over_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: 'platform_handovers_pkey', columns: [table.userId, table.act] }),
    check('platform_handovers_act_known', sql.raw(`"act" IN (${HANDOVER_ACTS.map((act) => `'${act}'`).join(', ')})`)),
  ]
)
