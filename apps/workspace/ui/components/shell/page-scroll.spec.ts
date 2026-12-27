/**
 * @vitest-environment node
 */

import { expect, test } from 'vitest'
import { PAGE_SCROLL } from './page-scroll'

test('a place a link lands on stays as far below the floating buttons as the top of the page does', () => {
  const room = /max-md:pt-\[(var\(--phone-main-top,0px\))\]/.exec(PAGE_SCROLL)?.[1]
  expect(room).toBeDefined()
  expect(PAGE_SCROLL).toContain(`max-md:scroll-pt-[${room}]`)
})
