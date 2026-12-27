import { renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PRODUCT_NAME } from '@/lib/brand'
import { useTabTitle } from './use-tab-title'

const PLACE = `Haus am Hang · Dateien — ${PRODUCT_NAME}`
type Named = { name: string | null; project?: string }
const open = (initialProps: Named) => renderHook(({ name, project }: Named) => useTabTitle(name, project), { initialProps })

beforeEach(() => void (document.title = PLACE))
afterEach(() => {
  vi.unstubAllGlobals()
  document.title = ''
})

it('names the tab after what is open, and gives the place its name back', () => {
  const { rerender, unmount } = open({ name: 'Protokoll', project: 'Haus am Hang' })
  expect(document.title).toBe(`Haus am Hang · Protokoll — ${PRODUCT_NAME}`)
  rerender({ name: 'Protokoll  Dach', project: 'Haus am Hang' })
  expect(document.title).toBe(`Haus am Hang · Protokoll Dach — ${PRODUCT_NAME}`)
  rerender({ name: null })
  expect(document.title).toBe(PLACE)
  rerender({ name: 'Notiz' })
  expect(document.title).toBe(`Notiz — ${PRODUCT_NAME}`)
  unmount()
  expect(document.title).toBe(PLACE)
})

it('stays when the place behind names the tab again, and leaves that name afterwards', () => {
  let headChanged = (): void => undefined
  vi.stubGlobal(
    'MutationObserver',
    class {
      constructor(changed: () => void) {
        headChanged = changed
      }
      observe = vi.fn()
      disconnect = vi.fn()
    }
  )
  const { unmount } = open({ name: 'Protokoll' })
  document.title = `Haus am Hang · Notizen — ${PRODUCT_NAME}`
  headChanged()
  expect(document.title).toBe(`Protokoll — ${PRODUCT_NAME}`)
  unmount()
  expect(document.title).toBe(`Haus am Hang · Notizen — ${PRODUCT_NAME}`)
})
