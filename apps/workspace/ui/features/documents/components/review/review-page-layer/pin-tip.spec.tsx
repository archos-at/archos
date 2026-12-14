import { describe, expect, it } from 'vitest'
import { renderHook } from '@/test-utils'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { pinTipText } from './page-marks'

const ME = { userId: 'user_me', name: 'Anna Erste' }
const BERT = { userId: 'user_bert', name: 'Bert Zweiter' }

describe('what a pin says while the pointer rests on it', () => {
  it('names the reader „you“ in the words the sentence needs, and anyone else by name', () => {
    const t = renderHook(() => useTranslations(filesCopy)).result.current

    expect(pinTipText(t, { from: ME, to: BERT }, ME.userId)).toBe('Raised by you · with Bert Zweiter')
    expect(pinTipText(t, { from: BERT, to: ME }, ME.userId)).toBe('Raised by Bert Zweiter · with you')
    expect(pinTipText(t, { from: ME, to: null }, ME.userId)).toBe('Raised by you')
    expect(pinTipText(t, { from: BERT, to: BERT }, ME.userId)).toBe('Raised by Bert Zweiter')
  })
})
