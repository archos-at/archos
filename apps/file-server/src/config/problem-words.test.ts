import { afterEach, expect, test, vi } from 'vitest'
import { wordsFor } from './problem-words.ts'

const { platform } = process
const system = (value: string): void => void Object.defineProperty(process, 'platform', { value })
afterEach(() => {
  system(platform)
  vi.restoreAllMocks()
})

const hint = (path: string, language: 'de' | 'en' = 'de'): string => wordsFor({ kind: 'folder_closed', details: { path } }, language).hint

test('a folder a Mac keeps closed names the exact setting and the program to add there', () => {
  system('darwin')
  vi.spyOn(process, 'execPath', 'get').mockReturnValue('/usr/local/lib/file-server/file-server')
  for (const path of ['/Volumes/Projekte', '/Volumes/NAS/Projekte', '/Users/eva/Documents', '/Users/eva/Desktop/Haus']) expect(hint(path)).toContain('Festplattenvollzugriff. Fügen Sie dort mit + und Befehl-Umschalt-G hinzu: /usr/local/lib/file-server/file-server')
  expect(hint('/Volumes/Projekte', 'en')).toContain('Privacy & Security, Full Disk Access')
  vi.spyOn(process, 'execPath', 'get').mockReturnValue('/private/var/folders/x/AppTranslocation/y/d/Any File Server.app/Contents/MacOS/file-server')
  expect(hint('/Volumes/Projekte')).toMatch(/mit \+ hinzu: \S+ File Server$/)
})

test('elsewhere it is about the rights of the account', () => {
  system('darwin')
  expect(hint('/Users/eva/Projekte')).toContain('das Recht zu lesen')
  system('linux')
  expect(hint('/Volumes/Projekte')).toContain('das Recht zu lesen')
})
