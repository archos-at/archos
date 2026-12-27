import { describe, expect, it } from 'vitest'
import { LIST_VARIANTS, PROJECT_ID, listPage } from '@/app/dev/inbound-mail/fixtures'
import type { InboundMailListQuery } from '@/lib/inbound-mail/inbound-mail-wire'
import { readMailPages } from './mail-pages'

const conversation = LIST_VARIANTS['thread-group'].items.filter((mail) => mail.thread?.preselected)
const others = Array.from({ length: 80 }, (_, index) => ({ ...LIST_VARIANTS['thread-group'].items.at(-1)!, thread: null, id: `other-${index}` }))
const mails = [...others.slice(0, 49), ...conversation, ...others.slice(49)]

function pagedReader() {
  const asked: Array<Partial<InboundMailListQuery>> = []
  return {
    asked,
    list: async (_projectId: string, query: Partial<InboundMailListQuery> = {}) => {
      asked.push(query)
      const from = Number(query.cursor ?? 0)
      const to = from + (query.limit ?? 25)
      return listPage(mails.slice(from, to), to < mails.length ? String(to) : null)
    },
  }
}

describe('reading the loaded part of the inbox again', () => {
  it('asks for no more mails at once than the server gives, and ends where the person had loaded to', async () => {
    const reader = pagedReader()
    const page = await readMailPages(reader, PROJECT_ID, { status: 'waiting' }, 75)
    expect(reader.asked.map((query) => query.limit)).toEqual([50, 25])
    expect(page.items.map((mail) => mail.id)).toEqual(mails.slice(0, 75).map((mail) => mail.id))
    expect(page.nextCursor).toBe('75')
  })

  it('keeps a conversation whole that runs over two pages', async () => {
    expect(conversation.length).toBeGreaterThan(2)
    const page = await readMailPages(pagedReader(), PROJECT_ID, { status: 'waiting' }, 75)
    const [group] = page.threadGroups
    expect(page.threadGroups).toHaveLength(1)
    expect(group.mails.map((mail) => mail.mailId).toSorted()).toEqual(conversation.map((mail) => mail.id).toSorted())
  })
})
