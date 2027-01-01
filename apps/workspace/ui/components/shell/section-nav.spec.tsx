import { fireEvent, render, screen } from '@/test-utils'
import { FileText } from 'lucide-react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { SectionNav, type SectionNavItem } from './section-nav'

let pathname = '/office/files'

vi.mock('next/navigation', () => ({ usePathname: () => pathname }))
vi.mock('@/components/motion', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/components/motion')>()
  return {
    ...real,
    motion: {
      ...real.motion,
      span: ({ layoutId, layoutDependency: _, transition, ...rest }: { layoutId?: string; layoutDependency?: string; transition?: { duration?: number } }) => (
        <span {...rest} data-layout-id={layoutId} data-travel={transition?.duration} />
      ),
    },
  }
})

const items: SectionNavItem[] = ['files', 'mail', 'decisions'].map((key) => ({ key, href: `/office/${key}`, icon: FileText, label: key }))

const nav = (props: { orientation?: 'rail' | 'tabs'; track?: boolean; words?: boolean } = {}) => (
  <SectionNav label="Files" items={items} rootHref="/office" pillId="places" orientation="tabs" {...props} />
)

const box = (left: number, width: number) => ({ left, right: left + width, width }) as DOMRect
const link = (name: string) => screen.getByRole('link', { name })
const travel = (slot = 'section-nav-pill') => document.querySelector(`[data-slot="${slot}"]`)!.getAttribute('data-travel')

beforeEach(() => {
  pathname = '/office/files'
})

describe('the pill of a row of tabs', () => {
  test.each([
    ['section-nav-pill', {}],
    ['section-nav-pill', { track: true }],
    ['section-nav-word-rule', { words: true }],
  ])('%s travels briefly to a tab pressed with the pointer (%o)', (slot, props) => {
    const { rerender } = render(nav(props))
    fireEvent.click(link('mail'), { detail: 1 })
    pathname = '/office/mail'
    rerender(nav(props))
    expect(travel(slot)).toBe('0.18')
  })

  test('does not travel for the keyboard, for a place reached without a press, or coming back later', () => {
    const { rerender } = render(nav())
    const go = (to: string) => {
      pathname = `/office/${to}`
      rerender(nav())
    }
    fireEvent.click(link('mail'), { detail: 0 })
    go('mail')
    expect(travel()).toBe('0')
    go('decisions')
    expect(travel()).toBe('0')
    fireEvent.click(link('files'), { detail: 1 })
    go('files')
    go('mail')
    go('files')
    expect(travel()).toBe('0')
  })

  test('does not travel in from a tab the row has scrolled out of sight', () => {
    const { rerender } = render(nav({ track: true }))
    const scroller = link('files').closest('ul')!.parentElement!.parentElement!
    vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue(box(0, 300))
    vi.spyOn(link('files'), 'getBoundingClientRect').mockReturnValue(box(-90, 80))
    vi.spyOn(link('mail'), 'getBoundingClientRect').mockReturnValue(box(20, 80))
    fireEvent.click(link('mail'), { detail: 1 })
    pathname = '/office/mail'
    rerender(nav({ track: true }))
    expect(travel()).toBe('0')
  })

  test('leaves the row where it is when the open tab can be seen, and brings in one that cannot', () => {
    const { rerender } = render(nav())
    const scroller = link('files').closest('ul')!.parentElement!.parentElement!
    Object.defineProperty(scroller, 'clientWidth', { value: 300 })
    Object.defineProperty(link('mail'), 'offsetLeft', { value: 400 })
    Object.defineProperty(link('mail'), 'offsetWidth', { value: 80 })
    vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue(box(0, 300))
    const mail = vi.spyOn(link('mail'), 'getBoundingClientRect').mockReturnValue(box(200, 80))
    pathname = '/office/mail'
    rerender(nav())
    expect(scroller.scrollLeft).toBe(0)
    mail.mockReturnValue(box(400, 80))
    pathname = '/office/files'
    rerender(nav())
    pathname = '/office/mail'
    rerender(nav())
    expect(scroller.scrollLeft).toBe(290)
  })

  test('has a track as wide as its tabs, and is there at once', () => {
    render(nav({ track: true }))
    expect(link('files').closest('ul')).toHaveClass('w-max')
    expect(screen.getByRole('navigation')).not.toHaveClass('arrives')
  })
})

test('the column beside the content draws its pill where the open place is, with nothing to travel from', () => {
  render(nav({ orientation: 'rail' }))
  const pills = Array.from(document.querySelectorAll('[data-slot="section-nav-pill"]'))
  expect(pills.map((pill) => pill.getAttribute('data-layout-id'))).toEqual(['places', null])
})
