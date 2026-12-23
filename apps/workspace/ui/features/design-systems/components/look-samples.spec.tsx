import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { I18nProvider } from '@/i18n'
import type { ColorSlot, DesignJson } from '@/adapters/api/design-systems-client'
import { PAGE_SIZES } from '@/shared/document-design/compiler/slots.mjs'
import { standardLook } from '../lib/example-look'
import { lookDrawing } from '../lib/look-drawing'
import { LookStage } from './look-stage'

function draw(language: Record<string, string>, { name = 'Atelier Nord', logo = null }: { name?: string; logo?: string | null } = {}): void {
  const design: DesignJson = { ...standardLook(name), language }
  render(
    <I18nProvider initialLocale="en" fixedLocale>
      <LookStage design={design} logo={logo} />
    </I18nProvider>
  )
}

const page = () => screen.getByTestId('design-system-sample-page')
const slide = () => screen.getByTestId('design-system-sample-slide')

describe('the sheets a look is judged by', () => {
  it.each(Object.entries(PAGE_SIZES))('draws %s at the size its files have', (size, [width, height]) => {
    const design = standardLook('Atelier Nord')
    const { page } = lookDrawing({ ...design, page: { ...(design.page as object), size } } as DesignJson)
    expect(page.width / page.height).toBeCloseTo(width / height)
    expect(page.width).toBeCloseTo((width / 25.4) * 72)
  })

  it.each([
    ['findings', '#c42b1c', '#0f0e0d'],
    ['figures', '#0f0e0d', '#8a8784'],
    ['titles', '#0f0e0d', '#8a8784'],
  ])('colours the bar a chart is about as a deck does, with the colour on %s', (accent, mark, rest) => {
    draw({ accent })
    expect(within(slide()).getByTestId('sample-bar-mark').getAttribute('style')).toContain(mark)
    for (const bar of within(slide()).getAllByTestId('sample-bar-rest')) expect(bar.getAttribute('style')).toContain(rest)
  })

  it.each([
    ['#fffef8', true],
    ['#1d4ed8', false],
  ])('closes a table head in %s with a rule only where its ground is not seen', (accent, ruled) => {
    const design: DesignJson = { ...standardLook('Atelier Nord'), language: { tables: 'head' } }
    ;(design.color.accent as ColorSlot).value = accent
    expect(lookDrawing(design).headRule).toBe(ruled)
  })

  it('keeps a long office name inside the page', () => {
    draw({}, { name: 'Architekturbüro Müller-Lüdenscheidt und Partner Ziviltechnikergesellschaft mbH' })
    const name = within(page()).getByText(/^Architekturbüro/)
    expect(name.className).toContain('line-clamp-2')
    expect(name.style.maxWidth).not.toBe('')
  })

  it.each([
    ['top-right', ['number', 'text']],
    ['top-left', ['text', 'number']],
    ['bottom-right', ['number', 'text']],
    ['bottom-left', ['text', 'number']],
  ])('puts the page number away from a logo at the %s', (logo, order) => {
    draw({ logo }, { logo: 'blob:logo' })
    for (const [sheet, number] of [[page(), '1 / 12'], [slide(), '4']] as const) {
      const foot = within(sheet).getByTestId('sample-foot')
      expect([...foot.children].map((child) => (child.textContent === number ? 'number' : 'text'))).toEqual(order)
    }
  })
})
