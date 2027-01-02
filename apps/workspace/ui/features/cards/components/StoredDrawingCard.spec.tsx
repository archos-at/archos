import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { I18nProvider } from '@/i18n'
import { validateAnswerCards, type AnswerCard } from '@/shared/cards/schemas'
import { STORED_DRAWING_CARDS, STORED_DRAWINGS } from '../stored-drawings.fixtures'
import { AnswerCardItem } from './AnswerCards'

const show = (card: AnswerCard) =>
  render(
    <I18nProvider initialLocale="de">
      <AnswerCardItem card={card} index={0} />
    </I18nProvider>
  )

const rowOf = async (label: string) => (await screen.findAllByRole('cell', { name: label }))[0].closest('tr') as HTMLElement

describe('a drawing card an older answer stored', () => {
  it('shows its measures, its limits and what was said about them as a table', async () => {
    show(validateAnswerCards([STORED_DRAWINGS.stair_diagram])[0] as AnswerCard)
    const width = await rowOf('Nutzbare Laufbreite')
    expect(within(width).getByText('110 cm')).toBeInTheDocument()
    expect(within(width).getByText('>= 120 cm')).toBeInTheDocument()
    expect(screen.getAllByText('Treppenlauf – Steigungsverhältnis').length).toBeGreaterThan(0)
  })

  it.each(STORED_DRAWING_CARDS)('shows one of each, %#', async (card) => {
    show(card)
    expect((await screen.findAllByRole('table')).length).toBeGreaterThan(0)
  })

  it('shows one that sits on a surface', async () => {
    const { type, ...fields } = STORED_DRAWINGS.egress_diagram
    const surface = { type: 'surface', title: 'Haus B', components: [{ id: 'root', component: 'Column', children: ['a', 'b'] }, { id: 'a', component: type, ...fields }, { id: 'b', component: 'Text', text: 'Mehr dazu' }] }
    show(validateAnswerCards([surface])[0] as AnswerCard)
    expect(await rowOf('Gang → Treppenhaus')).toBeInTheDocument()
  })
})
