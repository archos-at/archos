// @disk-inputs: ../../configs/knowledge-packs/at-setup.json
/**
 * @vitest-environment node
 *
 * The one read of the setup records fails closed: an incomplete read gives no
 * record at all, so a half-read country never decides a class. The records
 * themselves are read in `setup-records.integration.spec.ts`.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AT_SETUP_RECORDS } from './at-setup.fixtures'

vi.mock('@/lib/base-knowledge/store/rulesets', () => ({ readSetupRulesetsInForce: vi.fn() }))

import { readSetupRulesetsInForce } from '@/lib/base-knowledge/store/rulesets'
import { readSetupRecords } from './setup-records'

const read = (rulesets: typeof AT_SETUP_RECORDS, extra: { unreadable?: string[]; truncated?: boolean } = {}) =>
  vi.mocked(readSetupRulesetsInForce).mockResolvedValue({ rulesets: [...rulesets], unreadable: extra.unreadable ?? [], truncated: extra.truncated ?? false })

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('readSetupRecords', () => {
  it('hands over the records it read, and none where nothing is released', async () => {
    read(AT_SETUP_RECORDS)
    expect(await readSetupRecords('org_a')).toEqual(AT_SETUP_RECORDS)
    read([])
    expect(await readSetupRecords('org_a')).toEqual([])
  })

  it('gives none when the read is truncated, or a stored body cannot be read', async () => {
    read(AT_SETUP_RECORDS, { truncated: true })
    expect(await readSetupRecords('org_a')).toEqual([])
    read(AT_SETUP_RECORDS, { unreadable: ['ruleset:x'] })
    expect(await readSetupRecords('org_a')).toEqual([])
  })
})
