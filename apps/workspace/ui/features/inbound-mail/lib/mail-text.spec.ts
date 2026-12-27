// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { linkDomain, textRuns } from './mail-text'

describe('textRuns', () => {
  it('cuts http(s) URLs out with their domain', () => {
    expect(textRuns('Siehe https://www.cloud.example/s/9fK2 bitte.')).toEqual([
      { kind: 'text', value: 'Siehe ' },
      { kind: 'link', value: 'https://www.cloud.example/s/9fK2', domain: 'cloud.example' },
      { kind: 'text', value: ' bitte.' },
    ])
  })

  it('leaves a javascript: or mailto: text as text', () => {
    expect(textRuns('javascript:alert(1) mailto:a@b.at')).toEqual([{ kind: 'text', value: 'javascript:alert(1) mailto:a@b.at' }])
  })

  it('keeps markup as the text it is', () => {
    expect(textRuns('<img src=x onerror=alert(1)>')).toEqual([{ kind: 'text', value: '<img src=x onerror=alert(1)>' }])
  })
})

describe('linkDomain', () => {
  it('is null for anything but http(s)', () => {
    expect(linkDomain('ftp://x.at')).toBeNull()
    expect(linkDomain('nonsense')).toBeNull()
    expect(linkDomain('https://ma37.wien.gv.at/x')).toBe('ma37.wien.gv.at')
  })
})
