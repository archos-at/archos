import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { render, screen } from '@/test-utils'
import type { ProjectPartiesView } from '@/lib/project-parties/project-parties-wire'
import { SenderPartyLine, type SenderPartyClient } from './sender-party'

const BOOK: ProjectPartiesView = {
  parties: [{ id: 'statik', name: 'IB Keller', role: { key: 'structural' }, addresses: [] }],
  roles: [{ key: 'client' }, { key: 'structural' }],
  canEdit: true,
}

function client(): SenderPartyClient {
  return {
    list: vi.fn(async () => BOOK),
    answer: vi.fn(async () => ({ party: BOOK.parties[0], rule: { id: 'rule-1', kind: 'address' as const, value: 's.braun@ib-keller.example' } })),
  }
}

beforeEach(() => vi.clearAllMocks())

describe('SenderPartyLine', () => {
  it('names the party a known sender writes for', () => {
    render(
      <SenderPartyLine
        projectId="p"
        senderParty={{ kind: 'party', party: { id: 'statik', name: 'IB Keller', role: { key: 'structural' } }, via: 'address' }}
        mayAsk
        onAnswered={vi.fn()}
        client={client()}
      />,
    )
    expect(screen.getByTestId('mail-sender-party')).toHaveTextContent('Structural engineering · IB Keller')
    expect(screen.queryByTestId('mail-sender-party-ask')).toBeNull()
  })

  it('asks „Who is this?“ about an unknown sender, and one click on a party answers it', async () => {
    const parties = client()
    const onAnswered = vi.fn()
    render(<SenderPartyLine projectId="p" senderParty={{ kind: 'unknown', address: 's.braun@ib-keller.example', ruleDomain: 'ib-keller.example' }} mayAsk onAnswered={onAnswered} client={parties} />)

    await userEvent.click(screen.getByTestId('mail-sender-party-ask'))
    await userEvent.click(await screen.findByRole('button', { name: 'Structural engineering · IB Keller' }))

    expect(parties.answer).toHaveBeenCalledWith('p', { address: 's.braun@ib-keller.example', scope: 'address', party: { id: 'statik' } })
    expect(onAnswered).toHaveBeenCalled()
  })

  it('answers for the whole domain when that is ticked', async () => {
    const parties = client()
    render(<SenderPartyLine projectId="p" senderParty={{ kind: 'unknown', address: 's.braun@ib-keller.example', ruleDomain: 'ib-keller.example' }} mayAsk onAnswered={vi.fn()} client={parties} />)

    await userEvent.click(screen.getByTestId('mail-sender-party-ask'))
    await userEvent.click(screen.getByTestId('mail-sender-party-domain'))
    await userEvent.click(await screen.findByRole('button', { name: 'Structural engineering · IB Keller' }))

    expect(parties.answer).toHaveBeenCalledWith('p', expect.objectContaining({ scope: 'domain' }))
  })

  it('says when the parties could not be loaded, and a second try shows them', async () => {
    const parties = client()
    vi.mocked(parties.list).mockRejectedValueOnce(new Error('offline'))
    render(<SenderPartyLine projectId="p" senderParty={{ kind: 'unknown', address: 's.braun@ib-keller.example', ruleDomain: 'ib-keller.example' }} mayAsk onAnswered={vi.fn()} client={parties} />)

    await userEvent.click(screen.getByTestId('mail-sender-party-ask'))
    await userEvent.click(await screen.findByTestId('load-error-retry'))

    expect(await screen.findByTestId('mail-sender-party-pick')).toBeInTheDocument()
    expect(screen.queryByTestId('load-error-retry')).toBeNull()
  })

  it('offers no domain for a public mail domain, and asks nothing of a reader', () => {
    const { rerender } = render(
      <SenderPartyLine projectId="p" senderParty={{ kind: 'unknown', address: 'm.ernst@gmx.de', ruleDomain: null }} mayAsk={false} onAnswered={vi.fn()} client={client()} />,
    )
    expect(screen.queryByTestId('mail-sender-party-ask')).toBeNull()
    rerender(<SenderPartyLine projectId="p" senderParty={{ kind: 'unknown', address: 'm.ernst@gmx.de', ruleDomain: null }} mayAsk onAnswered={vi.fn()} client={client()} />)
    expect(screen.getByTestId('mail-sender-party-ask')).toBeInTheDocument()
  })
})
