import assert from 'node:assert/strict'
import { test } from 'node:test'
import { accentGround, followAccent } from '../src/accent-ground.mjs'
import { contrast, GRAPHIC_CONTRAST, mix, TEXT_CONTRAST } from '../src/color.mjs'
import { clone, defaultSource } from './support.mjs'

const PAPER = '#ffffff'

test('the ground is a tenth of the accent on the paper while text and accent keep their contrast on it', () => {
  assert.equal(accentGround({ paper: PAPER, text: '#2e2c29', accent: '#1d4ed8' }), mix(PAPER, '#1d4ed8', 0.1))
  assert.equal(accentGround({ paper: PAPER, text: '#2e2c29', accent: '#1d4ed8' }), '#e8edfb')
})

test('the ground steps lighter when a tenth would leave text under 4.5:1 on it', () => {
  const [text, accent] = ['#707070', '#c42b1c']
  assert.ok(contrast(text, mix(PAPER, accent, 0.1)) < TEXT_CONTRAST)
  const ground = accentGround({ paper: PAPER, text, accent })
  assert.equal(ground, mix(PAPER, accent, 0.05))
  assert.ok(contrast(text, ground) >= TEXT_CONTRAST)
  assert.ok(contrast(text, mix(PAPER, accent, 0.06)) < TEXT_CONTRAST)
})

test('the ground steps lighter when a tenth would leave the accent under 3:1 on it', () => {
  const [text, accent] = ['#2e2c29', '#41a352']
  assert.ok(contrast(accent, mix(PAPER, accent, 0.1)) < GRAPHIC_CONTRAST)
  const ground = accentGround({ paper: PAPER, text, accent })
  assert.equal(ground, mix(PAPER, accent, 0.05))
  assert.ok(contrast(accent, ground) >= GRAPHIC_CONTRAST)
})

test('the ground is the paper itself when no share of the accent leaves text readable', () => {
  assert.equal(accentGround({ paper: PAPER, text: '#767676', accent: '#c42b1c' }), PAPER)
})

test('a new accent over the ground it had takes a pale ground of itself; a ground set beside it stays', () => {
  const before = defaultSource().design
  const blue = clone(before)
  blue.color.accent.value = '#1d4ed8'
  const followed = followAccent(before, blue)
  assert.equal(followed.color.accentSoft.value, '#e8edfb')
  assert.equal(followed.color.accentSoft.usage, before.color.accentSoft.usage)
  assert.equal(blue.color.accentSoft.value, before.color.accentSoft.value)

  const set = clone(blue)
  set.color.accentSoft.value = '#f0f4ff'
  assert.equal(followAccent(before, set), set)
  assert.equal(followAccent(before, clone(before)).color.accentSoft.value, before.color.accentSoft.value)
})

test('a design whose colours are not hex is left for the compiler to refuse', () => {
  const before = defaultSource().design
  const short = clone(before)
  short.color.accent.value = '#123'
  assert.equal(followAccent(before, short), short)
  const missing = clone(before)
  delete missing.color.text
  assert.equal(followAccent(before, missing), missing)
})
