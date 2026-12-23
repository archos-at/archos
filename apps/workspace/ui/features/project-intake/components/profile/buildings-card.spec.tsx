import { render, screen } from '@/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { PROFILE_PROPOSED_BUILDINGS } from '@/app/dev/_fixtures/project-setup-profile'
import { BuildingsCard } from './buildings-card'

describe('a building the reading proposes', () => {
  it('quotes a Markdown document in plain words and names no page of it, and keeps the page of a PDF', () => {
    const [inPdf, second] = PROFILE_PROPOSED_BUILDINGS.proposedBuildings
    const inMarkdown = { ...second!, evidence: { kind: 'document' as const, fileName: 'Notiz.md', page: 2, quote: '**Haus B**: 3 Obergeschoße' } }
    render(
      <BuildingsCard buildings={[]} proposals={[inPdf!, inMarkdown]} derivations={[]} canDecide busy={false} onChangeBuilding={vi.fn()} onAnswer={vi.fn()} />
    )
    expect(screen.getByTestId(`profile-proposed-building-${inPdf!.id}`)).toHaveTextContent(/p\.\s1/)
    const row = screen.getByTestId(`profile-proposed-building-${inMarkdown.id}`)
    expect(row).toHaveTextContent('„Haus B: 3 Obergeschoße“')
    expect(row).toHaveTextContent('Notiz.md')
    expect(row).not.toHaveTextContent(/p\.\s2/)
  })
})
