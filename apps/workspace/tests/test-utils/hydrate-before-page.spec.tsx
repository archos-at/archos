import { createContext, startTransition, useEffect, useState, type ReactNode } from 'react'
import { describe, expect, it } from 'vitest'

import { hydrateBeforeThePageArrives } from './hydrate-before-page'

const Told = createContext(0)

function Telling({ children, gently }: { children: ReactNode; gently: boolean }) {
  const [told, setTold] = useState(0)
  useEffect(() => {
    if (gently) startTransition(() => setTold(1))
    else setTold(1)
  }, [gently])
  return (
    <Told value={told}>
      <span>{told}</span>
      {children}
    </Told>
  )
}

describe('a page whose code has not arrived when the shell changes a context', () => {
  it('is thrown away by an urgent change', async () => {
    const { pageStayed } = await hydrateBeforeThePageArrives((page) => <Telling gently={false}>{page}</Telling>)
    expect(pageStayed()).toBe(false)
  })

  it('stays when the change is a transition', async () => {
    const { pageStayed } = await hydrateBeforeThePageArrives((page) => <Telling gently>{page}</Telling>)
    expect(pageStayed()).toBe(true)
  })
})
