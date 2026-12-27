import { describe, expect, test, vi } from 'vitest'
import { useState } from 'react'
import userEvent from '@testing-library/user-event'
import { act, render, screen, waitFor, within } from '@/test-utils'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import type { AccessReason, ResourceAccessEntry, ResourceSharingState, ShareCandidate } from '@/lib/sharing/types'

vi.mock('../../hooks/use-sharing', () => ({ useShareCandidates: vi.fn() }))

import { useShareCandidates, type UseSharingResult } from '../../hooks/use-sharing'
import { ShareDialog } from '../ShareDialog'

const ME = 'Matthias'
const OFFICE = ['Anna', 'Bert', 'Clara', 'Dora', 'Emil', 'Finn', 'Gina', 'Hugo']

const person = (name: string) => ({ userId: name, name, email: `${name.toLowerCase()}@example.com`, profilePictureUrl: null })
const access = (name: string, reason: AccessReason): ResourceAccessEntry => ({
  person: person(name),
  role: reason === 'creator' ? 'owner' : 'collaborator',
  reason,
  grantedBy: reason === 'creator' ? null : ME,
})
const colleague = (name: string): ShareCandidate => ({ person: person(name), alreadyHasAccess: false, needsProjectAccess: false })

const rows = (): HTMLElement[] => screen.getAllByTestId('share-candidate')
const rowOf = (name: string): HTMLElement => {
  const row = rows().find((candidate) => within(candidate).queryByText(name))
  if (!row) throw new Error(`${name} is not in the list`)
  return row
}
const buttonOf = (name: string): HTMLElement => within(rowOf(name)).getByRole('button')
const field = (): HTMLElement => screen.getByRole('textbox', { name: 'Invite someone' })

interface Office {
  candidates: ShareCandidate[]
  answer?: (userId: string) => Promise<boolean>
  failure?: UseSharingResult['failure']
}

function openWindow({ candidates, answer = async () => true, failure = null }: Office) {
  vi.mocked(useShareCandidates).mockReturnValue({ candidates, loading: false, error: false, reload: vi.fn() })
  const asked: string[] = []
  const saves = async () => true
  function Window() {
    const [state, setState] = useState<ResourceSharingState>({
      resourceType: 'conversation',
      resourceId: 'c1',
      visibility: 'private',
      allowedVisibilities: ['private', 'project'],
      myRole: 'owner',
      canManage: true,
      canEscalate: false,
      shared: true,
      entries: [access(ME, 'creator')],
    })
    const sharing: UseSharingResult = {
      state,
      loading: false,
      loadError: false,
      failure,
      dismissFailure: vi.fn(),
      saving: false,
      refresh: vi.fn(),
      setVisibility: saves,
      changeRole: saves,
      escalate: saves,
      confirmPersonalShelf: saves,
      grant: async (name) => {
        asked.push(name)
        if (!(await answer(name))) return false
        setState((now) => ({ ...now, entries: [...now.entries, access(name, 'grant')] }))
        return true
      },
      revoke: async (name) => {
        setState((now) => ({ ...now, entries: now.entries.filter((held) => held.person.userId !== name) }))
        return true
      },
    }
    return <ShareDialog open onOpenChange={vi.fn()} resourceId="c1" currentUserId={ME} sharing={sharing} />
  }
  render(<Window />)
  return { user: userEvent.setup(), asked }
}

const openFor = (...names: string[]) => openWindow({ candidates: names.map(colleague) })

