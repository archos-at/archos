// @vitest-environment node
// @disk-inputs: ../../configs/knowledge-packs/at-setup.json
import { describe, expect, it } from 'vitest'
import { AT_FACT_DEFINITIONS_VALUES } from '@/lib/project-intake/at-setup.fixtures'
import { intakeProfileStep as en } from '@/i18n/dictionaries/en/intake-profile-step'
import { intakeProfileStep as de } from '@/i18n/dictionaries/de/intake-profile-step'
import { PROFILE_CONFIRMED, PROFILE_REVIEW } from '@/app/dev/_fixtures/project-setup-profile'
import { DERIVATION_OPEN, DERIVATION_READY } from '@/app/dev/_fixtures/project-intake'
import { translatorFor } from '@/i18n'
import { intakeProfileStepCopy } from '@/i18n/namespaces/intake-profile-step'
import { getByPath } from '@/i18n/translate'
import { questionForKey } from '../../lib/display'
import {
  CLASS_INPUT_IDS,
  classInputValue,
  documentName,
  findings,
  leadDerivation,
  reasonInputs,
  restByTopic,
  shortLabel,
  takeAllDecisions,
  topFindings,
} from './profile-review'

const keys = (items: readonly { key: string }[]) => items.map((item) => item.key)

describe('profileReview', () => {
  it('leaves a contested value out of the table: the Rückfragen decide it', () => {
    expect(keys(findings(PROFILE_REVIEW.groups))).not.toContain('storeys_above_ground@bldg1')
  })

  it('puts the decisive suggestions first, then the class’s inputs, then what a document says', () => {
    expect(keys(topFindings(PROFILE_REVIEW.groups, PROFILE_REVIEW.derivations))).toEqual([
      'escape_level_m@bldg1',
      'use_units@bldg1',
      'building_type@bldg1',
      'building_position@bldg1',
      'filed_on@p1',
    ])
  })

  it('keeps a confirmed input of the class up front once nothing decisive is open', () => {
    const top = keys(topFindings(PROFILE_CONFIRMED.groups, PROFILE_CONFIRMED.derivations))
    expect(top).toContain('storeys_above_ground@bldg1')
    expect(top).not.toContain('site_address')
  })

  it('folds the rest by topic, without the rows shown and without an empty topic', () => {
    const top = topFindings(PROFILE_REVIEW.groups, PROFILE_REVIEW.derivations)
    const rest = restByTopic(PROFILE_REVIEW.groups, top)
    expect(rest.map((group) => group.stage)).toEqual(['A'])
    expect(keys(rest[0].items)).toEqual(['site_address', 'project_phase'])
  })

  it('takes every open suggestion at once, never a confirmed or contested one', () => {
    expect(takeAllDecisions(PROFILE_REVIEW.groups)).toEqual([
      { key: 'filed_on@p1', action: 'confirm' },
      { key: 'building_type@bldg1', action: 'confirm' },
      { key: 'escape_level_m@bldg1', action: 'confirm' },
      { key: 'building_position@bldg1', action: 'confirm' },
      { key: 'use_units@bldg1', action: 'confirm' },
    ])
  })

  it('shortens a label and a file name the way the table shows them', () => {
    expect(shortLabel('Anzahl Nutzungseinheiten (Wohnungen + Betriebseinheiten, Zielzustand)')).toBe('Anzahl Nutzungseinheiten')
    expect(shortLabel('(Zielzustand)')).toBe('(Zielzustand)')
    expect(documentName('E-02 Schnitt A-A.pdf')).toBe('E-02 Schnitt A-A')
    expect(documentName('Wohnungsliste.xlsx')).toBe('Wohnungsliste')
    expect(documentName('Bescheid.v2.final')).toBe('Bescheid.v2.final')
    expect(documentName('README')).toBe('README')
  })

  it('opens the class card on the Bauwerk with a class to take', () => {
    expect(leadDerivation([DERIVATION_OPEN, DERIVATION_READY])?.buildingId).toBe('bldg1')
    expect(leadDerivation([DERIVATION_OPEN])?.buildingId).toBe('bldg2')
    expect(leadDerivation([])).toBeNull()
  })

  it('names at most three inputs in the one-line reason, the escape level first', () => {
    expect(reasonInputs(DERIVATION_READY).map((input) => input.base)).toEqual([
      'escape_level_m',
      'storeys_above_ground',
      'use_units',
    ])
  })
})

describe('CLASS_INPUT_IDS', () => {
  it('names every fact the class rests on, so no label falls back to the German question', () => {
    const { body } = AT_FACT_DEFINITIONS_VALUES
    if (body.kind !== 'fact_definitions') throw new Error('a fact_definitions body')
    for (const { key } of body.payload.facts ?? []) expect(CLASS_INPUT_IDS, key).toHaveProperty(key)
  })

  it('has an English and a German label for each', () => {
    for (const id of Object.values(CLASS_INPUT_IDS)) {
      expect(en.class.input, id).toHaveProperty(id)
      expect(de.class.input, id).toHaveProperty(id)
    }
  })

  it('has an English and a German word for every option a class input can hold', () => {
    for (const [base, id] of Object.entries(CLASS_INPUT_IDS)) {
      const question = questionForKey(`${base}@bldg1`, 'en')
      expect(question, base).toBeDefined()
      for (const { value } of question?.options ?? []) {
        expect(typeof getByPath(en.class, `value.${id}.${value}`), `en ${id}.${value}`).toBe('string')
        expect(typeof getByPath(de.class, `value.${id}.${value}`), `de ${id}.${value}`).toBe('string')
      }
    }
  })

  it('keeps the missing-value marker for an empty list of uses', () => {
    const t = translatorFor(intakeProfileStepCopy, 'en')
    expect(classInputValue(t, 'en', 'uses@bldg1', [])).toBe('—')
    expect(classInputValue(t, 'en', 'uses@bldg1', ['residential'])).toBe('Residential')
  })
})
