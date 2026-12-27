import type { InboundMailListView } from '@/lib/inbound-mail/inbound-mail-wire'

export interface ListMemory {
  /** The status and outcome the pages and ticks belong to. */
  scope: string
  list: InboundMailListView | null
  wanted: number
  checked: ReadonlySet<string>
  picking: boolean
}

/** Opening a mail is another route, which remounts the list: what the person loaded and ticked belongs to the page above it. */
const memories = new Map<string, ListMemory>()

export function recallList(projectId: string, scope: string): ListMemory | undefined {
  const kept = memories.get(projectId)
  return kept?.scope === scope ? kept : undefined
}

export function rememberList(projectId: string, memory: ListMemory): void {
  memories.set(projectId, memory)
}

export function resetListMemoryForTests(): void {
  memories.clear()
}
