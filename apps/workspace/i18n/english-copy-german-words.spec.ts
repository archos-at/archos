// @disk-inputs: ../../ci/german_stems.json
/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { germanProseWords } from '@/test-utils/german-words'
import { de, en } from './dictionaries'

const GERMAN_WORDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/ablage/i, 'nav.personalShelf'],
  [/bürobibliothek/i, 'nav.sections.officeShelf'],
  [/fassung/i, 'files.review.export.revisionLabel'],
  [/papierkorb/i, 'files.bin.title'],
  [/dateien/i, 'nav.subpages.files/all.tab'],
  [/ordner/i, 'files.folders.heading'],
  [/projektwissen/i, 'chat.sourceTabs.project'],
  [/basiswissen/i, 'chat.sourceTabs.shelves.base'],
  [/baurecht/i, 'chat.sourceTabs.law'],
  [/modellmessung/i, 'chat.sourceTabs.model'],
  [/e-mail-eingang/i, 'files.inboundMail.open'],
  [/postfach/i, 'collaboration.inbox.title'],
  [/gedächtnis/i, 'personalMemory.title'],
  [/aufgabe/i, 'chat.cards.taskCreated.eyebrow'],
  [/freigabe/i, 'files.list.columns.approval'],
  [/anmerkung/i, 'search.palette.opened.annotation'],
  [/rückfrage/i, 'chat.cards.canvasActivity.kinds.question'],
  [/dokumentart/i, 'dossier.rail.documentType'],
  [/korrespondenz/i, 'files.documentTag.correspondence'],
  [/bescheid/i, 'files.documentTag.officialDecision'],
  [/planliste/i, 'dossier.sheets.title'],
  [/plannummer/i, 'search.filters.planNumber'],
  [/ausgabe/i, 'baseKnowledge.column.edition'],
  [/richtlinie/i, 'baseKnowledge.kind.guideline'],
  [/prüfbuch/i, 'bim.tabs.complianceNeedsProjectDescription'],
  [/nachweis/i, 'bim.compliance.disclaimer'],
  [/hauptnutzung/i, 'bim.compliance.factName.mainUse'],
  [/fluchtniveau/i, 'bim.profile.key.escape_level_m'],
  [/hochhaus/i, 'intakeProfileStep.class.highRise'],
  [/bundesland/i, 'projects.form.site.federalStateLabel'],
  [/balkon/i, 'chat.cards.schematics.guardrail.context.balcony'],
  [/stiege/i, 'chat.cards.schematics.guardrail.context.staircase'],
  [/fenster/i, 'chat.cards.schematics.guardrail.context.window'],
  [/dachterrasse/i, 'chat.cards.schematics.guardrail.context.roof_terrace'],
  [/bindend/i, 'chat.sourcePreview.binding.binding'],
  [/verbindlich/i, 'platform.knowledgeAdmin.binding'],
  [/auslegend/i, 'chat.sourcePreview.binding.interpretive'],
  [/\bPkt\./, 'chat.answerSources.clause'],
  [/\bStg\b/, 'chat.cards.schematics.stair.stepNotation'],
]

const PROPER_NAMES: Record<string, string> = {
  'ÖNORM': 'the name Austrian Standards gives its standards, cited as ÖNORM B 1600',
  'Gebäudeklasse': 'the building class the OIB guidelines define; an Austrian office knows no English name for it',
  'Aufstellfläche': 'the fire-brigade staging area as TRVB F 134 defines it, labelled as the guideline prints it',
  'Erneuerbare-Wärme-Gesetz': 'the title of a federal law',
  'Gründerzeit': 'the name of a building period, used as such in English',
  'Bauordnung für Wien': 'the title of the Vienna building code, an example of what the RIS title search takes',
  'Gesetzesnummer': 'the name of the RIS field a law number is read from, beside its English label',
  'Entwurf': 'a word RIS prints in the title of a draft, an example of what the norm catalog filters out',
}

const GERMAN_QUOTES = /[„‚]/u

function leaves(node: unknown, path: string, found: Array<[string, string]> = []): Array<[string, string]> {
  if (typeof node === 'string') found.push([path, node])
  else if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) leaves(value, path ? `${path}.${key}` : key, found)
  }
  return found
}

function at(dictionary: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], dictionary)
}

const englishCopy = leaves(en, '').map(
  ([path, text]) => [path, text.replace(/https?:\/\/\S+/g, '').replace(/\{\w+\}/g, '{}')] as const,
)

describe('the English app speaks English', () => {
  it('each forbidden word is the German UI’s own, at a path whose English names it', () => {
    for (const [word, path] of GERMAN_WORDS) {
      expect(at(de, path), `de ${path}`).toMatch(word)
      expect(at(en, path), `en ${path}`).toBeTypeOf('string')
      expect(at(en, path), `en ${path}`).not.toMatch(word)
    }
  })

  it('no English string uses a German product word', () => {
    const offenders = englishCopy
      .filter(([, text]) => GERMAN_WORDS.some(([word]) => word.test(text)))
      .map(([path, text]) => `${path}: ${text}`)
    expect(offenders).toEqual([])
  })

  it('a German word or quote mark appears only inside a proper name of Austrian law or standards', () => {
    const offenders = englishCopy.flatMap(([path, text]) => {
      const rest = Object.keys(PROPER_NAMES).reduce((left, name) => left.replaceAll(name, ''), text)
      const words = germanProseWords(rest)
      if (GERMAN_QUOTES.test(rest)) words.push('„')
      return words.length > 0 ? [`${path}: ${[...new Set(words)].join(', ')}`] : []
    })
    expect(offenders).toEqual([])
  })

  it('every proper name kept in German is still used', () => {
    const unused = Object.keys(PROPER_NAMES).filter((name) => !englishCopy.some(([, text]) => text.includes(name)))
    expect(unused).toEqual([])
  })
})
