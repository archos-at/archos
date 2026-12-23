import { useState, type FC, type ReactElement } from 'react'
import { render as renderPlain, screen } from '@/test-utils'
import { I18nProvider } from '@/i18n/context'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test } from 'vitest'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import {
  MOCKUP_QUESTION,
  foldScene,
  mockupCitations,
  mockupLiveScene,
  mockupScene,
} from '@/test-utils/work-list-scenes'
import { useLayoutStore } from '@/features/layout/store'
import { roundGist, workRounds, type LinkSelection } from '../../lib/work-list'
import { ChatThinking } from '../ChatThinking'
import { RoundCalls } from './WorkList'

const render = (ui: ReactElement) =>
  renderPlain(
    <I18nProvider initialLocale="de" fixedLocale>
      {ui}
    </I18nProvider>
  )

afterEach(() => useLayoutStore.setState({ showTechnicalReasoning: false }))

describe('a settled step says its work in one line and opens to every call', () => {
  const [first] = workRounds(foldScene(mockupScene()))

  test('the gist counts every call, names the kinds once, and counts what came back empty', () => {
    expect(roundGist(first)).toMatchObject({ calls: 3, misses: 1, failed: 0, marks: [{ verb: 'search' }, { verb: 'list' }] })
  })

  test('a search that came back partial with hits is not a miss', () => {
    const partial = {
      ...first,
      rows: first.rows.map((row) =>
        row.action.status === 'empty'
          ? { ...row, action: { ...row.action, status: 'ok' as const, incomplete: true, counts: { hits: 3 } } }
          : row
      ),
    }
    expect(roundGist(partial).misses).toBe(0)
  })

  test('folded, the step shows its gist and none of its rows; a tap shows them all', async () => {
    const restore = installLayoutObservers()
    const user = userEvent.setup()
    render(<RoundCalls round={first} foldable />)
    const gist = screen.getByTestId('work-round-gist')
    expect(gist).toHaveTextContent('3 Aktionen · 1 ohne Ergebnis')
    expect(gist).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryAllByTestId('work-row')).toHaveLength(0)

    await user.click(gist)
    expect(gist).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getAllByTestId('work-row')).toHaveLength(3)
    restore()
  })

  test('a card the reader picked opens the step whose calls read it', () => {
    const restore = installLayoutObservers()
    const callIds = first.rows[0]!.callIds
    render(
      <RoundCalls
        round={first}
        foldable
        linking={{ selection: { key: 'card', callIds }, onSelect: () => {} }}
      />
    )
    expect(screen.getByTestId('work-round-gist')).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getAllByTestId('work-row')).toHaveLength(3)
    restore()
  })

  test('closing a step the reader opened by picking a card lets go of the card', async () => {
    const restore = installLayoutObservers()
    const callIds = first.rows[0]!.callIds
    const Picked: FC = () => {
      const [selection, setSelection] = useState<LinkSelection | null>({ key: 'card', callIds })
      return <RoundCalls round={first} foldable linking={{ selection, onSelect: setSelection }} />
    }
    render(<Picked />)
    const gist = screen.getByTestId('work-round-gist')
    expect(gist).toHaveAttribute('aria-expanded', 'true')

    await userEvent.click(gist)
    expect(gist).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryAllByTestId('work-row')).toHaveLength(0)
    restore()
  })

  const derivation = (live: boolean) =>
    render(
      <ChatThinking
        steps={foldScene(live ? mockupLiveScene() : mockupScene())}
        {...(live ? {} : { citations: mockupCitations() })}
        isThinking={live}
        defaultOpen
        userQuestion={MOCKUP_QUESTION}
      />
    )

  test('in the Herleitung a settled step folds its calls', () => {
    const restore = installLayoutObservers()
    derivation(false)
    expect(screen.getAllByTestId('work-round-gist').length).toBeGreaterThan(0)
    restore()
  })

  test('one tap opens every step at once, and the same control folds them back', async () => {
    const restore = installLayoutObservers()
    derivation(false)
    const control = screen.getByTestId('reasoning-every-step')
    expect(control).toHaveTextContent('Alle Schritte aufklappen')
    expect(screen.queryAllByTestId('work-row')).toHaveLength(0)

    await userEvent.click(control)
    expect(screen.queryByTestId('work-round-gist')).toBeNull()
    expect(screen.getAllByTestId('work-row').length).toBeGreaterThan(3)
    expect(control).toHaveAttribute('aria-pressed', 'true')
    expect(control).toHaveTextContent('Schritte zusammenfassen')

    await userEvent.click(control)
    expect(screen.queryAllByTestId('work-row')).toHaveLength(0)
    restore()
  })

  test('a folded step shows each document on one line; opening the step shows the whole card', async () => {
    const restore = installLayoutObservers()
    const { container } = derivation(false)
    const brief = () => container.querySelectorAll('[data-source-card][data-brief]').length
    expect(brief()).toBeGreaterThan(0)
    expect(container.querySelector('[data-source-card][data-brief] [data-source-kind]')).toBeNull()

    await userEvent.click(screen.getByTestId('reasoning-every-step'))
    expect(brief()).toBe(0)
    expect(container.querySelectorAll('[data-source-card] [data-source-kind]').length).toBeGreaterThan(0)
    restore()
  })

  test('a live turn offers no control to open what is already open', () => {
    const restore = installLayoutObservers()
    derivation(true)
    expect(screen.queryByTestId('reasoning-every-step')).toBeNull()
    restore()
  })

  test('a live step keeps every row, since people watch the agent work', () => {
    const restore = installLayoutObservers()
    derivation(true)
    expect(screen.queryByTestId('work-round-gist')).toBeNull()
    restore()
  })

  test('with technical steps switched on in the profile, nothing folds', () => {
    const restore = installLayoutObservers()
    useLayoutStore.setState({ showTechnicalReasoning: true })
    derivation(false)
    expect(screen.queryByTestId('work-round-gist')).toBeNull()
    expect(screen.getAllByTestId('work-row').length).toBeGreaterThan(0)
    restore()
  })
})
