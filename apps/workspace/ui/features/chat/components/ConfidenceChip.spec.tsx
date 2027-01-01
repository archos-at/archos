import { render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { describe, test, expect } from 'vitest'
import { ConfidenceChip } from './ConfidenceChip'
import { PRODUCT_NAME } from '@/lib/brand'

describe('ConfidenceChip', () => {
  test('shows the ungrounded reason in the tooltip when capped for grounding', async () => {
    const user = userEvent.setup()
    render(<ConfidenceChip confidence="low" cappedReason="ungrounded" />)

    await user.hover(screen.getByRole('button'))

    expect(
      (await screen.findAllByText(/Low confidence: answer not backed by sources\./)).length
    ).toBeGreaterThan(0)
  })

  test('shows the quote-unverified reason in the tooltip when a quote could not be verified', async () => {
    const user = userEvent.setup()
    render(<ConfidenceChip confidence="medium" cappedReason="quote_unverified" />)

    await user.hover(screen.getByRole('button'))

    expect(
      (
        await screen.findAllByText(
          /A quote could not be verified verbatim against the source; the assessment is capped accordingly\./
        )
      ).length
    ).toBeGreaterThan(0)
  })
})

describe('ConfidenceChip on a stored per-sentence turn (ADR-0125)', () => {
  test('keeps the copy of the rule it was stored under', async () => {
    const user = userEvent.setup()
    render(<ConfidenceChip confidence="low" cappedReason="normative_claim_uncited" version={2} />)

    await user.hover(screen.getByRole('button'))

    expect(
      (await screen.findAllByText(/A workspace record or a measurement does not back a legal statement\./)).length
    ).toBeGreaterThan(0)
    expect((await screen.findAllByText(/held to the weakest statement/)).length).toBeGreaterThan(0)
  })
})

describe('ConfidenceChip while the check runs after the answer', () => {
  test('gives way to the level once the check has landed', () => {
    render(
      <ConfidenceChip
        confidence="medium"
        version={2}
        pending
        check={{ status: 'judged', level: 'high', findings: [], sourcesChecked: 1 }}
      />
    )

    expect(screen.queryByTestId('confidence-check-pending')).not.toBeInTheDocument()
    expect(screen.getByRole('button')).toHaveAccessibleName('Confidence: medium, source check of the answer')
  })
})

describe('ConfidenceChip for a checked answer (ADR-0139)', () => {
  const finding = {
    statement: 'The stair is 1.50 m wide',
    problem: 'contradicted',
    reason: 'the section gives 1.10 m',
    source: '[1] Section A-A.pdf, p.2',
  } as const

  test('names what the check found, and the source it checked against', async () => {
    const user = userEvent.setup()
    render(
      <ConfidenceChip
        confidence="low"
        reason="Everything is backed."
        version={2}
        check={{ status: 'judged', level: 'low', findings: [finding], sourcesChecked: 3 }}
      />
    )

    expect(screen.getByRole('button')).toHaveAccessibleName('Confidence: low, source check of the answer')
    await user.hover(screen.getByRole('button'))

    const findings = (await screen.findAllByTestId('confidence-check-findings'))[0]
    expect(findings).toHaveTextContent('The stair is 1.50 m wide')
    expect(findings).toHaveTextContent('The source says something else: the section gives 1.10 m')
    expect(findings).toHaveTextContent('Checked against [1] Section A-A.pdf, p.2')
    expect((await screen.findAllByTestId('confidence-check-scope'))[0]).toHaveTextContent(
      'Checked against 3 sources.'
    )
    expect(screen.queryByText(/Everything is backed\./)).not.toBeInTheDocument()
  })

  test('tells a silent source from a statement of law without a citation', async () => {
    const user = userEvent.setup()
    const silent = {
      statement: 'Treppe 1,20 m',
      problem: 'unbacked',
      reason: '',
      source: '[2] OIB-RL 4',
    } as const
    const law = {
      statement: 'Ein Handlauf ist Pflicht',
      problem: 'unbacked',
      reason: '',
      source: 'none',
    } as const
    render(
      <ConfidenceChip
        confidence="medium"
        check={{
          status: 'judged',
          level: 'medium',
          findings: [silent, law],
          sourcesChecked: 1,
        }}
      />
    )

    await user.hover(screen.getByRole('button'))

    const findings = (await screen.findAllByTestId('confidence-check-findings'))[0]
    const silentLine = within(findings).getByText('„Treppe 1,20 m“').parentElement
    const lawLine = within(findings).getByText('„Ein Handlauf ist Pflicht“').parentElement
    expect(silentLine).toHaveTextContent('The source does not bear this out')
    expect(silentLine).toHaveTextContent('Checked against [2] OIB-RL 4')
    expect(lawLine).toHaveTextContent('Statement of law without a citation')
    expect(lawLine).not.toHaveTextContent('Checked against')
  })

  test.each([
    ['a new check that gave no level', undefined],
    ['an old answer that was stored as high', 'high'],
  ] as const)('says the answer was not checked instead of a level: %s', async (_name, confidence) => {
    const user = userEvent.setup()
    render(
      <ConfidenceChip confidence={confidence} check={{ status: 'judged', findings: [], sourcesChecked: 0 }} />
    )

    expect(screen.getByRole('button')).toHaveAccessibleName('Not checked')
    expect(screen.queryByText(/Confidence:/)).not.toBeInTheDocument()
    await user.hover(screen.getByRole('button'))
    expect((await screen.findAllByText(/^Nothing in this answer could be checked/)).length).toBeGreaterThan(0)
  })

  test('a level something else held down is still shown when nothing was checked', () => {
    render(
      <ConfidenceChip
        confidence="medium"
        cappedReason="law_unsettled"
        check={{ status: 'judged', findings: [], sourcesChecked: 0 }}
      />
    )

    expect(screen.getByRole('button')).toHaveAccessibleName('Confidence: medium, source check of the answer')
  })

  test('sets a condition left out apart from what needs checking', async () => {
    const user = userEvent.setup()
    const note = {
      statement: 'The escape route is at most 40 m',
      problem: 'omitted',
      reason: 'only if the room is not subdivided',
      source: '[1] Guideline 2, 5.1.1',
    } as const
    render(
      <ConfidenceChip
        confidence="high"
        check={{ status: 'judged', level: 'high', findings: [note], sourcesChecked: 1 }}
      />
    )

    await user.hover(screen.getByRole('button'))

    const notes = (await screen.findAllByTestId('confidence-check-notes'))[0]
    expect(notes).toHaveTextContent('Also note')
    expect(notes).toHaveTextContent('Condition the answer does not mention: only if the room is not subdivided')
    expect(screen.queryByTestId('confidence-check-findings')).not.toBeInTheDocument()
  })

  test('says what was not read for an absence, without the names of operations', async () => {
    const user = userEvent.setup()
    const uncovered = {
      statement: 'No approval is expected from you',
      problem: 'uncovered',
      reason: 'Your own review list was not read.',
      source: 'inbox-get, review-get (read)',
    } as const
    render(
      <ConfidenceChip
        confidence="medium"
        check={{ status: 'judged', level: 'medium', findings: [uncovered], sourcesChecked: 2 }}
      />
    )

    await user.hover(screen.getByRole('button'))

    const findings = (await screen.findAllByTestId('confidence-check-findings'))[0]
    expect(findings).toHaveTextContent('Not everything was read for this: Your own review list was not read.')
    expect(findings).not.toHaveTextContent('inbox-get')
  })

  test('with nothing cited, a statement of law without a citation still explains the level', async () => {
    const user = userEvent.setup()
    render(
      <ConfidenceChip
        confidence="medium"
        check={{
          status: 'judged',
          level: 'medium',
          findings: [{ statement: 'Ein Handlauf ist Pflicht', problem: 'unbacked', reason: '', source: 'none' }],
          sourcesChecked: 0,
        }}
      />
    )

    await user.hover(screen.getByRole('button'))

    expect((await screen.findAllByText(/^Medium: no source says otherwise, but a point is unproven/)).length).toBeGreaterThan(0)
    expect((await screen.findAllByTestId('confidence-check-scope'))[0]).toHaveTextContent('No source to check against.')
  })

  test('a check made under the old rule shows its level and no findings', async () => {
    const user = userEvent.setup()
    render(
      <ConfidenceChip
        confidence="low"
        check={{ status: 'judged', level: 'low', findings: [finding] }}
      />
    )

    expect(screen.getByRole('button')).toHaveAccessibleName('Evidence check of the answer: low')
    await user.hover(screen.getByRole('button'))

    expect(screen.queryByTestId('confidence-check-findings')).not.toBeInTheDocument()
  })

  test('says when a quote the server could not find capped the level', async () => {
    const user = userEvent.setup()
    render(
      <ConfidenceChip
        confidence="medium"
        cappedReason="quote_unverified"
        check={{ status: 'judged', level: 'high', findings: [] }}
      />
    )

    await user.hover(screen.getByRole('button'))

    expect((await screen.findAllByText(/A quotation could not be confirmed word for word/)).length).toBeGreaterThan(0)
    expect(screen.queryByTestId('confidence-check-findings')).not.toBeInTheDocument()
  })

  test('says when building law the records do not settle capped the level (ADR-0175)', async () => {
    const user = userEvent.setup()
    render(
      <ConfidenceChip
        confidence="medium"
        cappedReason="law_unsettled"
        check={{ status: 'judged', level: 'high', findings: [] }}
      />
    )

    await user.hover(screen.getByRole('button'))

    expect((await screen.findAllByText(/Which edition binds at this site is not yet settled/)).length).toBeGreaterThan(0)
  })

  test('says when an open point the answer names itself capped the level', async () => {
    const user = userEvent.setup()
    render(
      <ConfidenceChip
        confidence="medium"
        cappedReason="open_point"
        reason="Bindung der OIB-RL 2 nicht an der Quelle geprüft"
        check={{ status: 'judged', level: 'high', findings: [] }}
      />
    )

    await user.hover(screen.getByRole('button'))

    expect((await screen.findAllByText(/Capped by the answer itself: an open point it names/)).length).toBeGreaterThan(0)
  })

  test('an unavailable check shows no level and says the check did not run', async () => {
    const user = userEvent.setup()
    render(<ConfidenceChip confidence={null} check={{ status: 'unavailable', findings: [] }} />)

    expect(screen.getByTestId('confidence-check-unavailable')).toHaveTextContent('Evidence check unavailable')
    expect(screen.queryByText(/Confidence:/)).not.toBeInTheDocument()
    await user.hover(screen.getByRole('button'))
    expect((await screen.findAllByText(new RegExp(String.raw`so ${PRODUCT_NAME} shows no level`))).length).toBeGreaterThan(0)
  })
})

describe('ConfidenceChip, as its verdict comes in', () => {
  const lands = (): Element | null => screen.getByRole('button').closest('.animate-text-lands')

  test('a verdict the reader waited for rises into place', () => {
    const { rerender } = render(<ConfidenceChip confidence="low" pending />)
    expect(lands()).toBeNull()

    rerender(<ConfidenceChip confidence="low" cappedReason="ungrounded" />)

    expect(lands()).not.toBeNull()
  })

  test('a verdict that was there with the answer stands still', () => {
    render(<ConfidenceChip confidence="low" cappedReason="ungrounded" />)

    expect(lands()).toBeNull()
  })
})
