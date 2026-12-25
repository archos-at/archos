import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test } from 'vitest'
import { useChatStore } from '../store'
import type { CitedDocument } from '../lib/citations'
import { AnswerSourcesRow } from './AnswerSourcesRow'
import { CurrentProjectProvider } from '@/features/projects/lib/current-project'

const oibDoc: CitedDocument = {
  id: 'doc-oib',
  title: 'OIB-Richtlinie 2',
  fileName: 'oib-rl_2.pdf',
  kind: 'building_law',
  lane: 'building_law_oib',
  tint: 'oib',
  authority: 'OIB',
  loci: [{ key: 'l1', page: 12, number: 1, isCited: true }],
}

describe('AnswerSourcesRow in a closed project (ADR-0090)', () => {
  const projectDoc: CitedDocument = {
    id: 'doc-plan',
    title: 'Einreichplan EG',
    fileName: 'einreichplan-eg.pdf',
    kind: 'project',
    tint: 'project',
    loci: [{ key: 'l1', page: 4, number: 1, isCited: true }],
  }

  test("names the project and that it is closed beside each of its files, and only its files", async () => {
    render(
      <CurrentProjectProvider
        value={{ id: 'p1', name: 'Seestadt D12', status: 'closed', closedAt: null, readsBecauseClosed: false, lifecycle: { status: 'closed' as const, pausedAt: null, closedAt: null, closedOutcome: null, suggestedOutcome: null, endedOn: null, startedOn: null, suggestedEndedOn: null }, canChangeStatus: false }}
      >
        <AnswerSourcesRow documents={[projectDoc, oibDoc]} anchorPrefix="test-" />
      </CurrentProjectProvider>
    )
    expect(screen.getAllByText(/Seestadt D12 · closed/)).toHaveLength(1)
  })

  test('says nothing of the kind in an active project', async () => {
    render(
      <CurrentProjectProvider value={{ id: 'p1', name: 'Seestadt D12', status: 'active', closedAt: null, readsBecauseClosed: false, lifecycle: { status: 'active' as const, pausedAt: null, closedAt: null, closedOutcome: null, suggestedOutcome: null, endedOn: null, startedOn: null, suggestedEndedOn: null }, canChangeStatus: false }}>
        <AnswerSourcesRow documents={[projectDoc]} anchorPrefix="test-" />
      </CurrentProjectProvider>
    )
    expect(screen.queryByText(/closed/)).toBeNull()
  })

  test('judges a file from another project by that project’s status, not the chat’s (ADR-0094)', async () => {
    const fromClosed: CitedDocument = { ...projectDoc, id: 'doc-ref', project: { id: 'p9', name: 'Wohnbau Graz', status: 'closed' } }
    const fromRunning: CitedDocument = { ...projectDoc, id: 'doc-run', project: { id: 'p8', name: 'Schule Linz', status: 'active' } }
    render(
      <CurrentProjectProvider value={{ id: 'p1', name: 'Seestadt D12', status: 'closed', closedAt: null, readsBecauseClosed: false, lifecycle: { status: 'closed' as const, pausedAt: null, closedAt: null, closedOutcome: null, suggestedOutcome: null, endedOn: null, startedOn: null, suggestedEndedOn: null }, canChangeStatus: false }}>
        <AnswerSourcesRow documents={[fromClosed, fromRunning]} anchorPrefix="test-" />
      </CurrentProjectProvider>
    )
    expect(screen.getAllByText(/Closed project/)).toHaveLength(1)
    expect(screen.queryByText(/Seestadt D12 · closed/)).toBeNull()
  })
})

describe('AnswerSourcesRow precedents from another project (ADR-0094)', () => {
  const traufe: CitedDocument = {
    id: 'doc-traufe',
    title: 'Detail Traufe',
    fileName: 'detail-traufe.pdf',
    kind: 'project',
    tint: 'project',
    snippet: 'Die Traufe ist hinterlüftet ausgeführt.',
    loci: [{ key: 'l1', page: 3, number: 1, isCited: true }],
  }
  const current = { id: 'p1', name: 'Seestadt D12', status: 'active' as const, closedAt: null, readsBecauseClosed: false, lifecycle: { status: 'active' as const, pausedAt: null, closedAt: null, closedOutcome: null, suggestedOutcome: null, endedOn: null, startedOn: null, suggestedEndedOn: null }, canChangeStatus: false }

  afterEach(() => useChatStore.setState({ projectId: null }))

  test('is labelled a precedent, with its project, that project’s status and the Land the agent stated', async () => {
    const user = userEvent.setup()
    const precedent: CitedDocument = {
      ...traufe,
      project: {
        id: 'p9',
        name: 'Wohnbau Graz',
        status: 'closed',
        federalStateNote: 'Steiermark — nicht das Bundesland dieses Projekts',
      },
    }
    render(
      <CurrentProjectProvider value={current}>
        <AnswerSourcesRow documents={[precedent]} anchorPrefix="test-" />
      </CurrentProjectProvider>
    )

    await user.hover(await screen.findByRole('button', { name: 'Preview source: Detail Traufe · Wohnbau Graz' }))

    expect(await screen.findByText('Precedent')).toBeInTheDocument()
    expect(screen.queryByText('Project knowledge')).toBeNull()
    expect(screen.getAllByText(/Wohnbau Graz · closed · Steiermark — nicht das Bundesland/)).not.toHaveLength(0)
  })

  test('a file of the chat’s own project stays Project knowledge, with no precedent line', async () => {
    const user = userEvent.setup()
    const own: CitedDocument = { ...traufe, project: { id: 'p1', name: 'Seestadt D12', status: 'active' } }
    useChatStore.setState({ projectId: 'p1' })
    render(
      <CurrentProjectProvider value={current}>
        <AnswerSourcesRow documents={[own]} anchorPrefix="test-" />
      </CurrentProjectProvider>
    )

    await user.hover(await screen.findByRole('button', { name: 'Preview source: Detail Traufe · Seestadt D12' }))

    expect(await screen.findByText('Project knowledge')).toBeInTheDocument()
    expect(screen.queryByText('Precedent')).toBeNull()
    expect(screen.queryByText(/Seestadt D12 · active/)).toBeNull()
  })
})

describe('AnswerSourcesRow beside a card that names its documents', () => {
  const compared: CitedDocument = { ...oibDoc, id: 'plan-d', title: 'Grundriss D', fileName: 'Grundriss_D.pdf', isNamedByCard: true, loci: [] }

  test('neither repeats them nor calls the answer unsourced', () => {
    const { container } = render(<AnswerSourcesRow documents={[compared]} anchorPrefix="test-" />)
    expect(container).toBeEmptyDOMElement()
  })

  test('still names what else the answer cites', () => {
    render(<AnswerSourcesRow documents={[oibDoc, compared]} anchorPrefix="test-" />)
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
  })
})
