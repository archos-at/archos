import { describe, expect, test, vi } from 'vitest'
import { render, screen } from '@/test-utils'

import { AGENT_MENTION_ID } from '@/lib/mentions/types'
import type { DraftMention } from '@/lib/mentions/mention-text'
import { resolveAddressee, type Addressee } from '../lib/composer-routing'
import { AddresseeIndicator } from './AddresseeIndicator'
import { PRODUCT_NAME } from '@/lib/brand'

const ANNA: DraftMention = { targetId: 'u-anna', display: 'Anna Weber' }
const MARKUS: DraftMention = { targetId: 'u-markus', display: 'Markus Hofer' }
const AGENT: DraftMention = { targetId: AGENT_MENTION_ID, display: PRODUCT_NAME }

const addressed = (mentions: DraftMention[], awaitingHuman = false): Addressee =>
  resolveAddressee({ text: mentions.map(({ display }) => `@${display}`).join(' '), mentions, awaitingHuman, canCollaborate: true })

const line = () => screen.getByTestId('composer-addressee')

describe('AddresseeIndicator — the composer says where the message goes', () => {
  test('says nothing in the default case — silence is what makes the rest legible', () => {
    render(<AddresseeIndicator addressee={addressed([])} />)
    expect(line()).toHaveAttribute('data-mode', 'agent')
    expect(line()).toBeEmptyDOMElement()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  test('names several tagged people in the order they were tagged', () => {
    render(<AddresseeIndicator addressee={addressed([MARKUS, ANNA])} />)
    expect(line()).toHaveTextContent('Goes to Markus Hofer, Anna Weber')
  })

  test('says the message goes to the CHAT while the thread awaits a person', () => {
    render(<AddresseeIndicator addressee={addressed([], true)} />)
    expect(line()).toHaveTextContent('Goes to everyone in the chat')
    expect(line()).toHaveAttribute('data-mode', 'thread')
  })

  test('an explicit mention of the agent overrides the wait — that is the documented way back', () => {
    render(<AddresseeIndicator addressee={addressed([AGENT], true)} />)
    expect(line()).toHaveAttribute('data-mode', 'agent')
    expect(line()).not.toHaveTextContent('everyone in the chat')
  })

  test('tagging a person AND the agent names both, because both are addressed (MN-1)', () => {
    render(<AddresseeIndicator addressee={addressed([ANNA, AGENT])} />)
    expect(line()).toHaveTextContent(`Goes to Anna Weber, ${PRODUCT_NAME}`)
  })

  test('is a status region carrying the addressee in its accessible name', () => {
    render(<AddresseeIndicator addressee={addressed([ANNA])} />)
    expect(screen.getByRole('status')).toHaveAccessibleName(
      'Recipient of this message: Goes to Anna Weber',
    )
  })
})

describe('AddresseeIndicator — teaching that @ exists', () => {
  test('steps aside once somebody is already tagged', () => {
    render(
      <AddresseeIndicator
        addressee={addressed([ANNA])}
        onMentionSomeone={vi.fn()}
      />,
    )
    expect(screen.queryByTestId('composer-mention-offer')).not.toBeInTheDocument()
  })

  test('steps aside while the thread waits on someone', () => {
    render(
      <AddresseeIndicator addressee={addressed([], true)} onMentionSomeone={vi.fn()} />,
    )
    expect(screen.queryByTestId('composer-mention-offer')).not.toBeInTheDocument()
  })
})
