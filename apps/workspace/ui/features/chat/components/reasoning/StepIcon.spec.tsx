// @disk-inputs: ../../contracts/wire/v2/**, ../contracts/wire/v2, contracts/wire/v2
import { fireEvent, render, screen } from '@/test-utils'
import { describe, expect, test } from 'vitest'
import type { StoredAction, StoredThinkingStep } from '@/lib/conversations/message-provenance'
import { workRounds } from '../../lib/work-list'
import { ChatThinking } from '../ChatThinking'
import { createStep, header } from '../chat-thinking.fixtures'
import { StepIcon } from './StepIcon'
import { RoundCalls } from './WorkList'

const DRIVE = '3c2b1a0f-9e8d-4c7b-a6f5-4e3d2c1b0a9f'
const NOTION = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d'
const pathOf = (id: string) => `/api/connectors/${id}/icon`

const used = (connectorId?: string, title?: string, fields: Partial<StoredAction> = {}): StoredAction => ({
  verb: 'workspace',
  status: 'ok',
  target: 'connector-call',
  ...(connectorId ? { connectorId } : {}),
  ...(title ? { title } : {}),
  ...fields,
})

const step = (id: string, action: StoredAction): StoredThinkingStep =>
  createStep({ id, kind: 'action', tool: undefined, round: 0, callId: id, isComplete: action.status !== 'running', action })

const tile = (within: ParentNode) => within.querySelector('[data-slot="connector-icon"]')
const pictures = (within: ParentNode) => [...within.querySelectorAll('[data-slot="connector-icon"] img')].map((img) => img.getAttribute('src'))

describe('the icon of a step', () => {
  test('is the service’s own for one connector, and its first letter where that cannot be loaded', () => {
    const { container } = render(<StepIcon action={used(DRIVE, 'Google Drive')} className="size-4" />)
    expect(pictures(container)).toEqual([pathOf(DRIVE)])
    fireEvent.error(container.querySelector('img')!)
    expect(tile(container)).toHaveTextContent(/^G$/)
  })

  test('is a plug for several connectors, and for one that has neither a picture nor a name yet', () => {
    const { container, rerender } = render(<StepIcon action={used(undefined, undefined, { target: 'connector-tool-find' })} className="size-4" />)
    expect(container.querySelector('.lucide-plug')).not.toBeNull()

    rerender(<StepIcon action={used(DRIVE, undefined, { status: 'running' })} className="size-4" />)
    expect(pictures(container)).toEqual([pathOf(DRIVE)])
    fireEvent.error(container.querySelector('img')!)
    expect(tile(container)).toBeNull()
    expect(container.querySelector('.lucide-plug')).not.toBeNull()
  })

  test('stays the usual one for every other step', () => {
    const { container } = render(<StepIcon action={{ verb: 'workspace', status: 'ok', target: 'project-list' }} className="size-4" />)
    expect(container.querySelector('.lucide-layout-grid')).not.toBeNull()
  })
})

describe('where a step stands', () => {
  test('each row and the folded step show the icon of their connector', () => {
    const [round] = workRounds([step('a', used(DRIVE, 'Google Drive')), step('b', used(NOTION, 'Notion'))])
    const { container, rerender } = render(<RoundCalls round={round!} />)
    expect(screen.getByText('Uses Google Drive')).toBeInTheDocument()
    expect(pictures(container)).toEqual([pathOf(DRIVE), pathOf(NOTION)])

    rerender(<RoundCalls round={round!} foldable />)
    expect(pictures(screen.getByTestId('work-round-gist'))).toEqual([pathOf(DRIVE), pathOf(NOTION)])
  })

  test('the running line shows it from the start, before the name is known', () => {
    const { container } = render(<ChatThinking steps={[step('a', used(DRIVE, undefined, { status: 'running' }))]} isThinking />)
    expect(header().getByText('Uses a connector …')).toBeInTheDocument()
    expect(pictures(container.querySelector('[data-derivation-activity]')!)).toEqual([pathOf(DRIVE)])
  })

  test('the running line of another step has none', () => {
    const { container } = render(
      <ChatThinking steps={[step('a', used(DRIVE, 'Google Drive')), step('b', { verb: 'workspace', status: 'running', target: 'project-list' })]} isThinking />
    )
    expect(tile(container.querySelector('[data-derivation-activity]')!)).toBeNull()
  })

  test('a call that waits for a yes is told once, by the line that asks for it', () => {
    const asked = [step('a', used(DRIVE, 'Google Drive', { proposed: true }))]
    const { rerender } = render(<ChatThinking steps={asked} isThinking={false} />)
    expect(screen.getByTestId('derivation-single')).toBeInTheDocument()

    rerender(<ChatThinking steps={asked} isThinking={false} besidePrompt />)
    expect(screen.queryByTestId('derivation-single')).not.toBeInTheDocument()
  })

  test('a turn of one call ends on its connector', () => {
    render(<ChatThinking steps={[step('a', used(DRIVE, 'Google Drive'))]} isThinking={false} />)
    const single = screen.getByTestId('derivation-single')
    expect(single).toHaveTextContent('Used Google Drive')
    expect(pictures(single)).toEqual([pathOf(DRIVE)])
  })
})
