import type { ReactNode } from 'react'
import { describe, expect, test, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { I18nProvider } from '@/i18n'
import type { InboxItemView } from '@/lib/inbox/types'
import { normNoticeOf } from '../lib/inbox-norm-notice'
import { InboxNormActions } from './InboxNormNotice'

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

const edition: InboxItemView = {
  id: 'i-edition',
  type: 'base_knowledge.new_edition',
  state: 'unread',
  archived: false,
  read: false,
  actionable: true,
  resourceType: 'organization',
  resourceId: 'org-1',
  anchorId: 'önorm b 1600@2023-02-01',
  actorName: null,
  actorUserId: null,
  count: 1,
  href: '/app/base-knowledge?entry=edition_b1600',
  subject: 'ÖNORM B 1600:2017',
  related: '2023-02-01',
  via: 'OIB-RL 4 2023',
  excerpt: 'Wohnbau Seestadt Baufeld D12, Dachausbau Mollardgasse',
  mentions: [],
  variant: 'via',
  answerIn: null,
  createdAt: '2026-11-19T09:00:00Z',
  updatedAt: '2026-11-19T09:00:00Z',
}

const actions = (item: InboxItemView) =>
  render(
    <I18nProvider initialLocale="de" fixedLocale>
      <InboxNormActions item={item} notice={normNoticeOf(item)!} />
    </I18nProvider>,
  )

describe('a new edition of a norm the office holds, in the Postfach', () => {
  test('leads to the upload and to the edition held', () => {
    actions(edition)
    expect(screen.getByTestId('inbox-norm-uploadEdition')).toHaveAttribute('href', '/app/base-knowledge?entry=edition_b1600')
    expect(screen.getByTestId('inbox-norm-viewEdition')).toHaveAccessibleName(/ÖNORM B 1600:2017/)
  })

  test('offers nothing more once the office holds the edition or no project is affected', () => {
    actions({ ...edition, state: 'resolved' })
    expect(screen.queryByTestId('inbox-norm-actions')).not.toBeInTheDocument()
  })
})

describe('a norm suggested for the Bürobibliothek, in the Postfach', () => {
  const suggestion: InboxItemView = { ...edition, type: 'office_shelf.norm_suggested', anchorId: '0b7c8f5e-1d1e-4c39-9d2c-3f0f6c1a2b3c', variant: null }

  test('offers the decision while it is open, and none once it is resolved', () => {
    const { unmount } = actions(suggestion)
    expect(screen.getByTestId('inbox-norm-decision')).toBeInTheDocument()
    unmount()
    actions({ ...suggestion, state: 'resolved' })
    expect(screen.queryByTestId('inbox-norm-decision')).not.toBeInTheDocument()
  })
})
