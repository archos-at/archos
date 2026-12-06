import { describe, expect, it } from 'vitest'
import { dueOnOf, kindOf, statusOf, textOf, titleOf, topicKey } from './bcf-map'
import { MAX_ANNOTATION_BODY } from './types'

describe('kindOf and statusOf', () => {
  it('read our own words exactly and nothing as the default', () => {
    expect(kindOf('Defect')).toEqual({ value: 'defect', exact: true })
    expect(kindOf(null)).toEqual({ value: 'hint', exact: true })
    expect(statusOf('Resolved')).toEqual({ value: 'resolved', exact: true })
    expect(statusOf('  ')).toEqual({ value: 'open', exact: true })
  })

  it('map another tool’s words to the nearest of ours and say they were not ours', () => {
    expect(kindOf('Clash')).toEqual({ value: 'defect', exact: false })
    expect(kindOf('RFI')).toEqual({ value: 'question', exact: false })
    expect(kindOf('Something else')).toEqual({ value: 'hint', exact: false })
    expect(statusOf('Closed')).toEqual({ value: 'resolved', exact: false })
    expect(statusOf('Rejected')).toEqual({ value: 'dismissed', exact: false })
    expect(statusOf('In Progress')).toEqual({ value: 'open', exact: false })
  })
})

describe('textOf and titleOf', () => {
  it('keeps a title apart only when the description does not start with it', () => {
    expect(textOf('Beam', 'Bearing missing', 'BCF topic')).toEqual({ title: 'Beam', body: 'Bearing missing', cut: false })
    expect(textOf('Bearing missing', 'Bearing missing at axis C', 'BCF topic')).toEqual({
      title: null,
      body: 'Bearing missing at axis C',
      cut: false,
    })
    expect(textOf('Only a title', null, 'BCF topic')).toEqual({ title: null, body: 'Only a title', cut: false })
    expect(textOf(null, null, 'BCF topic').body).toBe('BCF topic')
  })

  it('cuts what is too long and says so', () => {
    const long = textOf(null, 'x'.repeat(MAX_ANNOTATION_BODY + 10), 'BCF topic')
    expect(long.cut).toBe(true)
    expect(long.body).toHaveLength(MAX_ANNOTATION_BODY)
  })

  it('names a mark without a title by its first line', () => {
    expect(titleOf({ title: null, body: '\nBearing missing\nat axis C' })).toBe('Bearing missing')
    expect(titleOf({ title: ' Beam ', body: 'x' })).toBe('Beam')
  })
})

describe('topicKey', () => {
  it('keeps a uuid, lowercased, and maps any other name to the same uuid every time', () => {
    expect(topicKey('3F2504E0-4F89-11D3-9A0C-0305E82C3301')).toBe('3f2504e0-4f89-11d3-9a0c-0305e82c3301')
    const named = topicKey('ISSUE-42')
    expect(named).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(topicKey(' ISSUE-42 ')).toBe(named)
    expect(topicKey('ISSUE-43')).not.toBe(named)
  })
})

describe('dueOnOf', () => {
  it('reads the day the instant falls on in the office’s zone', () => {
    expect(dueOnOf('2026-12-11T23:30:00Z', 'Europe/Vienna')).toBe('2026-12-12')
    expect(dueOnOf('2026-12-11T10:00:00', 'Europe/Vienna')).toBe('2026-12-11')
    expect(dueOnOf('2026-12-11', 'Europe/Vienna')).toBe('2026-12-11')
  })

  it('answers null for nothing or what is no date', () => {
    expect(dueOnOf(null, 'Europe/Vienna')).toBeNull()
    expect(dueOnOf('next Friday', 'Europe/Vienna')).toBeNull()
    expect(dueOnOf('2026-02-30', 'Europe/Vienna')).toBeNull()
    expect(dueOnOf('2026-02-30T10:00:00Z', 'Europe/Vienna')).toBeNull()
    expect(dueOnOf('2026-13-01', 'Europe/Vienna')).toBeNull()
  })
})
