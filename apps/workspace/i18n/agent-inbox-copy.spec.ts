/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { WAKE_END_REASON_KINDS } from '@/lib/annotations/wake-end-reason'
import { PROPOSAL_NOTICE_VARIANTS } from '@/lib/proposals/types'
import { de, en } from './dictionaries'
import { getByPath } from './translate'

const TYPES = 'collaboration.inbox.types'

const MARK_TYPES = ['agentWorkDone', 'agentWorkFailed', 'agentAsksYou'] as const

const LOCALES = [
  ['de', de],
  ['en', en],
] as const

describe('inbox notices from the agent', () => {
  for (const [locale, dictionary] of LOCALES) {
    it(`${locale}: every failure class says why, in words of its own`, () => {
      const missing = WAKE_END_REASON_KINDS.filter(
        (kind) => typeof getByPath(dictionary, `${TYPES}.agentWorkFailed.variants.${kind}.body`) !== 'string',
      )
      expect(missing).toEqual([])
    })

    it(`${locale}: every kind of proposal says what it changes`, () => {
      const missing = PROPOSAL_NOTICE_VARIANTS.filter(
        (variant) => typeof getByPath(dictionary, `${TYPES}.agentProposalWaiting.variants.${variant}.title`) !== 'string',
      )
      expect(missing).toEqual([])
    })

    it(`${locale}: a notice about a mark names the mark and the document`, () => {
      for (const type of MARK_TYPES) {
        expect(getByPath(dictionary, `${TYPES}.${type}.titleRelated`)).toMatch(/\{related\}.*\{subject\}/)
        expect(getByPath(dictionary, `${TYPES}.${type}.titleRelatedNoSubject`)).toMatch(/\{related\}/)
      }
    })

  }
})