describe('inviting one person after the other', () => {
  test('every row and button stays the same element in the same order, with a receipt where the button was', async () => {
    const { user } = openFor('Bert', 'Clara', 'Dora')
    const before = rows()
    const buttons = before.map((row) => within(row).getByRole('button'))

    await user.click(buttonOf('Bert'))
    await user.click(buttonOf('Clara'))

    const after = rows()
    expect(after).toHaveLength(before.length)
    after.forEach((row, at) => {
      expect(row === before[at]).toBe(true)
      expect(within(row).getByRole('button') === buttons[at]).toBe(true)
    })
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual(['Invited: Bert', 'Invited: Clara', 'Invite: Dora'])
    expect(screen.getAllByTestId('access-row')).toHaveLength(3)
  })

  test('a second press in the same place invites nobody else', async () => {
    const { user, asked } = openFor('Bert', 'Clara')

    await user.dblClick(buttonOf('Bert'))
    await user.click(buttonOf('Bert'))

    expect(asked).toEqual(['Bert'])
  })

  test('the focus stays on the receipt, and Tab goes on to the next person', async () => {
    const { user, asked } = openFor('Bert', 'Clara')
    act(() => buttonOf('Bert').focus())

    await user.keyboard('{Enter}')
    expect(buttonOf('Bert')).toHaveFocus()
    expect(buttonOf('Bert')).toHaveAttribute('aria-disabled', 'true')

    await user.keyboard('{Enter}')
    expect(asked).toEqual(['Bert'])
    await user.tab()
    expect(buttonOf('Clara')).toHaveFocus()
  })

  test('a screen reader hears who was invited', async () => {
    const { user } = openFor('Bert', 'Clara')

    await user.click(buttonOf('Bert'))

    expect(screen.getByText('Bert is invited.').closest('[role="status"]')).toHaveAttribute('aria-atomic', 'false')
  })

  test('who has access grows below the list, never above it', () => {
    openFor('Bert')

    const place = rowOf('Bert').compareDocumentPosition(screen.getByTestId('access-overview'))
    expect(place & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test('the next person can be invited while the first invite is under way, and a refused one gets the button back', async () => {
    let answerBert = (_ok: boolean): void => {}
    const { user, asked } = openWindow({
      candidates: ['Bert', 'Clara'].map(colleague),
      answer: (name) => (name === 'Bert' ? new Promise((resolve) => (answerBert = resolve)) : Promise.resolve(true)),
    })

    await user.click(buttonOf('Bert'))
    expect(buttonOf('Bert')).toHaveAttribute('aria-busy', 'true')
    await user.click(buttonOf('Clara'))
    expect(asked).toEqual(['Bert', 'Clara'])

    await act(async () => answerBert(false))
    expect(buttonOf('Bert')).toHaveAccessibleName('Invite: Bert')
    expect(buttonOf('Bert')).not.toHaveAttribute('aria-busy')
    expect(buttonOf('Bert')).not.toHaveAttribute('aria-disabled', 'true')
    expect(buttonOf('Clara')).toHaveAccessibleName('Invited: Clara')
  })

  test('a longer office fills up at the end of the list, not in the middle of it', async () => {
    const { user } = openFor(...OFFICE)
    const namesShown = (): (string | undefined)[] => rows().map((row) => OFFICE.find((name) => within(row).queryByText(name)))
    expect(namesShown()).toEqual(['Anna', 'Bert', 'Clara', 'Dora', 'Emil', 'Finn'])

    await user.click(buttonOf('Bert'))
    await user.click(buttonOf('Clara'))

    expect(namesShown()).toEqual(OFFICE)
  })

  test('a new search starts afresh, without the people who are in by now', async () => {
    const { user } = openFor('Bert', 'Berta', 'Clara')
    await user.click(buttonOf('Bert'))

    await user.type(field(), 'ber')

    expect(rows()).toHaveLength(1)
    expect(buttonOf('Berta')).toHaveAccessibleName('Invite: Berta')
  })

  test('whoever is taken out again can be invited from the same row, and the focus stays in the window', async () => {
    const { user, asked } = openFor('Bert', 'Clara')
    await user.click(buttonOf('Bert'))
    const row = rowOf('Bert')

    await user.click(screen.getByRole('button', { name: 'Manage access: Bert' }))
    await user.click(await screen.findByRole('menuitem', { name: /Remove access/ }))
    await user.click(await screen.findByRole('button', { name: 'Remove access' }))

    await waitFor(() => expect(screen.queryByText('Remove Bert?')).toBeNull())
    expect(rowOf('Bert') === row).toBe(true)
    await waitFor(() => expect(screen.getByTestId('share-dialog').contains(document.activeElement)).toBe(true))
    await user.click(screen.getByRole('button', { name: 'Invite: Bert' }))
    expect(asked).toEqual(['Bert', 'Bert'])
  })

  test('the field stays under the typing hand once everybody is invited', async () => {
    const { user } = openFor('Bert')
    await user.click(buttonOf('Bert'))
    await user.type(field(), 'x')
    await user.clear(field())

    expect(field()).toHaveFocus()
    expect(screen.getByText('Nobody left to invite.')).toBeInTheDocument()
  })

  test('an office with nobody left to invite is told so, with no field to search in', () => {
    openFor()

    expect(screen.getByText('Nobody left to invite.')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Invite someone' })).toBeNull()
  })

  test('a refusal is said beneath what scrolls, where it moves no row', () => {
    openWindow({ candidates: [colleague('Bert')], failure: { reason: null, message: null } })

    const well = screen.getByTestId('share-well')
    const message = screen.getByTestId('share-failure')
    expect(well.contains(message)).toBe(false)
    expect(well.compareDocumentPosition(message) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test.each(Object.entries(collaborationCopy.messages))('what the link says about inviting names no place in the window (%s)', (_language, copy) => {
    expect(copy.sharing.link.hint).not.toMatch(/above|below|oben|unten/)
  })
})
