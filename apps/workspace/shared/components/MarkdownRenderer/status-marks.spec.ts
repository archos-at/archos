/**
 * @vitest-environment node
 */
import { describe, expect, test } from 'vitest'
import { statusTone, trailingStatus } from './status-marks'

describe('statusTone', () => {
  test('a cell that is exactly a status word gets its tone, in German and English', () => {
    expect(statusTone('erfüllt')).toBe('success')
    expect(statusTone('  Nicht   erfüllt ')).toBe('destructive')
    expect(statusTone('teilweise')).toBe('warning')
    expect(statusTone('bedingt')).toBe('info')
    expect(statusTone('Not met')).toBe('destructive')
  })

  test('a sentence that merely contains a status word stays text', () => {
    expect(statusTone('offen bis zur Bauverhandlung')).toBeNull()
    expect(statusTone('R 90')).toBeNull()
    expect(statusTone('')).toBeNull()
  })
})

describe('trailingStatus', () => {
  test.each([
    ['Der Aufzug ist damit nicht zulässig.', 'nicht zulässig'],
    ['The stair is not compliant.', 'not compliant'],
    ['Ein zweiter Fluchtweg ist nicht vorhanden [2].', 'nicht vorhanden'],
  ])('reads a negated result as failing: %s', (sentence, word) => {
    expect(trailingStatus(sentence)).toEqual({ word, tone: 'destructive' })
  })

  test('says nothing where the negation stands further off or turns no plain word', () => {
    expect(trailingStatus('Der Aufzug ist nicht ohne Weiteres zulässig.')).toBeNull()
    expect(trailingStatus('Die Frage ist damit nicht offen.')).toBeNull()
  })

  test('keeps a result whose negation belongs to an earlier clause', () => {
    expect(trailingStatus('Es fehlt kein Nachweis, die Anforderung ist erfüllt.')).toEqual({ word: 'erfüllt', tone: 'success' })
    expect(trailingStatus('Die Anforderung ist damit nicht erfüllt.')).toEqual({ word: 'nicht erfüllt', tone: 'destructive' })
  })
})
