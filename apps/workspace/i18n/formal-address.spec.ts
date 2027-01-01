/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { de } from './dictionaries'

/** Where the person who runs the office sets things up: the program on the office's computers, its people, its settings. */
const OFFICE_NAMESPACES = ['cad', 'members', 'organization'] as const

/** Every lowercase "ihr" in these words, and the person or thing it belongs to, named before it in the same text. Any other means the reader, who is addressed as "Ihr". */
const BELONGS_TO: Readonly<Record<string, string>> = {
  'cad.starters.filed.questions.rooms': 'Räume',
  'cad.starters.questions.show': 'Wände',
  'cad.office.copies.facts.where.text': 'Datei',
  'cad.install.office.its.start': 'Person',
  'cad.install.office.stop.person.text': 'Person',
  'cad.install.office.text.opens': 'Person',
  'members.invite.office.sent': 'Person',
  'members.roster.emptyDescription': 'Organisationsmitglieder',
  'organization.subtitle': 'Organisation',
  'organization.customRoles.oneRoleBody': 'Rolle',
  'organization.customRoles.permission.members_manage.hint': 'Personen',
  'organization.settings.defaultLocaleHint': 'Mitglieder',
  'organization.invite.description': 'Person',
  'organization.models.zdrDisableDescription': 'Anbieter',
  'organization.deletedFolderContent.retentionNote': 'Inhalte',
  'organization.quarantine.releaseDescription': 'Sprachmodelle',
}

const THIRD_PERSON = /(?<![\p{L}-])(?:ihr|ihre|ihrem|ihren|ihrer|ihres)(?![\p{L}-])/u
const INFORMAL = /(?<![\p{L}-])(?:du|dich|dir|dein|deine|deinem|deinen|deiner|deines|euch|euer|eure|eurem|euren|eurer|eures)(?![\p{L}-])/iu

function leaves(node: unknown, path: string, found: Array<[string, string]> = []): Array<[string, string]> {
  if (typeof node === 'string') found.push([path, node])
  else if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) leaves(value, path ? `${path}.${key}` : key, found)
  }
  return found
}

/** What the person says to the agent, which they call du. */
const SAID_TO_THE_AGENT = /\.ask$|^chat\.thinking\.continuePrompt$/

const officeWords = OFFICE_NAMESPACES.flatMap((namespace) => leaves(de[namespace], namespace))

describe('the office is addressed formally', () => {
  it('never says du or ihr to the reader', () => {
    expect(officeWords.filter(([, text]) => INFORMAL.test(text)).map(([path]) => path)).toEqual([])
  })

  it('never says du to the reader anywhere else either', () => {
    const informal = leaves(de, '').filter(([path, text]) => !SAID_TO_THE_AGENT.test(path) && INFORMAL.test(text))
    expect(informal.map(([path]) => path)).toEqual([])
  })

  it('writes ihr in small letters only for a person or thing named before it', () => {
    const unnamed = officeWords.flatMap(([path, text]) => {
      const at = text.search(THIRD_PERSON)
      if (at < 0) return []
      const owner = BELONGS_TO[path]
      return owner && text.slice(0, at).includes(owner) ? [] : [path]
    })
    expect(unnamed).toEqual([])
  })

  it('names only words that still hold a small ihr', () => {
    const holding = new Set(officeWords.filter(([, text]) => THIRD_PERSON.test(text)).map(([path]) => path))
    expect(Object.keys(BELONGS_TO).filter((path) => !holding.has(path))).toEqual([])
  })
})
