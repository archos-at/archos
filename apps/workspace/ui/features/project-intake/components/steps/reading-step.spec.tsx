import { render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  READING_COMPLETED,
  READING_FAILED,
  READING_QUEUED,
  READING_READY,
  READING_READY_WITH_REST,
  READING_RUNNING,
  READING_SITE_SEARCHING,
  READING_WAITING,
} from '@/app/dev/_fixtures/project-setup-reading'
import type { IntakeView } from '@/lib/project-intake/types'
import { SetupFooter, StepFooterProvider, useStepFooterChannel } from '../setup-frame'
import { ReadingStep } from './reading-step'
import type { SetupStepProps } from './types'
import { PRODUCT_NAME } from '@/lib/brand'

vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({
    fileUpload: {
      acceptedTypes: '.pdf',
      acceptedMimeTypes: ['application/pdf'],
      maxFileSize: 100 * 1024 * 1024,
      maxTotalSize: 100 * 1024 * 1024,
      maxFileCount: 10,
    },
  }),
}))

const onNext = vi.fn()
const onGoTo = vi.fn()
const onReread = vi.fn()

function props(view: IntakeView, overrides: Partial<SetupStepProps> = {}): SetupStepProps {
  return {
    view,
    projectId: view.projectId,
    busy: false,
    canDecide: view.canDecide && view.status !== 'completed',
    canUpload: view.status !== 'completed',
    uploading: false,
    onDecide: vi.fn(async () => true),
    onFiles: vi.fn(),
    onReread,
    onNext,
    onGoTo,
    ...overrides,
  }
}

function Framed({ children }: { children: ReactNode }) {
  const { channel, progress, ownsPrimary, slotRef } = useStepFooterChannel()
  return (
    <StepFooterProvider value={channel}>
      {children}
      <SetupFooter step="reading" progress={progress} ownsPrimary={ownsPrimary} slotRef={slotRef} onNext={onNext} />
    </StepFooterProvider>
  )
}

const setup = (view: IntakeView, overrides: Partial<SetupStepProps> = {}) =>
  render(
    <Framed>
      <ReadingStep {...props(view, overrides)} />
    </Framed>
  )
const milestone = (id: string) => screen.getByTestId(`reading-milestone-${id}`)
const footer = () => within(screen.getByTestId('intake-setup-footer'))

