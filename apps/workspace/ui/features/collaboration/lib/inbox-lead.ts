import type { InboxItemType, InboxItemView } from '@/lib/inbox/types'

/** Where the excerpt is what someone asked or said. Everywhere else it is a list of files, a comment or a detail. */
const IN_THEIR_WORDS: ReadonlySet<string> = new Set<InboxItemType>([
  'mention.requested',
  'annotation.assigned_to_you',
  'annotation.mentioned',
  'document.mentioned',
  'agent.asks_you',
  'conversation.activity',
  'feedback.submitted',
])

/** The first line is what the reader has to know: the question itself, or else what happened. The other one follows it. */
/** The reader's own name at the front of what was said to them tells them nothing. */
function withoutAddress({ excerpt, mentions }: InboxItemView): string {
  const said = excerpt ?? ''
  const addressed = (mentions ?? []).find(({ display }) => said.startsWith(`@${display}`))
  const rest = addressed ? said.slice(addressed.display.length + 1).replace(/^[\s,:]+/, '') : ''
  return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : said
}

export function leadOf(item: InboxItemView, title: string): { lead: string; detail: string | null } {
  if (!item.excerpt) return { lead: title, detail: null }
  return IN_THEIR_WORDS.has(item.type) ? { lead: withoutAddress(item), detail: title } : { lead: title, detail: item.excerpt }
}
