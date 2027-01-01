import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { change } from '@/app/dev/_fixtures/cad'
import { I18nProvider } from '@/i18n'
import { useElementWords } from './use-element-words'

const [row] = change('previewed').changes
const went = (...steps: readonly (readonly [string, string])[]): string => {
  const { result } = renderHook(() => useElementWords(), {
    wrapper: ({ children }: { children: ReactNode }) => <I18nProvider initialLocale="de">{children}</I18nProvider>,
  })
  return result.current.adjusted(steps.map(([before, after], at) => ({ ...row, guid: `g${at}`, before, after })))
}

describe('where the values of a change went', () => {
  it('counts the elements of a step only when a step has more than one', () => {
    expect(went(['T-01', 'T-11'], ['T-02', 'T-12'])).not.toContain('×')
    expect(went(['T-01', 'T-11'], ['T-01', 'T-11'], ['T-02', 'T-12'])).toContain('×')
  })
})
