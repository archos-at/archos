import { createRef, type ComponentProps, type ComponentPropsWithoutRef } from 'react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import type { ReviewPersonView } from '@/lib/drawing-reviews/wire'
import type { PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { Composer } from './composer'

const placed = vi.hoisted(() => ({
  content: [] as Array<Record<string, unknown>>,
  anchor: [] as Array<Record<string, unknown>>,
}))

vi.mock('@/components/ui/popover', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/ui/popover')>()
  const { createElement, forwardRef } = await import('react')
  return {
    ...actual,
    PopoverContent: forwardRef<HTMLDivElement, ComponentPropsWithoutRef<typeof PopoverContent>>(function RecordedContent(props, ref) {
      placed.content.push(props)
      return createElement(actual.PopoverContent, { ...props, ref })
    }),
    PopoverAnchor: forwardRef<HTMLDivElement, ComponentPropsWithoutRef<typeof PopoverAnchor>>(function RecordedAnchor(props, ref) {
      placed.anchor.push(props)
      return createElement(actual.PopoverAnchor, { ...props, ref })
    }),
  }
})

const ANNA: ReviewPersonView = {
  personId: 'user_anna',
  name: 'Anna Berger',
  role: 'responds',
  label: null,
  external: false,
  response: null,
  responseNote: null,
  respondedAt: null,
}

function renderComposer(props: Partial<ComponentProps<typeof Composer>> = {}) {
  const onEscape = vi.fn()
  const view = render(
    <Composer
      placeholder="What it is about"
      submitLabel="Set"
      onSubmit={vi.fn(async () => {})}
      onEscape={onEscape}
      testId="draft-body"
      round={{ people: [ANNA], namesAssignee: true }}
      {...props}
    />
  )
  return { ...view, onEscape, field: screen.getByTestId('draft-body') }
}

const lastPlacement = (): Record<string, unknown> => placed.content.at(-1) ?? {}

describe('where the @ list of an annotation opens', () => {
  beforeEach(() => {
    placed.content.length = 0
    placed.anchor.length = 0
  })

  it('hangs under the field, flips where there is no room, and scrolls inside the room it has', async () => {
    const { container, field } = renderComposer()

    await userEvent.type(field, '@Ber')
    const list = await screen.findByTestId('mention-picker')

    expect(lastPlacement()).toMatchObject({ side: 'bottom', align: 'start', avoidCollisions: true })
    expect(list.className).toContain('max-h-[min(16rem,var(--radix-popover-content-available-height,16rem))]')
    expect(screen.getByTestId('draft-body-picker')).toHaveClass('w-[var(--radix-popover-trigger-width)]')
    expect(container.contains(list)).toBe(false)
    expect(field).toHaveFocus()
    expect(field).toHaveValue('@Ber')
  })

  it('opens above a reply field at the foot of its thread, and flips the same way', async () => {
    const { field } = renderComposer({ pickerSide: 'above' })

    await userEvent.type(field, '@')
    await screen.findByTestId('mention-picker')

    expect(lastPlacement()).toMatchObject({ side: 'top', avoidCollisions: true })
  })

  it('hangs from the card it is given, at the card’s width, so the card’s own buttons stay uncovered', async () => {
    const card = createRef<HTMLDivElement>()
    const { field } = renderComposer({ pickerAnchor: card })

    await userEvent.type(field, '@')
    await screen.findByTestId('mention-picker')

    expect(placed.anchor.at(-1)).toMatchObject({ virtualRef: card })
    expect(placed.anchor.some((props) => props.asChild)).toBe(false)
  })

  it('keeps the draft’s own x and width at the screen’s edge, giving way only above and below', async () => {
    const { field } = renderComposer({ pickerAnchor: createRef<HTMLDivElement>() })

    await userEvent.type(field, '@')
    await screen.findByTestId('mention-picker')

    expect(lastPlacement()).toMatchObject({ align: 'start', collisionPadding: { top: 8, bottom: 8, left: 0, right: 0 } })
    expect(screen.getByTestId('draft-body-picker')).toHaveClass('w-[var(--radix-popover-trigger-width)]')
  })

  it('closes on Escape and keeps the draft; the next Escape is the draft’s', async () => {
    const { field, onEscape } = renderComposer()

    await userEvent.type(field, '@')
    await screen.findByTestId('mention-picker')
    await userEvent.keyboard('{Escape}')

    expect(screen.queryByTestId('mention-picker')).toBeNull()
    expect(field).toHaveValue('@')
    expect(onEscape).not.toHaveBeenCalled()

    await userEvent.keyboard('{Escape}')
    expect(onEscape).toHaveBeenCalledTimes(1)
  })
})
