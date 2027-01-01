/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { de, en } from './dictionaries'

function leaves(node: unknown, path = ''): Array<[string, string]> {
  if (typeof node === 'string') return [[path, node]]
  if (!node || typeof node !== 'object') return []
  return Object.entries(node).flatMap(([key, value]) => leaves(value, path ? `${path}.${key}` : key))
}

const offenders = (dictionary: unknown, forbidden: RegExp, allowed: ReadonlySet<string> = new Set()): string[] =>
  leaves(dictionary)
    .filter(([path, text]) => forbidden.test(text) && !allowed.has(path))
    .map(([path, text]) => `${path}: ${text}`)

describe('what is known about a project has one name', () => {
  it('de: „Steckbrief“', () => {
    expect(offenders(de, /Briefing|Projektprofil|Projektkontext|Projektdaten/u)).toEqual([])
  })

  it('en: “project profile”', () => {
    expect(offenders(en, /\b(?:project|the|this) brief\b|\bbriefing\b|\bproject (?:context|record)\b/i)).toEqual([])
  })
})

const NAMES_AN_AUTOMATION = ['tasks', 'features', 'errors', 'projects', 'nav', 'profile', 'whatsNew', 'research', 'chat'] as const
const NAMES_A_MODEL_CALL = new Set(leaves(en).filter(([, text]) => /the model for this task/.test(text)).map(([path]) => path))

describe('work done by itself is an automation, a task is something a person does', () => {
  for (const [locale, dictionary, forbidden] of [
    ['de', de, /Aufgabe/u],
    ['en', en, /\btasks?\b/i],
  ] as const) {
    it(`${locale}: no task where an automation is meant`, () => {
      const named = Object.fromEntries(
        NAMES_AN_AUTOMATION.map((namespace) => {
          expect(dictionary).toHaveProperty(namespace)
          return [namespace, dictionary[namespace]]
        })
      )
      expect(offenders(named, forbidden, NAMES_A_MODEL_CALL)).toEqual([])
    })
  }
})
