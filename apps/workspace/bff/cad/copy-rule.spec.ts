/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { cadCopy } from '@/i18n/namespaces/cad'
import { createTranslator } from '@/i18n/translate'
import { COPY_CONDITIONS, copyRule, sendsNewStates, type CopyConditions } from './copy-rule'

const every = (value: boolean): CopyConditions => ({ saidYesInProgram: value, officeOn: value, modelOn: value })

describe('when a model’s new state goes to its project', () => {
  it('is only when every condition holds, and no single one is enough', () => {
    expect(sendsNewStates(every(true))).toBe(true)
    for (const condition of COPY_CONDITIONS) {
      expect(sendsNewStates({ ...every(true), [condition]: false })).toBe(false)
      expect(sendsNewStates({ ...every(false), [condition]: true })).toBe(false)
    }
  })

  it.each(['de', 'en'] as const)('is said in %s by one sentence that names each condition by the words of its press', (locale) => {
    const template = cadCopy.messages[locale].office.copies.rule
    for (const condition of COPY_CONDITIONS) expect(template).toContain(`{${condition}}`)
    const t = createTranslator(cadCopy.messages[locale])
    const rule = copyRule(t)
    expect(rule).not.toMatch(/[{}]/)
    for (const press of [t('sharing.share'), t('office.copies.switch'), t('sharing.switch')]) expect(rule).toContain(press)
  })
})
