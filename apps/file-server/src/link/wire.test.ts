import { describe, expect, test } from 'vitest'
import contract from '../../../../contracts/file-server.json' with { type: 'json' }
import { TOOL_ERROR_CODES } from '../tools/errors.ts'
import * as wire from './wire.ts'

const { examples, limits } = contract

describe('contracts/file-server.json', () => {
  test.each([
    ['connectRequest', wire.connectRequestSchema],
    ['connectResponse', wire.connectResponseSchema],
    ['officeResponse', wire.officeResponseSchema],
    ['syncRequest', wire.syncRequestSchema],
    ['syncResponse', wire.syncResponseSchema],
    ['resultCompleted', wire.outcomeSchema],
    ['resultFailed', wire.outcomeSchema],
  ] as const)('%s', (name, schema) => {
    expect(schema.parse(examples[name])).toEqual(examples[name])
  })

  test('limits and error codes', () => {
    expect(limits).toMatchObject(wire.LIMITS)
    expect(contract.protocol).toBe(wire.PROTOCOL)
    expect(Object.keys(contract.errorCodes).sort()).toEqual([...wire.ERROR_CODES].sort())
    expect([...TOOL_ERROR_CODES].sort()).toEqual([...wire.ERROR_CODES].sort())
  })
})

test('the name of an office cannot pass for another in a window or a terminal', () => {
  const read = (organizationName: string) => wire.officeResponseSchema.safeParse({ organizationName }).data?.organizationName
  expect(read(' Atelier\u001b[2J \u202eNord\u0007 ')).toBe('Atelier[2J Nord')
  expect(read('\u200b')).toBeUndefined()
})

describe('a code, however it is typed', () => {
  test.each(['7K3QD-M9XTB-4RWHZ-P2VCE', '7k3qd m9xtb 4rwhz p2vce', ' 7K3QDM9XTB4RWHZP2VCE\n', '7K3QD–M9XTB–4RWHZ–P2VCE'])('%s', (typed) => {
    expect(wire.readableCode(typed)).toBe('7K3QD-M9XTB-4RWHZ-P2VCE')
  })

  test('letters that look like numbers are read as those', () => {
    expect(wire.readableCode('OIL00-11111-00000-11111')).toBe('01100-11111-00000-11111')
  })

  test.each(['', '7K3QD', '7K3QD-M9XTB-4RWHZ-P2VCEE', 'UUUUU-UUUUU-UUUUU-UUUUU'])('“%s” is none', (typed) => {
    expect(wire.readableCode(typed)).toBeNull()
  })
})
