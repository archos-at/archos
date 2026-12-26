import { describe, expect, it } from 'vitest'
import { contentDisposition } from './content-disposition'

describe('contentDisposition', () => {
  it('drops a character the length cap would cut in half', () => {
    const header = contentDisposition('attachment', `${'a'.repeat(254)}🏠.pdf`)
    expect(header).toContain(`filename*=UTF-8''${'a'.repeat(254)}`)
    expect(header.endsWith('a')).toBe(true)
  })
})
