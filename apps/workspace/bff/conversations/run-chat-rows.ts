import 'server-only'
import { sql, type SQL } from 'drizzle-orm'
import { conversations } from '@/lib/db/schema/conversations'
import { messages } from '@/lib/db/schema/messages'
import { SENT_AUTOMATICALLY } from './sent-automatically'

export function notARunsOwnChat(): SQL {
  return sql`not exists (
    select 1 from task_runs r
     where r.organization_id = ${conversations.organizationId}
       and r.id = case when ${conversations.id} ~ '^s_[0-9a-f]{8}(_[0-9a-f]{4}){3}_[0-9a-f]{12}$'
                       then replace(substr(${conversations.id}, 3), '_', '-')::uuid end
  )`
}

export function notSentAutomatically(): SQL {
  return sql`${messages.metadata} ->> ${SENT_AUTOMATICALLY} IS NULL`
}
