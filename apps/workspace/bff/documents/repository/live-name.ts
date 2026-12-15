import 'server-only'
import { eq, inArray, or, type SQL } from 'drizzle-orm'
import { documents } from '@/lib/db/schema/documents'
import { NAMESPACED_AGENT_PRODUCERS } from '../agent-namespace'

/** The rows `uniq_documents_live_name_per_collection` keeps one name each for: a name lookup that reads fewer misses the row an insert then collides with. */
export function underLiveNameIndex(): SQL {
  return or(eq(documents.authoredBy, 'user'), inArray(documents.authoredByProducer, [...NAMESPACED_AGENT_PRODUCERS])) as SQL
}
