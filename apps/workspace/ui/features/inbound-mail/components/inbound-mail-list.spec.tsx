import { describe, expect, it } from 'vitest'
import { render, screen } from '@/test-utils'
import { mail, summaryOf } from '@/app/dev/inbound-mail/fixture-builders'
import type { InboundMailSummaryView, InboundMailThreadGroupView } from '@/lib/inbound-mail/inbound-mail-wire'
import { listSections } from '../lib/list-sections'
import { InboundMailList } from './inbound-mail-list'

const first = summaryOf(mail({ key: 'first' }))
const second = summaryOf(mail({ key: 'second' }))
const third = summaryOf(mail({ key: 'third' }))

const threadOfTheFirstTwo = { threadId: 'thread', name: 'Fenster', mails: [{ mailId: first.id, version: 1 }, { mailId: second.id, version: 2 }], firstVersion: 1, lastVersion: 2 }

const listOf = (items: InboundMailSummaryView[], groups: InboundMailThreadGroupView[] = []) => (
  <InboundMailList
    state={{ kind: 'ready', items, threadGroups: groups, nextCursor: null }}
    sections={listSections(items, { grouped: true, groups })}
    status="waiting"
    onFilterChange={() => {}}
    openId={null}
    focusedId={null}
    checked={new Set()}
    selecting={false}
    onEndSelection={() => {}}
    onCheckedChange={() => {}}
    onFocusRow={() => {}}
    hrefFor={(id) => `/files/mail/${id}`}
    quietOpen={false}
    onQuietOpenChange={() => {}}
    onFileReady={() => {}}
    onRetry={() => {}}
    onLoadMore={() => {}}
    loadingMore={false}
    everReceived
    addressBlock={null}
    selectionBar={null}
    notice={null}
  />
)

describe('a mail leaving the list', () => {
  it('leaves the rows below it standing: they are not made anew', () => {
    const { rerender } = render(listOf([first, second]))
    const below = screen.getByTestId(`inbound-mail-row-${second.id}`)

    rerender(listOf([second]))

    expect(screen.queryByTestId(`inbound-mail-row-${first.id}`)).toBeNull()
    expect(screen.getByTestId(`inbound-mail-row-${second.id}`)).toBe(below)
  })

  it('leaves them standing when it takes its thread along', () => {
    const { rerender } = render(listOf([first, second, third], [threadOfTheFirstTwo]))
    const below = screen.getByTestId(`inbound-mail-row-${third.id}`)

    rerender(listOf([second, third], [threadOfTheFirstTwo]))

    expect(screen.queryByTestId('thread-group-thread')).toBeNull()
    expect(screen.getByTestId(`inbound-mail-row-${third.id}`)).toBe(below)
  })
})
