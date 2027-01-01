import { expect, test } from 'vitest'
import { stageShowsFile } from './use-stage-hold'

const stage = (html: string) => {
  const place = document.createElement('div')
  place.innerHTML = html
  return place
}

test.each([
  ['an empty stage', '', false],
  ['a placeholder', '<div><span data-slot="skeleton"></span></div>', false],
  ['a sheet without ink', '<div><div data-page-ahead></div><div data-page="1"></div></div>', false],
  ['a sheet with ink', '<div><div data-page-ahead></div><div data-page="1" data-page-painted="true"></div></div>', true],
  ['a text', '<div><p>Minutes</p></div>', true],
  ['only the picture held over it', '<div data-held><p>Minutes</p></div>', false],
])('%s', (_, html, shows) => {
  expect(stageShowsFile(stage(html))).toBe(shows)
})