describe('ReadingStep', () => {
  beforeEach(() => vi.clearAllMocks())

  describe('while the agent reads', () => {
    it('shows how many documents are evaluated and the milestones with the view’s own numbers', () => {
      setup(READING_RUNNING)

      expect(screen.getByRole('heading', { level: 1, name: `${PRODUCT_NAME} is evaluating your documents` })).toBeInTheDocument()
      expect(screen.getByRole('progressbar', { name: '9 of 23 documents evaluated for the profile' })).toBeInTheDocument()
      expect(screen.getByTestId('reading-documents')).toHaveTextContent(/Evaluated for the profile9of 23/)
      const rows = within(screen.getByTestId('reading-milestones')).getAllByRole('listitem')
      expect(rows.map((row) => row.dataset.testid)).toEqual([
        'reading-milestone-site',
        'reading-milestone-values',
        'reading-milestone-contradictions',
        'reading-milestone-gaps',
      ])
      expect(milestone('site')).toHaveTextContent('Site determined')
      expect(milestone('site')).toHaveTextContent('Wien')
      expect(milestone('values')).toHaveTextContent(/^Values found \(done\)3$/)
      expect(milestone('contradictions')).toHaveTextContent('none so far')
      expect(milestone('gaps')).toHaveTextContent('after the evaluation')
      expect(milestone('gaps')).toHaveAttribute('data-state', 'pending')
    })

    it('shows what it found so far, each value with its document and page', () => {
      setup(READING_RUNNING)

      const feed = screen.getByTestId('reading-found')
      expect(within(feed).getByRole('heading', { name: 'Found so far' })).toBeInTheDocument()
      const rows = within(feed).getAllByTestId('reading-found-value')
      expect(rows).toHaveLength(3)
      expect(feed).toHaveTextContent('Bescheid, p. 1')
      expect(feed).not.toHaveTextContent('.pdf')
    })

    it('calls a value that arrives while the page is open just found, and puts it first', () => {
      const { rerender } = setup(READING_RUNNING)
      const extra = READING_READY.groups.flatMap((group) => group.items).find((item) => item.key.startsWith('escape_level'))
      expect(extra).toBeDefined()
      const next: IntakeView = {
        ...READING_RUNNING,
        groups: [...READING_RUNNING.groups, { stage: 'x', title: 'x', items: extra ? [extra] : [] }],
      }
      rerender(
        <Framed>
          <ReadingStep {...props(next)} />
        </Framed>
      )

      const feed = screen.getByTestId('reading-found')
      expect(within(feed).getByRole('heading', { name: 'Just found' })).toBeInTheDocument()
      expect(within(feed).getAllByTestId('reading-found-value')[0]).toHaveAttribute('data-fresh', 'true')
    })

    it('offers adding documents quietly in the footer, and nothing to read while it reads', () => {
      setup(READING_RUNNING)
      expect(footer().getAllByRole('button', { name: 'Add documents' }).length).toBeGreaterThan(0)
      expect(screen.queryByTestId('reading-unread')).toBeNull()
    })

    it('lets the person go on in the background while it reads, and to the questions once it is done', async () => {
      const onLeave = vi.fn()
      const { unmount } = setup(READING_RUNNING, { onLeave })
      await userEvent.click(footer().getByRole('button', { name: 'Continue in the background' }))
      expect(onLeave).toHaveBeenCalledTimes(1)
      unmount()
      setup(READING_READY, { onLeave })
      await userEvent.click(footer().getByRole('button', { name: 'On to the questions' }))
      expect(onNext).toHaveBeenCalledTimes(1)
    })

    it('says which files are filed though they cannot be read', () => {
      setup({ ...READING_RUNNING, counts: { ...READING_RUNNING.counts, filedUnread: 4 } })
      expect(screen.getByTestId('reading-filed-unread')).toHaveTextContent(
        `27 filed, 23 readable. ${PRODUCT_NAME} cannot read 4 files. They are kept in the filing anyway.`
      )
    })

    it('looks for the site while no Bundesland is known', () => {
      setup(READING_SITE_SEARCHING)
      expect(milestone('site')).toHaveTextContent('Looking for the site')
      expect(milestone('site')).toHaveAttribute('data-state', 'active')
    })
  })

  describe('before and after', () => {
    it('leads on without documents while there are none, and offers the filing beside it', async () => {
      setup(READING_WAITING)

      expect(screen.getByRole('heading', { name: 'No documents yet' })).toBeInTheDocument()
      expect(within(screen.getByTestId('reading-milestones')).getAllByRole('listitem')).toHaveLength(1)
      expect(screen.queryByTestId('reading-documents')).toBeNull()
      expect(screen.queryByRole('button', { name: 'On to the questions' })).toBeNull()
      await userEvent.click(footer().getAllByRole('button', { name: 'Go to filing' })[0])
      expect(onGoTo).toHaveBeenCalledWith('filing')
      await userEvent.click(footer().getByRole('button', { name: 'Continue without documents' }))
      expect(onNext).toHaveBeenCalledTimes(1)
    })

    it('says the documents are here and nothing is read yet while the reading is queued', () => {
      setup(READING_QUEUED)
      expect(screen.getByTestId('reading-documents')).toHaveTextContent(/Evaluated for the profile0of 23/)
      expect(milestone('contradictions')).toHaveAttribute('data-state', 'pending')
      expect(screen.getByTestId('reading-band')).toHaveTextContent('You do not have to wait.')
    })

    it('shows what the reading found once it is done, its own summary included', () => {
      setup(READING_READY)

      expect(screen.getByRole('heading', { name: `${PRODUCT_NAME} has evaluated your documents` })).toBeInTheDocument()
      expect(screen.getByTestId('reading-documents')).toHaveTextContent(/Evaluated for the profile23of 23/)
      expect(milestone('contradictions')).toHaveTextContent(/Contradictions \(needs you\)6$/)
      expect(milestone('contradictions')).toHaveAttribute('data-state', 'attention')
      expect(milestone('gaps')).toHaveTextContent('9')
      expect(screen.getByRole('heading', { name: 'Found, among others' })).toBeInTheDocument()
      expect(screen.getByTestId('reading-band')).not.toHaveTextContent('You do not have to wait')

      expect(screen.getByTestId('reading-summary')).toHaveTextContent('Die Geschoßanzahl ist widersprüchlich')
    })

    it('says how many documents stayed unread, and reads them on request', async () => {
      setup(READING_READY_WITH_REST)

      expect(screen.getByTestId('reading-documents')).toHaveTextContent(/Evaluated for the profile21of 23/)
      expect(screen.getByTestId('reading-unread')).toHaveTextContent('2 documents not evaluated for the profile yet')
      await userEvent.click(screen.getByRole('button', { name: 'Evaluate the 2 documents that are not evaluated yet' }))
      expect(onReread).toHaveBeenCalledTimes(1)
    })

    it('does not offer reading to a person who may not decide', () => {
      setup(READING_READY_WITH_REST, { canDecide: false })
      expect(screen.getByTestId('reading-unread')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /Evaluate the/ })).toBeNull()
    })

    it('keeps what a failed reading found, and offers another reading as the one action', async () => {
      setup(READING_FAILED)

      expect(screen.getByRole('heading', { name: `${PRODUCT_NAME} stopped evaluating` })).toBeInTheDocument()
      expect(screen.getByTestId('reading-documents')).toHaveTextContent(/Evaluated for the profile9of 23/)
      expect(milestone('values')).toHaveAttribute('data-state', 'done')
      expect(screen.queryByTestId('reading-unread')).toBeNull()
      expect(screen.getAllByRole('button', { name: 'On to the questions anyway' }).length).toBeGreaterThan(0)
      await userEvent.click(screen.getByRole('button', { name: 'Evaluate again' }))
      expect(onReread).toHaveBeenCalledTimes(1)
    })

    it('offers a reader who may not decide no retry after a failed reading', () => {
      setup(READING_FAILED, { canDecide: false })
      expect(screen.queryByRole('button', { name: 'Evaluate again' })).toBeNull()
    })

    it('shows a finished setup without a way to add documents', () => {
      setup(READING_COMPLETED)
      expect(screen.getByRole('heading', { name: `${PRODUCT_NAME} has evaluated your documents` })).toBeInTheDocument()
      expect(milestone('gaps')).toHaveTextContent('none')
      expect(screen.queryByRole('button', { name: 'Add documents' })).toBeNull()
      expect(screen.getByTestId('reading-summary')).toBeInTheDocument()
    })
  })
})
