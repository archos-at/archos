// @disk-inputs: ../../contracts/cad-addon-pipe.json, ../archicad-addon/palette/resources/addon.grc, public/icons/icon-192.png
/**
 * @vitest-environment node
 */

import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { dictionaries } from '@/i18n/dictionaries'
import { PRODUCT_NAME } from '@/lib/brand'
import { PROGRAM_TASK_PARAMETER, PROGRAM_TASKS, type ProgramTask } from '@/lib/cad/program-page'
import { CAD_PLACES, type CadPlace } from './cad-places'

function strings(node: unknown, path = ''): [string, string][] {
  if (typeof node === 'string') return [[path, node]]
  if (node && typeof node === 'object') {
    return Object.entries(node).flatMap(([key, value]) => strings(value, path ? `${path}.${key}` : key))
  }
  return []
}

const places = Object.entries(CAD_PLACES) as [CadPlace, (typeof CAD_PLACES)[CadPlace]][]

describe('the places of the CAD program in the workspace', () => {
  it.each(Object.entries(dictionaries))('each have a name of their own in %s', (_locale, dictionary) => {
    const names = places.map(([, place]) => dictionary.cad.places[place.title.replace('places.', '') as CadPlace])
    expect(names.every((name) => typeof name === 'string' && name.length > 0)).toBe(true)
    expect(new Set(names).size).toBe(places.length)
  })

  it.each(Object.entries(dictionaries))('lend their names in %s to nothing else', (_locale, dictionary) => {
    const names = new Set(Object.values(dictionary.cad.places))
    const borrowed = strings(dictionary)
      .filter(([path, value]) => !path.startsWith('cad.places.') && names.has(value))
      .map(([path]) => path)
    expect(borrowed).toEqual([])
  })

  it('are each one page, or one part of a page', () => {
    const paths = places.map(([, place]) => place.path)
    expect(new Set(paths).size).toBe(paths.length)
  })
})

describe('the way from the menu of the CAD program to what it installed and how that goes away again', () => {
  const read = (file: string): string => readFileSync(new URL(`../../../../../${file}`, import.meta.url), 'utf8')

  it('opens the palette at that place, by the path the contract with the add-on gives it', () => {
    expect(JSON.parse(read('contracts/cad-addon-pipe.json')).places.installation).toBe(CAD_PLACES.ownInstallation.path)
  })

  it('serves the picture by which the add-on sees that the workspace is back', () => {
    expect(existsSync(new URL(`../../../public${JSON.parse(read('contracts/cad-addon-pipe.json')).places.picture}`, import.meta.url))).toBe(true)
  })

  const menuItems = (menu: string): string[] => {
    const block = read('apps/archicad-addon/palette/resources/addon.grc').split(`'STR#' ${menu} `)[1].split('\n}')[0]
    return [...block.matchAll(/\/\* \[ *\d+\] \*\/ "([^^"]+)\^/g)].map(([, name]) => name.replaceAll('{productName}', PRODUCT_NAME))
  }

  it('gives each menu item a resource of its own under the one title, since the CAD program shows a second item as a submenu', () => {
    const menus = read('apps/archicad-addon/palette/resources/addon.grc').split("'STR#' ").filter((block) => block.includes('"Menu" {'))
    expect(menus.length).toBeGreaterThan(1)
    for (const menu of menus) {
      expect(menu.split('\n}')[0].match(/\/\* \[ *\d+\] \*\//g)).toHaveLength(1)
    }
  })

  it.each([
    ['GERMAN', 'de'],
    ['ENGLISH', 'en'],
  ] as const)('starts in %s what the tile of the same name in the chat asks, by the task the contract names', (suffix, locale) => {
    const { about: _about, parameter, ...tasks } = JSON.parse(read('contracts/cad-addon-pipe.json')).places.tasks
    expect(parameter).toBe(PROGRAM_TASK_PARAMETER)
    expect(Object.values(tasks).sort()).toEqual([...PROGRAM_TASKS].sort())
    for (const [name, task] of Object.entries(tasks)) {
      expect(menuItems(`${name.toUpperCase()}_MENU_${suffix}`)).toEqual([dictionaries[locale].cad.starters.short[task as ProgramTask]])
    }
  })

  it('has one submenu, for where the palette stands', () => {
    expect(menuItems('DOCKING_MENU_GERMAN')).toEqual(['Links', 'Rechts', 'Frei'])
    expect(menuItems('DOCKING_MENU_ENGLISH')).toEqual(['Left', 'Right', 'Floating'])
  })

  it.each([
    ['INSTALLATION_MENU_GERMAN', 'de'],
    ['INSTALLATION_MENU_ENGLISH', 'en'],
  ] as const)('is called in %s by the name of that place', (menu, locale) => {
    const items = read('apps/archicad-addon/palette/resources/addon.grc').split(`'STR#' ${menu} `)[1].split('\n}')[0].replaceAll('{productName}', PRODUCT_NAME).toLowerCase()
    expect(items).toContain(`"${dictionaries[locale].cad.places.ownInstallation.toLowerCase()}^`)
  })
})
