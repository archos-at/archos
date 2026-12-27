import type { DataSourceFromAPI } from '@/adapters/api/data-sources-client'
import type { Conversation } from '../types'

/** An empty selection was saved before the source list had loaded, not chosen. */
export const sourcesOfConversation = (
  conversation: Pick<Conversation, 'enabledDataSourceIds'> | undefined,
  available: readonly Pick<DataSourceFromAPI, 'id'>[] | null
): string[] => {
  const availableIds = available?.map((source) => source.id) ?? []
  const chosen = conversation?.enabledDataSourceIds
  return chosen?.length ? chosen.filter((id) => availableIds.includes(id)) : availableIds
}
