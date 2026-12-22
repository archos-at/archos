import type { JSX } from 'react'
import { render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  PROFILE_CLASS_SHIFT,
  PROFILE_CONFIRMED,
  PROFILE_EVERY_INPUT,
  PROFILE_HIGH_RISE,
  PROFILE_HIGH_RISE_SHIFT,
  PROFILE_NOT_ENTITLED,
  PROFILE_PROPOSED_BUILDINGS,
  PROFILE_READONLY,
  PROFILE_REVIEW,
  PROFILE_SEVERAL_BUILDINGS,
  PROFILE_SITE_UNKNOWN,
  PROFILE_UNCURATED,
} from '@/app/dev/_fixtures/project-setup-profile'
import { INTAKE_CLOSING, INTAKE_READING } from '@/app/dev/_fixtures/project-intake'
import { I18nProvider, type Locale } from '@/i18n'
import type { IntakeView } from '@/lib/project-intake/types'
import { SetupFooter, StepFooterProvider, useStepFooterChannel } from '../setup-frame'
import { ProfileStep, type ProfileStepProps } from './profile-step'
import { PRODUCT_NAME } from '@/lib/brand'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

const onDecide = vi.fn()
const onComplete = vi.fn()
const onChangeBuilding = vi.fn()
const onGoTo = vi.fn()

const MANY_VALUES: IntakeView = {
  ...PROFILE_REVIEW,
  groups: PROFILE_REVIEW.groups.map((group) => ({
    ...group,
    items: group.items.flatMap((item) =>
      item.key === 'oib_edition' ? [item, ...['a', 'b', 'c'].map((id) => ({ ...item, key: `oib_edition_${id}` }))] : [item]
    ),
  })),
}

function Framed(props: ProfileStepProps): JSX.Element {
  const footer = useStepFooterChannel()
  return (
    <StepFooterProvider value={footer.channel}>
      <ProfileStep {...props} />
      <SetupFooter step="profile" progress={footer.progress} ownsPrimary={footer.ownsPrimary} slotRef={footer.slotRef} />
    </StepFooterProvider>
  )
}

function setup(view: IntakeView, { busy = false, locale = 'en' }: { busy?: boolean; locale?: Locale } = {}) {
  return render(
    <I18nProvider initialLocale={locale} fixedLocale>
    <Framed
      view={view}
      projectId={view.projectId}
      busy={busy}
      canDecide={view.canDecide && view.status !== 'completed'}
      canUpload
      uploading={false}
      onDecide={onDecide}
      onFiles={vi.fn()}
      onReread={vi.fn()}
      onGoTo={onGoTo}
      onComplete={onComplete}
      onChangeBuilding={onChangeBuilding}
    />
    </I18nProvider>
  )
}

const rows = (testId = 'profile-findings-top'): string[] =>
  [...screen.getByTestId(testId).querySelectorAll('[data-testid^="profile-finding-"]')].map(
    (row) => row.getAttribute('data-testid')?.replace('profile-finding-', '') ?? ''
  )

