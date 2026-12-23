import { describe, expect, it } from 'vitest'
import { pages as german } from '@/i18n/dictionaries/de/pages'
import { pages as english } from '@/i18n/dictionaries/en/pages'

const LETTERS_IN_A_MENU_ROW = 52

describe.each([
  ['German', german],
  ['English', english],
])('the block menu in %s', (_language, { blocks }) => {
  it.each(Object.entries(blocks))('has room for the name and the hint of %s', (_block, { name, hint }) => {
    expect(`${name}${hint}`.length).toBeLessThanOrEqual(LETTERS_IN_A_MENU_ROW)
  })
})
