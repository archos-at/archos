import { act, render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { resetDecidedProposals, useDecidedProposals } from '../decided-proposals'
import { shareCall, SUMMARY } from './connector-call-test-kit'
import { ConnectorCallLine } from './ConnectorCallLine'
import { decidedByAnna, PROPOSAL_ID, resetKit, serve } from './proposal-test-kit'

const line = () => screen.getByTestId('connector-call-line')
const show = (waitsFor?: { name: string | null }) =>
  render(<ConnectorCallLine proposalId={PROPOSAL_ID} summary={SUMMARY} waitsFor={waitsFor} />)
const settled = () => screen.findByRole('button', { name: new RegExp(SUMMARY) })

beforeEach(resetDecidedProposals)
afterEach(resetKit)

describe('one connector call in the thread', () => {
  it('says whose permission it waits for, and that it runs once that came', () => {
    serve(shareCall())
    show()
    expect(line()).toHaveTextContent(`${SUMMARY} · waits for your permission`)
    act(() => useDecidedProposals.getState().setRunning(PROPOSAL_ID))
    expect(line()).toHaveTextContent(`${SUMMARY} · running`)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('names the other person where the yes is theirs', () => {
    serve(shareCall())
    show({ name: 'Anna Berger' })
    expect(line()).toHaveTextContent('waits for permission from Anna Berger')
  })

  it('folds away what was sent, what came back and who allowed it when', async () => {
    serve(shareCall({ fileId: 'f-1' }, decidedByAnna('applied', [{ label: SUMMARY, ok: true, answer: 'Shared with 2 people.' }])))
    show()
    const toggle = await settled()
    expect(line()).toHaveTextContent(`${SUMMARY} · done`)
    expect(screen.queryByText('Shared with 2 people.')).toBeNull()

    await userEvent.click(toggle)
    expect(screen.getByText('f-1')).toBeInTheDocument()
    expect(screen.getByText('Shared with 2 people.')).toBeInTheDocument()
    expect(screen.getByTestId('connector-call-decided-by')).toHaveTextContent(/^Allowed by Anna Berger · /)
  })

  it('shows why it did not work without being opened', async () => {
    serve(shareCall(undefined, decidedByAnna('failed', [{ label: SUMMARY, ok: false, reason: 'The file is read-only.' }])))
    show()
    await settled()
    expect(line()).toHaveTextContent('did not work')
    expect(screen.getByText('The file is read-only.')).toBeVisible()
  })

  it('says that it was declined, and by whom', async () => {
    serve(shareCall(undefined, decidedByAnna('dismissed')))
    show()
    await userEvent.click(await settled())
    expect(line()).toHaveTextContent('declined')
    expect(screen.getByTestId('connector-call-decided-by')).toHaveTextContent(/^Declined by Anna Berger · /)
  })
})