describe('ProfileStep', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    onDecide.mockResolvedValue(true)
    onComplete.mockResolvedValue(true)
  })

  describe('the buildings', () => {
    const row = (id: string) => within(screen.getByTestId(`profile-building-${id}`))

    it('lists each building by its name, with its escape level and what its class is', () => {
      setup(PROFILE_SEVERAL_BUILDINGS)

      expect(row('bldg1').getByText('Haus A, Turm')).toBeInTheDocument()
      expect(row('bldg1').getByText(/^High-rise · Escape level 24.6 m/)).toBeInTheDocument()
      expect(row('bldg2').getByText('Haus B, Hoftrakt')).toBeInTheDocument()
      expect(row('bldg2').getByText(/^Still missing: /)).toBeInTheDocument()
    })

    it('names the chosen building, not its number, on its class and its values', async () => {
      setup(PROFILE_SEVERAL_BUILDINGS)

      await userEvent.click(row('bldg2').getByRole('button', { name: 'Haus B, Hoftrakt' }))
      expect(row('bldg2').getByRole('button', { name: 'Haus B, Hoftrakt' })).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByTestId('profile-class')).toHaveTextContent('Gebäudeklasse · Haus B, Hoftrakt')
      expect(within(screen.getByTestId('profile-findings')).getByRole('heading', { name: 'Haus B, Hoftrakt' })).toBeInTheDocument()
    })

    it('adds a building and opens its name for editing', async () => {
      onChangeBuilding.mockResolvedValue('bldg2')
      setup(PROFILE_SEVERAL_BUILDINGS)

      await userEvent.click(screen.getByRole('button', { name: 'Add a building' }))

      expect(onChangeBuilding).toHaveBeenCalledWith({ action: 'add' })
      expect(await row('bldg2').findByRole('textbox', { name: 'Name of the building' })).toHaveValue('Haus B, Hoftrakt')
    })

    it('asks before it removes a building, and says what goes with it', async () => {
      onChangeBuilding.mockResolvedValue('bldg2')
      setup(PROFILE_SEVERAL_BUILDINGS)

      await userEvent.click(row('bldg2').getByRole('button', { name: 'Haus B, Hoftrakt' }))
      await userEvent.click(screen.getByRole('button', { name: 'Remove Haus B, Hoftrakt' }))
      expect(onChangeBuilding).not.toHaveBeenCalled()
      const dialog = within(screen.getByRole('dialog'))
      expect(dialog.getByText('Remove “Haus B, Hoftrakt”?')).toBeInTheDocument()
      expect(dialog.getByText(/every value and suggestion for this building/)).toBeInTheDocument()

      await userEvent.click(dialog.getByRole('button', { name: 'Remove the building' }))
      expect(onChangeBuilding).toHaveBeenCalledWith({ action: 'remove', buildingId: 'bldg2' })
    })

    it('lists no single building, and offers another', () => {
      setup(PROFILE_CONFIRMED)

      expect(screen.queryByTestId('profile-buildings')).toBeNull()
      expect(screen.queryByRole('button', { name: 'Remove Bauwerk 1' })).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Add a building' })).toBeInTheDocument()
    })

    it('shows several buildings to a reader without the controls, and hides a single one', () => {
      const { unmount } = setup({ ...PROFILE_SEVERAL_BUILDINGS, canDecide: false, canComplete: false })
      expect(screen.getByTestId('profile-buildings')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Add a building' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /^Rename / })).not.toBeInTheDocument()
      unmount()

      setup({ ...PROFILE_CONFIRMED, canDecide: false, canComplete: false })
      expect(screen.queryByTestId('profile-buildings')).not.toBeInTheDocument()
    })

    describe('that the reading proposes', () => {
      const [turm, hof] = PROFILE_PROPOSED_BUILDINGS.proposedBuildings
      const proposal = (id: string) => within(screen.getByTestId(`profile-proposed-building-${id}`))

      it('shows each with its name, the quote that names it and where it stands, apart from the buildings', () => {
        setup(PROFILE_PROPOSED_BUILDINGS)

        expect(screen.getByText('Found in the documents')).toBeInTheDocument()
        expect(proposal(turm.id).getByText('Haus A – Turm')).toBeInTheDocument()
        expect(proposal(turm.id).getByText('„Haus A – Turm: 9 Obergeschoße, 1 Untergeschoß, Fluchtniveau 25,0 m“')).toBeInTheDocument()
        expect(proposal(turm.id).getByText(/Baubeschreibung_Testgasse\.pdf, p\. 1 · 5 values found for it/)).toBeInTheDocument()
        expect(screen.queryByTestId(`profile-building-${turm.id}`)).not.toBeInTheDocument()
        expect(screen.getByTestId('profile-building-bldg1')).toHaveTextContent('Bauwerk 1')
        expect(screen.getByTestId('profile-building-bldg2')).toHaveTextContent('Bauwerk 2')
        expect(screen.queryByTestId('profile-building-bldg3')).not.toBeInTheDocument()      })

      it('takes one over on a yes, and dismisses another, one at a time', async () => {
        onChangeBuilding.mockResolvedValue('bldg2')
        setup(PROFILE_PROPOSED_BUILDINGS)

        await userEvent.click(proposal(turm.id).getByRole('button', { name: 'Take over Haus A – Turm as a building' }))
        expect(onChangeBuilding).toHaveBeenCalledWith({ action: 'confirm', proposalId: turm.id })

        await userEvent.click(proposal(hof.id).getByRole('button', { name: 'Dismiss Haus B – Hofhaus' }))
        expect(onChangeBuilding).toHaveBeenLastCalledWith({ action: 'dismiss', proposalId: hof.id })
        expect(onChangeBuilding).toHaveBeenCalledTimes(2)
      })

      it('shows them to a reader without the controls', () => {
        setup({ ...PROFILE_PROPOSED_BUILDINGS, canDecide: false, canComplete: false })

        expect(proposal(turm.id).getByText('Haus A – Turm')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /^Take over / })).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /^Dismiss / })).not.toBeInTheDocument()
      })
    })
  })

  describe('the Gebäudeklasse', () => {
    it('shows the class as a result with why in one line, with nothing to click to confirm it', () => {
      setup(PROFILE_REVIEW)
      const card = screen.getByTestId('profile-class')
      expect(within(card).getByTestId('profile-class-title')).toHaveTextContent('Gebäudeklasse 5')
      expect(within(card).getByTestId('profile-class-reason')).toHaveTextContent(
        'Escape level 18.4 m · 6 storeys above ground · 14 units'
      )
      expect(within(card).queryByRole('button', { name: /Confirm/ })).toBeNull()
    })

    it('folds the working: every input, which are only suggested, and what it rests on', async () => {
      setup(PROFILE_REVIEW)
      await userEvent.click(screen.getByRole('button', { name: 'How was it worked out?' }))
      const working = screen.getByTestId('profile-class-working')
      expect(working).toHaveTextContent('Escape level')
      expect(working).toHaveTextContent('18.4 m · suggestion')
      expect(screen.getByTestId('derivation-unconfirmed-inputs')).toHaveTextContent(
        'Rests on 4 values nobody has confirmed yet.'
      )
    })

    async function workedOutFrom(locale: Locale): Promise<Record<string, string>> {
      setup(PROFILE_EVERY_INPUT, { locale })
      await userEvent.click(screen.getByRole('button', { name: locale === 'en' ? 'How was it worked out?' : 'Wie gerechnet?' }))
      const rows = within(screen.getByTestId('profile-class-working')).getAllByRole('listitem')
      return Object.fromEntries(
        rows.map((row) => {
          const [label, value] = row.querySelectorAll(':scope > span')
          return [label.textContent ?? '', value.textContent ?? '']
        })
      )
    }

    it('shows every value the class is worked out from in English, never German or a stored token', async () => {
      const shown = await workedOutFrom('en')
      expect(shown).toEqual({
        'Type of structure': 'Building',
        'Storeys above ground': '4',
        'Escape level': '9.2 m',
        'Gross floor area above ground': '1,500 m²',
        Units: '12',
        'A unit over 400 m² gross floor area': 'No',
        'Position of the building': 'Attached',
        'Fire brigade access from three sides': 'Yes',
        Uses: 'Residential, Office / administration',
      })
      const values = Object.values(shown).join(' | ')
      expect(values).not.toMatch(/Gebäude|angebaut|freistehend|Wohnen|Büro|\bJa\b|\bNein\b|9,2|1[ .\u202f]500/u)
      expect(values).not.toMatch(/\b(building|attached|freestanding|residential|office|no|yes|true|false)\b/u)
    })

    it('keeps the German values in the German UI', async () => {
      expect(await workedOutFrom('de')).toEqual({
        'Bauwerkstyp': 'Gebäude',
        'Anzahl oberirdischer Geschoße': '4',
        'Fluchtniveau': '9,2 m',
        'Brutto-Grundfläche der oberirdischen Geschoße': '1.500 m²',
        'Anzahl Nutzungseinheiten': '12',
        'Eine Nutzungseinheit über 400 m² BGF': 'Nein',
        'Gebäudestellung': 'angebaut',
        'Von mindestens drei Seiten für die Feuerwehr zugänglich': 'Ja',
        'Nutzungen': 'Wohnen, Büro / Verwaltung',
      })
    })

    it('switches between Bauwerke, and sends an open class to the questions', async () => {
      setup(PROFILE_REVIEW)
      await userEvent.click(screen.getByRole('button', { name: 'Bauwerk 2' }))
      const card = screen.getByTestId('profile-class-bldg2')
      expect(within(card).getByTestId('profile-class-title')).toHaveTextContent('Gebäudeklasse Still open')
      expect(within(card).getByTestId('profile-class-missing')).toHaveTextContent('missing')
      await userEvent.click(within(card).getByRole('button', { name: 'Answer the questions' }))
      expect(onGoTo).toHaveBeenCalledWith('questions')
    })

    it('says a confirmed class is confirmed, and offers no confirm again', () => {
      setup(PROFILE_CONFIRMED)
      expect(screen.getByTestId('profile-class-confirmed')).toHaveTextContent('Confirmed')
      expect(screen.queryByRole('button', { name: /^Confirm Gebäudeklasse/ })).toBeNull()
    })

    it('says a high-rise has no class, and requires OIB-RL 2.3', () => {
      setup(PROFILE_HIGH_RISE)
      expect(screen.getByTestId('profile-class-title')).toHaveTextContent('High-rise')
      expect(screen.getByTestId('profile-class-reason')).toHaveTextContent('OIB-RL 2.3 applies')
    })

    it('shows the existing building’s class beside the planned one, and which values crossed which limit', () => {
      setup(PROFILE_CLASS_SHIFT)
      const card = within(screen.getByTestId('profile-class'))
      expect(card.getByTestId('profile-class-existing-tile')).toHaveTextContent('GK3')
      expect(card.getByTestId('profile-class-title')).toHaveTextContent('Gebäudeklasse 4')
      expect(card.getByTestId('profile-class-from')).toHaveTextContent('Up from GK 3 of the existing building')
      const reason = card.getByTestId('profile-class-reason')
      expect(reason).toHaveTextContent('Storeys above ground 3 → 4, limit 3 · Escape level 6.4 m → 9.2 m, limit 7 m')
    })

    it('names every crossed limit in English, never by the German label of the question', () => {
      setup(PROFILE_CLASS_SHIFT)
      const reason = screen.getByTestId('profile-class-reason').textContent ?? ''
      expect(reason).not.toMatch(/Anzahl|Geschoße|Fluchtniveau|Grenze/u)
    })

    it('still says OIB-RL 2.3 applies when a GK 5 becomes a high-rise, then names the limit crossed', () => {
      setup(PROFILE_HIGH_RISE_SHIFT)
      const card = within(screen.getByTestId('profile-class'))
      expect(card.getByTestId('profile-class-existing-tile')).toHaveTextContent('GK5')
      expect(card.getByTestId('profile-class-title')).toHaveTextContent('High-rise')
      expect(card.getByTestId('profile-class-reason')).toHaveTextContent(
        'OIB-RL 2.3 applies. Escape level 20 m → 23 m, limit 22 m'
      )
    })

    it('keeps one tile when the class does not rise', () => {
      setup(PROFILE_REVIEW)
      expect(screen.queryByTestId('profile-class-existing-tile')).toBeNull()
      expect(screen.queryByTestId('profile-class-from')).toBeNull()
    })
  })

  describe('what applies', () => {
    it('shows each edition the records name at the site as a chip, binding first, its role in the name', () => {
      setup(PROFILE_REVIEW)
      const chips = within(screen.getByTestId('profile-rules')).getAllByRole('button')
      expect(chips.map((chip) => chip.getAttribute('data-role'))).toEqual(['binding', 'binding', 'binding', 'binding', 'binding', 'guidance', 'interpretation'])
      expect(screen.getByRole('button', { name: 'BO für Wien LGBl. Nr. 37/2023, binding' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'ÖNORM B 1600 2017, guideline, not binding' })).toHaveAttribute('data-role', 'guidance')
      expect(screen.getByTestId('profile-rules-basis')).toHaveTextContent('Filled = binding · Outlined = guideline, interpretation or information.')
      expect(screen.getByTestId('profile-rules-basis')).toHaveTextContent('Not legal advice.')
    })

    it('says the day the law is read on, and that it comes from the filing', () => {
      setup(PROFILE_REVIEW)
      const line = screen.getByTestId('profile-rules-as-of')
      expect(line).toHaveAttribute('data-basis', 'filed_on')
      expect(line).toHaveTextContent('As of Nov 14, 2024 · from the filing date; the law in force that day applies')
    })

    it('says so when no filing date is known and the law is read on today', () => {
      setup(PROFILE_UNCURATED)
      const line = screen.getByTestId('profile-rules-as-of')
      expect(line).toHaveAttribute('data-basis', 'today')
      expect(line).toHaveTextContent('As of today, Dec 8, 2026 · no filing date known')
    })

    it('says no day where the gate names no law', () => {
      setup(PROFILE_SITE_UNKNOWN)
      expect(screen.queryByTestId('profile-rules-as-of')).toBeNull()
    })

    it('peeks an edition’s role, with a question to the agent about it', async () => {
      setup(PROFILE_REVIEW)
      screen.getByRole('button', { name: 'ÖNORM B 1600 2017, guideline, not binding' }).focus()
      expect(await screen.findByRole('link', { name: new RegExp(String.raw`Ask ${PRODUCT_NAME}`) })).toHaveAttribute(
        'href',
        expect.stringContaining(`/app/projects/${PROFILE_REVIEW.projectId}/chat?ask=${encodeURIComponent('What does ÖNORM B 1600 2017 require for this project?')}`)
      )
    })

    it('marks an edition whose scope waits for a building fact as to check, and says which fact (ADR-0178)', async () => {
      setup(PROFILE_REVIEW)
      const chip = screen.getByRole('button', { name: 'OIB-RL 2.3 2023, binding, to check' })
      expect(chip).toHaveAttribute('data-applicability', 'check')
      expect(chip).toHaveTextContent('OIB-RL 2.3 2023 · to check')
      chip.focus()
      expect(await screen.findByTestId('profile-rule-applicability')).toHaveTextContent(
        'Whether it applies to this project depends on: Fluchtniveau. Once that is known, it shows here.',
      )
    })

    it('says why an edition applies to this project, the provision it rests on, and opens its text', async () => {
      setup(PROFILE_REVIEW)
      const chip = screen.getByRole('button', { name: 'OIB-RL 2.2 2023, binding' })
      expect(chip).toHaveAttribute('data-applicability', 'applies')
      chip.focus()
      const note = await screen.findByTestId('profile-rule-applicability')
      expect(note).toHaveTextContent('Applies to this project because of: Nutzungen.')
      expect(note).toHaveTextContent('Basis: OIB-Richtlinie 2.2 (Ausgabe Mai 2023): Anwendungsbereich')
      expect(screen.getByRole('link', { name: 'Open the text' })).toHaveAttribute('href', 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/')
    })

    it('names no law where the gate refuses, and says why: never a list for every site', () => {
      setup(PROFILE_SITE_UNKNOWN)
      expect(screen.getByTestId('profile-rules')).toHaveAttribute('data-gate', 'site_unknown')
      expect(screen.getByTestId('profile-rules-gate')).toHaveTextContent('The site is still missing.')
      expect(within(screen.getByTestId('profile-rules')).queryAllByRole('button')).toEqual([])
      expect(screen.queryByTestId('profile-rules-basis')).toBeNull()
    })

    it('names binding law from records nobody curated as not curated, as the turn reads it', () => {
      setup(PROFILE_UNCURATED)
      const chip = screen.getByRole('button', { name: 'BO für Wien, binding, not curated' })
      expect(chip).toHaveAttribute('data-qualifier', 'uncurated')
      expect(chip).toHaveTextContent('BO für Wien · not curated')
      expect(screen.getByTestId('profile-rule-work:oib-rl-2-edition:oib-rl-2-2023')).toHaveAttribute('data-role', 'information')
    })

    it('tells an office its country is not enabled, and that its own documents still apply', () => {
      setup(PROFILE_NOT_ENTITLED)
      expect(screen.getByTestId('profile-rules-gate')).toHaveTextContent('not enabled for your office')
    })
  })

  describe('what the agent found', () => {
    it('shows the most decisive few, the class’s inputs first, and never a contested value', () => {
      setup(PROFILE_REVIEW)
      expect(rows()).toEqual([
        'escape_level_m@bldg1',
        'use_units@bldg1',
        'building_type@bldg1',
        'building_position@bldg1',
      ])
      expect(screen.getByTestId('profile-findings-shared')).toHaveTextContent('OIB-Ausgabe')
      expect(screen.queryByTestId('profile-finding-storeys_above_ground@bldg1')).toBeNull()
      expect(screen.getByTestId('profile-findings-counts')).toHaveTextContent('7 values · 2 confirmed')
    })

    it('folds the rest by topic behind one link', async () => {
      setup(MANY_VALUES)
      expect(screen.queryByTestId('profile-topic-A')).toBeNull()
      await userEvent.click(screen.getByRole('button', { name: 'See all 10 values by topic' }))
      const topic = screen.getByTestId('profile-topic-A')
      expect(topic).toHaveTextContent('Projektbasis')
      expect(within(topic).getByTestId('profile-finding-site_address')).toHaveTextContent('confirmed')
      expect(within(topic).getByTestId('profile-finding-project_phase')).toHaveTextContent('entered by hand')
    })

    it.each([
      ['a file, confirmed by the reader', { you: true, name: 'Anna Erste' }, true, 'Baubeschreibung · S. 4', 'von Ihnen bestätigt'],
      ['a file, confirmed by a colleague', { you: false, name: 'Mia Huber' }, true, 'Baubeschreibung · S. 4', 'von Mia Huber bestätigt'],
      ['the reader', { you: true, name: 'Anna Erste' }, false, 'von Ihnen eingegeben', null],
      ['a colleague', { you: false, name: 'Mia Huber' }, false, 'von Mia Huber eingegeben', null],
    ])('says that a value comes from %s', (_, confirmedBy, fromFile, source, mark) => {
      const person = { kind: 'person' as const, userId: 'user_x', at: '2026-12-22T09:00:00.000Z' }
      const groups = PROFILE_REVIEW.groups.map((group) => ({
        ...group,
        items: group.items.map((item) =>
          item.key === 'use_units@bldg1'
            ? { ...item, state: 'confirmed' as const, confirmedBy, evidence: fromFile ? [person, ...item.evidence] : [person] }
            : item
        ),
      }))
      setup({ ...PROFILE_REVIEW, groups }, { locale: 'de' })
      const row = screen.getByTestId('profile-finding-use_units@bldg1')
      expect(row).toHaveTextContent(source)
      if (mark) expect(row).toHaveTextContent(mark)
    })

    it('asks nothing to be approved row by row: a value is changed or struck out', async () => {
      setup(PROFILE_REVIEW)
      expect(screen.queryByRole('button', { name: /^Use / })).toBeNull()
      await userEvent.click(screen.getByRole('button', { name: '2023 for OIB-Ausgabe is not right: discard' }))
      expect(onDecide).toHaveBeenLastCalledWith([{ key: 'oib_edition', action: 'dismiss' }])
    })

    it('changes a value with the wizard’s own control, written as the person’s answer', async () => {
      setup(PROFILE_REVIEW)
      await userEvent.click(screen.getByRole('button', { name: 'Change Anzahl Nutzungseinheiten' }))
      const editor = await screen.findByTestId('profile-edit-use_units@bldg1')
      const field = within(editor).getByRole('spinbutton')
      await userEvent.clear(field)
      await userEvent.type(field, '16')
      await userEvent.click(within(editor).getByRole('button', { name: 'Use' }))
      expect(onDecide).toHaveBeenLastCalledWith([{ key: 'use_units@bldg1', action: 'answer', value: 16 }])
    })

    it('names the source without its file type, and shows its quote when it is focused', async () => {
      setup(PROFILE_REVIEW)
      const row = screen.getByTestId('profile-finding-escape_level_m@bldg1')
      const source = within(row).getByRole('button', { name: 'Source of Fluchtniveau: E-02 Schnitt A-A · p. 1' })
      expect(source).toHaveTextContent('+1')
      source.focus()
      const panel = await screen.findByTestId('source-peek-panel')
      expect(panel).toHaveTextContent('Fluchtniveau +18,40 m über Gelände')
      expect(within(panel).getByTestId('page-excerpt')).toBeInTheDocument()
      expect(within(panel).queryByTestId('evidence-chips')).toBeNull()
    })

    it('offers the document itself once the source is pinned', async () => {
      setup(PROFILE_REVIEW)
      const row = screen.getByTestId('profile-finding-use_units@bldg1')
      await userEvent.click(within(row).getByTestId('source-peek'))
      const panel = await screen.findByTestId('source-peek-panel')
      const chips = within(panel).getByTestId('evidence-chips')
      expect(chips).toHaveTextContent('Baubeschreibung.pdf, p. 4')
      expect(chips).toHaveTextContent('Wohnungsliste.xlsx')
    })

    it('names the address search and the person’s answer, with nothing to peek at', () => {
      setup(PROFILE_REVIEW)
      expect(screen.getByTestId('profile-finding-site_address')).toHaveTextContent('Address search')
      expect(within(screen.getByTestId('profile-finding-site_address')).queryByTestId('source-peek')).toBeNull()
    })
  })

  it('points to the Rückfragen while a contradiction is open, instead of a section of its own', async () => {
    setup(PROFILE_REVIEW)
    expect(screen.getByTestId('profile-contradictions')).toHaveTextContent('1 contradiction is still open.')
    await userEvent.click(screen.getByRole('button', { name: 'Resolve it in the questions' }))
    expect(onGoTo).toHaveBeenCalledWith('questions')
    expect(screen.queryByRole('button', { name: /Use 7 for/ })).toBeNull()
  })

  it('lets a reader look without deciding', () => {
    setup(PROFILE_READONLY)
    expect(screen.queryByRole('button', { name: /^(Use|Discard|Confirm) / })).toBeNull()
    expect(screen.getByTestId('profile-finding-escape_level_m@bldg1')).toHaveTextContent('Suggestion')
    expect(screen.queryByTestId('profile-finish')).toBeNull()
  })

  it('holds every control while a call is in flight, without ever disabling one', async () => {
    setup(PROFILE_REVIEW, { busy: true })
    for (const name of ['2023 for OIB-Ausgabe is not right: discard', 'Take everything and finish']) {
      const control = screen.getByRole('button', { name })
      expect(control).toHaveAttribute('aria-disabled', 'true')
      expect(control).not.toBeDisabled()
    }
    await userEvent.click(screen.getByRole('button', { name: '2023 for OIB-Ausgabe is not right: discard' }))
    await userEvent.click(screen.getByRole('button', { name: 'Take everything and finish' }))
    expect(onDecide).not.toHaveBeenCalled()
    expect(onComplete).not.toHaveBeenCalled()
  })

  describe('finishing', () => {
    const footer = (): HTMLElement => screen.getByTestId('intake-setup-footer')

    it('takes every open value and class as the person’s, then finishes, in one action', async () => {
      setup(PROFILE_REVIEW)
      expect(footer()).toHaveTextContent('Still open: Gebäudeklasse of Bauwerk 2. You can finish all the same.')
      await userEvent.click(within(footer()).getByRole('button', { name: 'Take everything and finish' }))
      expect(onDecide).toHaveBeenCalledWith([
        { key: 'oib_edition', action: 'confirm' },
        { key: 'building_type@bldg1', action: 'confirm' },
        { key: 'escape_level_m@bldg1', action: 'confirm' },
        { key: 'building_position@bldg1', action: 'confirm' },
        { key: 'use_units@bldg1', action: 'confirm' },
        { key: 'building_class@bldg1', action: 'confirm' },
      ])
      expect(onComplete).toHaveBeenCalledTimes(1)
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('says what is taken with its source once every class is known', () => {
      setup({ ...PROFILE_REVIEW, derivations: PROFILE_REVIEW.derivations.slice(0, 1) })
      expect(footer()).toHaveTextContent(`What you do not change, ${PRODUCT_NAME} takes with its source.`)
    })

    it('does not finish when taking the values failed', async () => {
      onDecide.mockResolvedValue(false)
      setup(PROFILE_REVIEW)
      await userEvent.click(within(footer()).getByRole('button', { name: 'Take everything and finish' }))
      expect(onDecide).toHaveBeenCalledTimes(1)
      expect(onComplete).not.toHaveBeenCalled()
    })

    it('only finishes when nothing is left to take', async () => {
      const taken: IntakeView = {
        ...PROFILE_CONFIRMED,
        groups: PROFILE_CONFIRMED.groups.map((group) => ({
          ...group,
          items: group.items.map((item) => ({ ...item, state: 'confirmed' as const })),
        })),
        derivations: PROFILE_CONFIRMED.derivations.map((derivation) => ({
          ...derivation,
          suggestion: derivation.suggestion && { ...derivation.suggestion, state: 'confirmed' as const },
        })),
      }
      setup(taken)
      await userEvent.click(within(footer()).getByRole('button', { name: 'Finish setup' }))
      expect(onDecide).not.toHaveBeenCalled()
      expect(onComplete).toHaveBeenCalledTimes(1)
    })

    it('asks first when finishing closes a past project, with its outcome and period', async () => {
      setup(INTAKE_CLOSING)
      await userEvent.click(within(footer()).getByRole('button', { name: 'Take everything and finish' }))
      expect(onDecide).not.toHaveBeenCalled()
      expect(onComplete).not.toHaveBeenCalled()
      const dialog = await screen.findByRole('dialog')
      expect(dialog).toHaveTextContent('The project is closed with it: outcome “Completed”, period 03/2019 to 08/2022.')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Finish and close' }))
      expect(onDecide).toHaveBeenCalledTimes(1)
      expect(onComplete).toHaveBeenCalledTimes(1)
    })

    it('offers no finish while reading with nothing found, nor to a reader who may not', () => {
      const { unmount } = setup({ ...INTAKE_READING, counts: { ...INTAKE_READING.counts, suggested: 0 }, groups: [] })
      expect(screen.queryByTestId('profile-finish')).toBeNull()
      expect(footer()).not.toHaveTextContent('stays a suggestion')
      unmount()
      setup({ ...PROFILE_REVIEW, canComplete: false })
      expect(screen.queryByTestId('profile-finish')).toBeNull()
    })

    it('keeps the finish while reading with something found, and says more is coming', () => {
      setup(INTAKE_READING)
      expect(screen.getByTestId('profile-finish')).toBeInTheDocument()
      expect(screen.getByTestId('profile-findings')).toHaveTextContent(`${PRODUCT_NAME} is still evaluating. More values will be added.`)
    })
  })
})
