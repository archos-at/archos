import { describe, expect, test, vi } from 'vitest'
import { render, screen } from '@/test-utils'

import { AGENT_MENTION_ID } from '@/lib/mentions/types'
import type { DraftMention } from '@/lib/mentions/mention-text'
import { AddresseeIndicator } from './AddresseeIndicator'
import { PRODUCT_NAME } from '@/lib/brand'

const ANNA: DraftMention = { targetId: 'u-anna', display: 'Anna Weber' }
const MARKUS: DraftMention = { targetId: 'u-markus', display: 'Markus Hofer' }
const AGENT: DraftMention = { targetId: AGENT_MENTION_ID, display: PRODUCT_NAME }

const line = () => screen.getByTestId('composer-addressee')

describe('AddresseeIndicator — the composer says where the message goes', () => {
  test('says nothing in the default case — silence is what makes the rest legible', () => {
    render(<AddresseeIndicator mentions={[]} awaitingHuman={false} />)
    expect(line()).toHaveAttribute('data-mode', 'agent')
    expect(line()).toBeEmptyDOMElement()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  test('names the tagged person, with their avatar', () => {
    render(<AddresseeIndicator mentions={[ANNA]} awaitingHuman={false} />)
    expect(line()).toHaveTextContent('Goes to Anna Weber')
    expect(line()).toHaveAttribute('data-mode', 'people')
    expect(screen.getAllByTestId('person-avatar')).toHaveLength(1)
  })

  test('names several tagged people in the order they were tagged', () => {
    render(<AddresseeIndicator mentions={[MARKUS, ANNA]} awaitingHuman={false} />)
    expect(line()).toHaveTextContent('Goes to Markus Hofer, Anna Weber')
  })

  test('says the message goes to the CHAT while the thread awaits a person', () => {
    render(<AddresseeIndicator mentions={[]} awaitingHuman />)
    expect(line()).toHaveTextContent('Goes to everyone in the chat')
    expect(line()).toHaveAttribute('data-mode', 'thread')
  })

  test('an explicit mention of the agent overrides the wait — that is the documented way back', () => {
    render(<AddresseeIndicator mentions={[AGENT]} awaitingHuman />)
    expect(line()).toHaveAttribute('data-mode', 'agent')
    expect(line()).not.toHaveTextContent('everyone in the chat')
  })

  test('tagging a person AND the agent names both, because both are addressed (MN-1)', () => {
    render(<AddresseeIndicator mentions={[ANNA, AGENT]} awaitingHuman={false} />)
    expect(line()).toHaveTextContent(`Goes to Anna Weber, ${PRODUCT_NAME}`)
  })

  test('is a status region carrying the addressee in its accessible name', () => {
    render(<AddresseeIndicator mentions={[ANNA]} awaitingHuman={false} />)
    expect(screen.getByRole('status')).toHaveAccessibleName(
      'Recipient of this message: Goes to Anna Weber',
    )
  })
})

describe('AddresseeIndicator — teaching that @ exists', () => {
  test('steps aside once somebody is already tagged', () => {
    render(
      <AddresseeIndicator
        mentions={[{ targetId: 'u-anna', display: 'Anna Weber' }]}
        awaitingHuman={false}
        onMentionSomeone={vi.fn()}
      />,
    )
    expect(screen.queryByTestId('composer-mention-offer')).not.toBeInTheDocument()
  })

  test('is a quiet press like the row’s others, never the dotted underline a reference in the text wears', () => {
    render(<AddresseeIndicator mentions={[]} awaitingHuman={false} onMentionSomeone={vi.fn()} />)
    const offer = screen.getByTestId('composer-mention-offer')
    expect(offer.tagName).toBe('BUTTON')
    expect(offer).toHaveAccessibleName(/mention a colleague/i)
    expect(offer.className).not.toMatch(/\bunderline\b|decoration-dotted/)
  })

  test('steps aside while the thread waits on someone', () => {
    render(
      <AddresseeIndicator mentions={[]} awaitingHuman onMentionSomeone={vi.fn()} />,
    )
    expect(screen.queryByTestId('composer-mention-offer')).not.toBeInTheDocument()
  })
})
