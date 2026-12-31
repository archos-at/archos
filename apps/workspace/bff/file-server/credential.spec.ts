/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import contract from '../../../../contracts/file-server.json'
import { codeHashOf, mintCode } from './credential'

describe('the code that connects a server', () => {
  it('is short enough to type and never the same', () => {
    const codes = Array.from({ length: 50 }, mintCode)
    for (const code of codes) expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}(-[0-9A-HJKMNP-TV-Z]{5}){3}$/)
    expect(new Set(codes).size).toBe(50)
  })

  it('is the same however it is typed', () => {
    const { code } = contract.examples.connectRequest
    const hash = codeHashOf(code)
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(codeHashOf(` ${code.toLowerCase().replaceAll('-', ' ')}\n`)).toBe(hash)
    expect(codeHashOf('OIL00-00000-00000-00000')).toBe(codeHashOf('01100-00000-00000-00000'))
  })

  it.each(['', '7K3QD', '7K3QD-M9XTB-4RWHZ-P2VCEE', '7K3QD-M9XTB-4RWHZ-P2VC!', 'UUUUU-UUUUU-UUUUU-UUUUU'])('cannot be %s', (typed) => {
    expect(codeHashOf(typed)).toBeNull()
  })
})
