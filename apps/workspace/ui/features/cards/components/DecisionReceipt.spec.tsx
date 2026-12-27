import { render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { server } from '@/mocks/server'
import { DECISION_OPERATIONS } from '@/lib/project-decisions/operations'
import { DECISION_DEMO, DECISION_PROPOSALS } from '@/app/dev/_fixtures/decision-proposal'
import { everyClearedField, everyDecidedField, everyRecordedField } from '@/app/dev/_fixtures/decision-fields'
import { hasOwnReceipt, OperationProposalReceipt } from './operation-receipts'
import { PROPOSAL_ID, resetKit, serve, startRecording } from './proposal-test-kit'

vi.mock('@/features/chat/store', () => {
  const state = { projectId: null, currentConversation: null, conversations: [], setCardDecision: vi.fn() }
  const useChatStore = (selector: (s: typeof state) => unknown) => selector(state)
  useChatStore.getState = () => state
  return { useChatStore }
})
vi.mock('@/hooks/use-project-facts', () => ({ invalidateProjectFacts: vi.fn(), useProjectFacts: () => null }))

const demo = (which: keyof typeof DECISION_DEMO) => {
  const found = DECISION_PROPOSALS.find((one) => one.id === DECISION_DEMO[which])
  if (!found) throw new Error(which)
  return { ...found, id: PROPOSAL_ID }
}

const show = (which: keyof typeof DECISION_DEMO) => {
  const proposal = demo(which)
  serve(proposal)
  const { operation, input, summary } = proposal.payload
  return render(<OperationProposalReceipt proposalId={PROPOSAL_ID} title={summary} operation={operation} input={input} />)
}

const showBody = (which: keyof typeof DECISION_DEMO, body: Record<string, unknown>, decisions = demo(which).decisions) => {
  const proposal = { ...demo(which), decisions }
  const input = { ...proposal.payload.input, body }
  serve({ ...proposal, payload: { ...proposal.payload, input } })
  return render(<OperationProposalReceipt proposalId={PROPOSAL_ID} title="" operation={proposal.payload.operation} input={input} />)
}

const apply = () => screen.findByRole('button', { name: 'Apply' })

beforeEach(() => startRecording())
afterEach(() => resetKit())

describe('a proposed change to the decision log, in the chat', () => {
  it('is drawn by its own card for every change, so no bulk press agrees to one', () => {
    for (const operation of Object.values(DECISION_OPERATIONS)) expect(hasOwnReceipt(operation, {})).toBe(true)
  })

  it('shows the sentence, who decided and what it replaces in that decision’s own words', async () => {
    const { container } = show('record')
    expect(await screen.findByText('Die Fassade wird mit Lärche verkleidet.')).toBeInTheDocument()
    expect(await screen.findByText('No. 4: Die Fassade wird mit Klinker verkleidet.')).toBeInTheDocument()
    expect(screen.getByText('you')).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/)
    expect(await apply()).toBeEnabled()
  })

  it('says whose yes is still missing when a colleague decided, and that it is internal', async () => {
    show('recordForColleague')
    expect(await screen.findByText('It does not hold until Anna Berger agrees.')).toBeInTheDocument()
    expect(screen.getByText(/^Internal: only the people named read it\./)).toBeInTheDocument()
  })

  it('sets the wording of now beside the new one', async () => {
    show('correct')
    expect(await screen.findByText('No. 4: Die Fassade wird mit Klinker verkleidet.')).toBeInTheDocument()
    expect(screen.getByText('Die Fassade wird mit rotem Klinker verkleidet.')).toBeInTheDocument()
  })

  it('names what stops being replaced when the list is emptied', async () => {
    show('replaces')
    const until = (await screen.findByText('Replaced until now')).parentElement!
    expect(within(until).getByText('No. 4: Die Fassade wird mit Klinker verkleidet.')).toBeInTheDocument()
  })

  it('shows each answer over the sentence it is for, and applies them on one press', async () => {
    show('answer')
    let applied = 0
    server.use(
      http.post(`/api/proposals/${PROPOSAL_ID}/apply`, () => {
        applied += 1
        return HttpResponse.json({ proposal: { ...demo('answer'), status: 'applied', results: [] } })
      })
    )
    const [yes, no] = await screen.findAllByRole('listitem')
    expect(yes).toHaveTextContent('Yes, it was decided soNo. 7: Die Fassade wird mit Lärche verkleidet.')
    expect(yes).toHaveTextContent('ReplacesNo. 4: Die Fassade wird mit Klinker verkleidet; No. 6: Der Sockel wird in Faserzement verkleidet.Already holdsNo. 5')
    expect(no).toHaveTextContent('No, this was not decidedNo. 8: Geheizt wird mit einer Wärmepumpe.')
    expect(no).toHaveTextContent('The question is then open again: Womit wird geheizt?')
    await userEvent.setup().click(await apply())
    expect(await screen.findByText('Your answer is recorded.')).toBeInTheDocument()
    expect(applied).toBe(1)
  })

  it('names what lies with a decision before a yes, and only that there is one where the person may not open it', async () => {
    show('answer')
    const [yes] = await screen.findAllByRole('listitem')
    expect(yes).toHaveTextContent('With itFassadenansicht Süd.pdf (changed since), a document you may not open')
  })

  it('names what already holds for the same matter before a yes, and that it stays internal', async () => {
    show('answer')
    const [yes] = await screen.findAllByRole('listitem')
    expect(yes).toHaveTextContent('Already holdsNo. 5: Das Hofgebäude wird verputzt. (only for Hofgebäude)')
    expect(yes).toHaveTextContent('Internal: only Mia Huber, Anna Berger read it.')
  })

  it('shows the same before somebody else is named, and when it then holds', async () => {
    const [first] = (demo('answer').payload.input as { body: { answers: { decisionId: string; revision: number }[] } }).body.answers
    const { container } = showBody('answer', { answers: [{ decisionId: first.decisionId, revision: first.revision, answer: 'someone_else', decidedByName: 'Bauherrin' }] })
    expect(await screen.findByText('Decided by Bauherrin')).toBeInTheDocument()
    expect(container).toHaveTextContent('ReplacesNo. 4: Die Fassade wird mit Klinker verkleidet.')
    expect(container).toHaveTextContent('Internal: afterwards only Mia Huber, the project lead read it.')
    expect(container).toHaveTextContent('If you lead the project, it holds at once.')
  })

  it('says what taking a yes back does', async () => {
    const [first] = (demo('answer').payload.input as { body: { answers: { decisionId: string; revision: number }[] } }).body.answers
    const { container } = showBody('answer', { answers: [{ decisionId: first.decisionId, revision: first.revision, answer: 'take_back' }] })
    expect(await screen.findByText(/then no longer holds and waits to be confirmed again/)).toBeInTheDocument()
    expect(container).not.toHaveTextContent('Replaces')
  })

  it('says that an outdated one is not confirmed and replaces nothing', async () => {
    const [first] = (demo('answer').payload.input as { body: { answers: { decisionId: string; revision: number }[] } }).body.answers
    const { container } = showBody('answer', { answers: [{ decisionId: first.decisionId, revision: first.revision, answer: 'outdated' }] })
    expect(await screen.findByText('It was decided so, but no longer holds')).toBeInTheDocument()
    expect(container).toHaveTextContent('It is not confirmed and replaces nothing.')
    expect(container).toHaveTextContent('Still holdsNo. 4: Die Fassade wird mit Klinker verkleidet.')
    expect(container).not.toHaveTextContent('Replaces')
  })

  it('says that one that held no longer does, what holds instead, and how undoing that reads', async () => {
    const [{ decisionId, revision }] = (demo('answer').payload.input as { body: { answers: { decisionId: string; revision: number }[] } }).body.answers
    const stored = demo('answer').decisions!
    const other = stored.find(({ number }) => number === 6)!
    const as = (standing: 'confirmed' | 'outdated') => stored.map((one) => (one.id === decisionId ? { ...one, standing } : one))
    const { container, unmount } = showBody('answer', { answers: [{ decisionId, revision, answer: 'outdated', replacedBy: other.id }] }, as('confirmed'))
    expect(await screen.findByText('It was decided so, but no longer holds')).toBeInTheDocument()
    expect(container).toHaveTextContent('Holds insteadNo. 6: Der Sockel wird in Faserzement verkleidet.')
    expect(container).toHaveTextContent('What it replaced does not hold again.')
    expect(container).not.toHaveTextContent('Still holds')
    unmount()
    showBody('answer', { answers: [{ decisionId, revision, answer: 'take_back' }] }, as('outdated'))
    expect(await screen.findByText('It then holds again, unless another decision replaces it.')).toBeInTheDocument()
  })

  it('says who is asked where a decision comes from that the person knows nothing of', async () => {
    const [first] = (demo('answer').payload.input as { body: { answers: { decisionId: string; revision: number }[] } }).body.answers
    const { container } = showBody('answer', { answers: [{ decisionId: first.decisionId, revision: first.revision, answer: 'unsure' }] })
    expect(await screen.findByText('I know nothing about this')).toBeInTheDocument()
    expect(container).toHaveTextContent('is asked where it comes from. Until it is confirmed it does not hold.')
    expect(container).not.toHaveTextContent('Replaces')
  })

  it('says who is asked when somebody says that one is over, and what the answer settles', async () => {
    const [{ decisionId, revision }] = (demo('answer').payload.input as { body: { answers: { decisionId: string; revision: number }[] } }).body.answers
    const said = { byName: 'Timo Kern', askedName: 'Anna Berger', at: '2026-10-12T09:00:00.000Z', note: 'Zu teuer' }
    const stored = (saidOver: typeof said | null) => demo('answer').decisions!.map((one) => (one.id === decisionId ? { ...one, standing: 'confirmed' as const, asksIfOver: 'Anna Berger', saidOver } : one))
    const { container, unmount } = showBody('answer', { answers: [{ decisionId, revision, answer: 'says_over', note: 'Zu teuer' }] }, stored(null))
    expect(await screen.findByText('This no longer holds')).toBeInTheDocument()
    expect(container).toHaveTextContent('Reason givenZu teuerAnna Berger is asked. Until they answer, the decision goes on holding.')
    expect(container).not.toHaveTextContent('It is internal.')
    unmount()
    const toTheLead = showBody('answer', { answers: [{ decisionId, revision, answer: 'says_over' }] }, stored(null).map((one) => ({ ...one, asksIfOver: 'Lea Moser' })))
    expect(await screen.findByText('It is internal. Lea Moser then reads it until they have answered.')).toBeInTheDocument()
    toTheLead.unmount()
    const answered = showBody('answer', { answers: [{ decisionId, revision, answer: 'still_holds' }] }, stored(said))
    expect(await screen.findByText('This still holds')).toBeInTheDocument()
    expect(answered.container).toHaveTextContent('Reason givenZu teuerTimo Kern says it no longer holds. This answer settles that.')
  })

  it('names what is attached and what is taken off', async () => {
    show('attach')
    expect((await screen.findByText('Added')).parentElement).toHaveTextContent('Variantenvergleich Fassade')
    expect(screen.getByText('Taken off').parentElement).toHaveTextContent('Fassadenansicht Süd.pdf (changed since)')
  })

  it('takes no yes once a decision has moved on', async () => {
    show('moved')
    expect(await screen.findByText('The decision has changed since. Ask for a new proposal.')).toBeInTheDocument()
    expect(await apply()).toHaveAttribute('aria-disabled', 'true')
  })

  it('offers no yes to a decision the person may not read', async () => {
    show('unreadable')
    expect(await screen.findByText('This decision cannot be shown here, so you cannot agree to it here either.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Discard' })).toBeEnabled()
  })

  it('shows every field a new decision and a decided question store', async () => {
    const [clinker, base] = [demo('correct').decisions![0]!, demo('answer').decisions!.find(({ number }) => number === 6)!]
    const [sheet] = [demo('record').targets!.find(({ type }) => type === 'document')!]
    const whole = everyRecordedField({ document: sheet.id, attached: sheet.id, earlier: clinker.id, beside: base.id })
    const first = showBody('record', whole.body, [clinker, base])
    await screen.findByText('Fassade in Lärche')
    for (const part of [...whole.read, 'Oct 12, 2026', 'Internal', 'Variantenvergleich Fassade', clinker.statement, `Goes on holding beside itNo. 6: ${base.statement}`]) expect(first.container).toHaveTextContent(part)
    first.unmount()

    const decided = everyDecidedField(1)
    const second = showBody('decide', decided.body)
    await screen.findByText('Fassade in Lärche')
    for (const part of [...decided.read, 'Oct 12, 2026']) expect(second.container).toHaveTextContent(part)
  })

  it('says what a correction takes away', async () => {
    showBody('correct', everyClearedField(1))
    expect(await screen.findAllByText('nothing')).toHaveLength(3)
  })
})
