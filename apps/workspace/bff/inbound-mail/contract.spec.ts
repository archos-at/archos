// @disk-inputs: ../../contracts/inbound-mail-contract.json, ../contracts/inbound-mail-contract.json, contracts/inbound-mail-contract.json
/**
 * @vitest-environment node
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  decodeEnvelopeAddress,
  deliveryOutcome,
  ENVELOPE_FROM_HEADER,
  ENVELOPE_TO_HEADER,
  MAX_RAW_MESSAGE_BYTES,
  NULL_SENDER,
  REJECT_TEXT_TEMPLATE,
  REJECT_TEXT_WITHOUT_SITE,
  SITE_PLACEHOLDER,
  VERDICT_HEADER,
  VERDICT_REJECT,
  type DeliveryOutcome,
} from './contract'
import {
  DROPPED_REASONS,
  INBOUND_SENDER_TRUSTS,
  NOT_STAGED_REASONS,
  PART_RISK_FLAGS,
  SENDER_FLAGS,
  SENDER_REASONS,
} from './inbound-mail-vocabulary'
import { PUBLIC_SITE_ORIGIN_MAX_LENGTH } from '@/shared/public-site'

interface VerdictContract {
  envelopeToHeader: string
  envelopeFromHeader: string
  verdictHeader: string
  verdictReject: string
  maxRawMessageBytes: number
  rejectText: {
    template: string
    placeholder: string
    siteMaxLength: number
    withoutSite: string
    cases: { site: string | null; text: string; note?: string }[]
  }
  envelopeEncoding: { nullSender: string; cases: { address: string; header: string }[] }
  cases: { status: number; verdict: string | null; outcome: DeliveryOutcome; note?: string }[]
}

function loadContract(): VerdictContract {
  let dir = process.cwd()
  for (;;) {
    const candidate = join(dir, 'contracts', 'inbound-mail-contract.json')
    if (existsSync(candidate)) return JSON.parse(readFileSync(candidate, 'utf8')) as VerdictContract
    const parent = dirname(dir)
    if (parent === dir) throw new Error(`contracts/inbound-mail-contract.json not found above ${process.cwd()}`)
    dir = parent
  }
}

describe('the verdict contract with the Email Worker (contracts/inbound-mail-contract.json)', () => {
  const contract = loadContract()

  it('names the same headers, size bound and refusal text', () => {
    expect({
      envelopeToHeader: ENVELOPE_TO_HEADER,
      envelopeFromHeader: ENVELOPE_FROM_HEADER,
      verdictHeader: VERDICT_HEADER,
      verdictReject: VERDICT_REJECT,
      maxRawMessageBytes: MAX_RAW_MESSAGE_BYTES,
      rejectText: [REJECT_TEXT_TEMPLATE, SITE_PLACEHOLDER, PUBLIC_SITE_ORIGIN_MAX_LENGTH, REJECT_TEXT_WITHOUT_SITE],
    }).toEqual({
      envelopeToHeader: contract.envelopeToHeader,
      envelopeFromHeader: contract.envelopeFromHeader,
      verdictHeader: contract.verdictHeader,
      verdictReject: contract.verdictReject,
      maxRawMessageBytes: contract.maxRawMessageBytes,
      rejectText: [
        contract.rejectText.template,
        contract.rejectText.placeholder,
        contract.rejectText.siteMaxLength,
        contract.rejectText.withoutSite,
      ],
    })
  })

  it.each(contract.cases)('reads $status with verdict $verdict as $outcome', ({ status, verdict, outcome }) => {
    expect(deliveryOutcome(status, verdict)).toBe(outcome)
  })

  it('spells the null sender as the Worker writes it', () => {
    expect(NULL_SENDER).toBe(contract.envelopeEncoding.nullSender)
  })

  it.each(contract.envelopeEncoding.cases)('decodes the envelope header $header back to "$address"', ({ address, header }) => {
    expect(decodeEnvelopeAddress(header)).toBe(address)
  })
})

describe('the vocabularies', () => {
  it.each([
    ['INBOUND_SENDER_TRUSTS', INBOUND_SENDER_TRUSTS],
    ['SENDER_REASONS', SENDER_REASONS],
    ['SENDER_FLAGS', SENDER_FLAGS],
    ['PART_RISK_FLAGS', PART_RISK_FLAGS],
    ['NOT_STAGED_REASONS', NOT_STAGED_REASONS],
    ['DROPPED_REASONS', DROPPED_REASONS],
  ])('%s holds distinct snake_case English tokens, as the database CHECKs them', (_name, tuple) => {
    expect(new Set(tuple).size).toBe(tuple.length)
    for (const token of tuple) expect(token).toMatch(/^[a-z][a-z0-9_]*$/)
  })
})
