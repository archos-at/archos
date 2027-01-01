import { render, screen } from '@testing-library/react'
import { type ContextType, createElement, type ReactNode, useContext } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { MembersWidget } from './members-widget'

const box = vi.hoisted(() => ({ intl: null as null | { locale: string; formatMessage: (...args: never[]) => unknown } }))

vi.mock('@workos-inc/widgets', async () => {
  const { createContext } = await import('react')
  const context = createContext<ContextType<never> | null>(null)
  return {
    internal_IntlContext: context,
    UsersManagement: () => {
      box.intl = useContext(context)
      return <table />
    },
  }
})

vi.mock('@/i18n', () => ({ useLocale: () => ({ locale: 'de' }) }))

const say = (id: string, values?: Record<string, unknown>): ReactNode =>
  (box.intl!.formatMessage as (descriptor: object, values?: object) => ReactNode)(
    { id, defaultMessage: 'untranslated {count}', description: '' },
    values,
  )

describe('MembersWidget', () => {
  it('gives the box German words, with its counts, names and marked values filled in', () => {
    render(<MembersWidget authToken="token" />)
    expect(box.intl?.locale).toBe('de')
    expect(say('oOwLGt')).toBe('Zuletzt aktiv')
    expect(say('gmy1vh', { count: 2 })).toBe('2 Rollen')
    expect(say('46jEJT', { email: 'a@b.example' })).toBe('Möchten Sie die Einladung an a@b.example erneut senden?')
    const marked = say('/CNKkm', { roleName: <b>Mitglied</b> }) as ReactNode[]
    render(createElement('p', { 'data-testid': 'marked' }, ...marked))
    expect(screen.getByTestId('marked').textContent).toBe(
      'Neue Personen werden mit der Rolle Mitglied eingeladen, weil es nur diese gibt.',
    )
    expect(say('unknown', { count: 3 })).toBe('untranslated 3')
  })

  it('keeps the table to the screen on a phone', () => {
    const { container } = render(<MembersWidget authToken="token" />)
    expect((container.firstChild as HTMLElement).className).toContain('max-sm:[&_tr>:nth-child(3)]:hidden')
  })
})
