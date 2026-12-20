import { render, screen, within } from '@/test-utils'
import { describe, expect, it } from 'vitest'
import { LAW_VIENNA, PROFILE_REVIEW } from '@/app/dev/_fixtures/project-setup-profile'
import type { ProjectLawUse } from '@/lib/base-knowledge/wire/project-law'
import type { IntakeView } from '@/lib/project-intake/types'
import { RulesCard } from './rules-card'

const use = (over: Partial<ProjectLawUse> & Pick<ProjectLawUse, 'workId' | 'title'>): ProjectLawUse => ({
  editionId: null,
  role: 'binding',
  qualifier: null,
  designation: null,
  editionLabel: null,
  applicability: null,
  sourceUrl: null,
  ...over,
})

const withUses = (uses: ProjectLawUse[]): IntakeView => ({ ...PROFILE_REVIEW, applicableLaw: { ...LAW_VIENNA, uses } })

const chipNames = (): string[] =>
  within(screen.getByTestId('profile-rules'))
    .getAllByRole('button')
    .map((chip) => chip.textContent ?? '')

describe('RulesCard names each law readably', () => {
  it('names a work without a designation by its title, never by its id', () => {
    render(
      <RulesCard
        view={withUses([
          use({ workId: 'work:oib-begriffsbestimmungen', editionId: 'edition:oib-begriffsbestimmungen-2025', title: 'Begriffsbestimmungen', editionLabel: 'Ausgabe September 2025' }),
          use({ workId: 'work:oib-zitierte-normen', title: 'Zitierte Normen und sonstige technische Regelwerke' }),
        ])}
      />,
    )
    expect(chipNames()).toEqual(['Begriffsbestimmungen Ausgabe September 2025', 'Zitierte Normen und sonstige technische Regelwerke'])
    expect(screen.getByTestId('profile-rules')).not.toHaveTextContent('work:')
  })

  it('shows a designation that equals its edition label once', () => {
    render(
      <RulesCard
        view={withUses([
          use({
            workId: 'work:eu-cpr',
            editionId: 'edition:eu-cpr-305-2011',
            title: 'Bauproduktenverordnung',
            designation: 'Verordnung (EU) Nr. 305/2011',
            editionLabel: 'Verordnung (EU) Nr. 305/2011',
          }),
        ])}
      />,
    )
    expect(chipNames()).toEqual(['Verordnung (EU) Nr. 305/2011'])
    expect(screen.getByRole('button', { name: 'Verordnung (EU) Nr. 305/2011, binding' })).toBeInTheDocument()
  })
})
