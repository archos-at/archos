import path from 'node:path'
import { expect, test } from 'vitest'
import { isSameOnWindows, isTop } from './anchored.ts'

test('the top of a share is one folder in both its spellings', () => {
  expect(isSameOnWindows('\\\\NAS\\Projekte', path.win32.dirname('\\\\NAS\\Projekte\\2024'))).toBe(true)
  expect(isSameOnWindows('C:\\', path.win32.dirname('C:\\2024'))).toBe(true)
  expect(isSameOnWindows('\\\\NAS\\Projekte', '\\\\NAS\\Projekte 2')).toBe(false)
  expect(isSameOnWindows('\\\\NAS\\Projekte', '\\\\NAS\\projekte')).toBe(false)
})

test('the top of a share has no folder above it', () => {
  for (const top of ['\\\\NAS\\Projekte', '\\\\NAS\\Projekte\\', 'C:\\']) expect(isTop(top, path.win32)).toBe(true)
  expect(isTop('\\\\NAS\\Projekte\\2024', path.win32)).toBe(false)
  expect(isTop('/', path.posix)).toBe(true)
})
