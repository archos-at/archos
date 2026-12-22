/**
 * @vitest-environment node
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { SENSITIVE_MATCH_NOTE, searchOperations, searchableValues } from './discovery'
import { LIVE_MODEL_NOTE, NO_DRAWING_EDIT_NOTE, type SearchScope, asksToEditADrawing, asksToMakeAFile } from './discovery-search'
import { AGENT_KIND } from '@/lib/agent-kind'
import { operationScorer } from '@/lib/text/operation-search'
import { DOOR_OPERATIONS } from './catalog'
import { isRouteOfferedTo } from './exposure'
import { isMerged, routesOf, type VariantRoutes } from './operation'
import { canSee } from './policy'
import type { AgentPrincipal } from './principal'
import { variantKey } from './variants'
import { REGISTRY_FLAG_SLUGS } from '@/lib/authz/feature-flags'
import asks from './search-asks.json'

const session = {
  userId: 'user_eval',
  email: 'eval@example.test',
  name: 'Eval',
  accessToken: '',
  organizationId: 'org_eval',
  organizationMembershipId: 'om_eval',
  role: 'admin' as const,
  permissions: [],
  featureFlags: null,
}
const agent: AgentPrincipal = { actor: 'external_agent', credential: 'person', session, clientId: 'eval', scopes: [] }
const flagged: AgentPrincipal = { ...agent, session: { ...session, featureFlags: [...REGISTRY_FLAG_SLUGS] } }
const withoutLiveModel: AgentPrincipal = {
  ...agent,
  session: { ...session, featureFlags: REGISTRY_FLAG_SLUGS.filter((slug) => slug !== 'cad-connector') },
}
const inProduct: AgentPrincipal = { actor: AGENT_KIND, credential: 'turn', session, clientId: null, scopes: [] }
const inProductFlagged: AgentPrincipal = { ...inProduct, session: flagged.session }

function topNames(query: string, limit = 3, principal: AgentPrincipal = agent): string[] {
  const result = searchOperations({ principal }, { query, limit })
  return ((result.structuredContent as { operations: { name: string }[] }).operations ?? []).map((op) => op.name)
}

type Language = 'en' | 'de'

interface Ask {
  readonly q: string
  readonly wants: string
  readonly value: string
  readonly lang: Language
}

type Asked = Readonly<Record<string, Readonly<Record<Language, readonly string[]>>>>

const LANGUAGES: readonly Language[] = ['en', 'de']

function asksOf(asked: Asked): Ask[] {
  return Object.entries(asked).flatMap(([value, said]) =>
    LANGUAGES.flatMap((lang) => said[lang].map((q) => ({ q, wants: value.split('#')[0] ?? value, value, lang }))),
  )
}

const FOUND_FOR_EVERY_VALUE: readonly Ask[] = asksOf(asks.found)
const SAID_TO_BE_THE_PERSONS: readonly Ask[] = asksOf(asks.persons)
const FOUND_IN_CODE_MODE: readonly Ask[] = asksOf(asks.code)
const CODE: SearchScope = { code: true, query: '' }

const SEARCHERS = [
  { who: 'an outside agent', principal: flagged },
  { who: 'the agent in-product', principal: inProductFlagged },
] as const

function personsValues(): string[] {
  return DOOR_OPERATIONS.flatMap((op) => {
    const values: [string, VariantRoutes][] = isMerged(op)
      ? Object.entries(op.variants).map(([value, routes]) => [variantKey(op.name, value), routes as VariantRoutes])
      : [[op.name, op]]
    return values
      .filter(([, routes]) =>
        routesOf(routes).some((route) => route.sensitivity !== undefined && isRouteOfferedTo('person', route.name) && !canSee(flagged, route)),
      )
      .map(([value]) => value)
  })
}

function unasked(values: readonly string[], asked: Asked): string[] {
  return values.flatMap((value) => LANGUAGES.filter((lang) => !asked[value]?.[lang]?.length).map((lang) => `${value} (${lang})`))
}
const FOUND_WHEN_ASKED_FOR_CODE_MODE: ReadonlyArray<readonly [string, string]> = [
  ['Löschungen auflisten', 'document-list'],
  ['rebuild the document index of a project', 'document-reingest'],
  ['re-read every document that failed', 'document-reingest'],
]

const FOUND_IN_THE_FIRST_THREE: ReadonlyArray<readonly [string, string]> = [
  ['ask piloti', 'agent-ask'],
  ['ask Piloti a question about the project', 'agent-ask'],
  ['change person on project record', 'project-update'],
  ['project-rename', 'project-update'],
  ['project-base-get', 'project-get'],
  ['project-intake-start', 'project-intake-change'],
  ['classification-evaluate', 'project-check'],
  ['what did an answer change', 'conversation-get'],
  ['Entscheidung zu einer Antwort festhalten', 'conversation-message-change'],
  ['Download-Protokoll', 'organization-get'],
  ['ein Dokument anzeigen', 'document-get'],
  ['office conventions', 'organization-get'],
  ['Konventionen des Büros', 'organization-get'],
  ['legal holds', 'organization-get'],
  ['Aufbewahrungssperren anzeigen', 'organization-get'],
  ['place a legal hold', 'organization-change'],
  ['Aufbewahrungssperre setzen', 'organization-change'],
  ['confirm an office convention', 'organization-change'],
  ['Konvention des Büros bestätigen', 'organization-change'],
  ['design system', 'design-system-get'],
  ['read the design system', 'design-system-get'],
  ['Gestaltungssystem des Büros', 'design-system-get'],
  ['preview a design system', 'design-system-get'],
  ['Vorschau des Gestaltungssystems', 'design-system-get'],
  ['create a design system', 'design-system-change'],
  ['Gestaltungssystem anlegen', 'design-system-change'],
  ['use a design system for a project', 'design-system-change'],
  ['Gestaltungssystem für ein Projekt verwenden', 'design-system-change'],
  ['create presentation powerpoint', 'design-system-get'],
  ['make a slide deck for the client', 'design-system-get'],
  ['write a report as a Word document', 'design-system-get'],
  ['create an Excel spreadsheet', 'design-system-get'],
  ['make a PDF', 'design-system-get'],
  ['PowerPoint Präsentation erstellen', 'design-system-get'],
  ['Folien für die Bauherrenbesprechung', 'design-system-get'],
  ['Bericht als Word erstellen', 'design-system-get'],
  ['Excel-Tabelle erstellen', 'design-system-get'],
  ['ein PDF erzeugen', 'design-system-get'],
  ['saved searches', 'preference-get'],
  ['gespeicherte Suchen anzeigen', 'preference-get'],
  ['what changed in the product', 'preference-get'],
  ['Neuigkeiten im Produkt', 'preference-get'],
  ['save a search', 'preference-change'],
  ['Suche speichern', 'preference-change'],
  ['delete a saved search', 'preference-change'],
  ['gespeicherte Suche löschen', 'preference-change'],
  ['list the documents of a project', 'document-list'],
  ['Dokumente eines Projekts auflisten', 'document-list'],
  ['count the documents per folder', 'document-list'],
  ['Anzahl der Dokumente pro Ordner', 'document-list'],
  ['sheet index of a project', 'document-list'],
  ['Planliste des Projekts', 'document-list'],
  ['upload history of a project', 'document-list'],
  ['hochgeladene Dateien eines Projekts auflisten', 'document-list'],
  ['what one upload held', 'document-list'],
  ['list the quarantine queue', 'document-list'],
  ['Dateien in Quarantäne auflisten', 'document-list'],
  ['pending and failed deletions', 'document-list'],
  ['read one document', 'document-get'],
  ['ein Dokument anzeigen', 'document-get'],
  ['ingestion status of a document', 'document-get'],
  ['Einlesestatus eines Dokuments', 'document-get'],
  ['Dokument herunterladen', 'document-get'],
  ['preview link for a document', 'document-get'],
  ['Vorschau eines Dokuments', 'document-get'],
  ['read the bytes of a document version', 'document-get'],
  ['why is a document held', 'document-get'],
  ['warum ist ein Dokument zurückgehalten', 'document-get'],
  ['read the contents of a text file', 'document-read'],
  ['Text einer Datei lesen', 'document-read'],
  ['what was seen on a drawing', 'document-read'],
  ['was auf einer Zeichnung gesehen wurde', 'document-read'],
  ['building model of an IFC document', 'document-read'],
  ['Gebäudemodell eines IFC-Dokuments lesen', 'document-read'],
  ['Dokumente nach Dateinamen finden', 'document-find'],
  ['check which file names a shelf already holds', 'document-find'],
  ['welche Dateinamen hat die Ablage schon', 'document-find'],
  ['which document does a new file replace', 'document-find'],
  ['welches Dokument ersetzt eine neue Datei', 'document-find'],
  ['find passages like this one', 'document-find'],
  ['ähnliche Textstellen finden', 'document-find'],
  ['complete a search filter', 'document-find'],
  ['export a search as a drawing register', 'document-find'],
  ['Suche exportieren', 'document-find'],
  ['upload a file to a project', 'document-upload'],
  ['Datei in ein Projekt hochladen', 'document-upload'],
  ['attach a file to a conversation', 'document-upload'],
  ['Datei an ein Gespräch anhängen', 'document-upload'],
  ['upload the next revision of a sheet', 'document-upload'],
  ['neue Fassung hochladen', 'document-upload'],
  ['file a drawn diagram into a project', 'document-upload'],
  ['Diagramm ablegen', 'document-upload'],
  ['upload a standard as base knowledge', 'document-upload'],
  ['Grundlage hochladen', 'document-upload'],
  ['upload a newer edition of a base-knowledge entry', 'document-upload'],
  ['neue Ausgabe hochladen', 'document-upload'],
  ['announce an upload of many files', 'document-upload-batch'],
  ['Hochladen vieler Dateien ankündigen', 'document-upload-batch'],
  ['seal an upload batch', 'document-upload-batch'],
  ['Stapel versiegeln', 'document-upload-batch'],
  ['Dokument umbenennen', 'document-update'],
  ['move a document to another folder', 'document-update'],
  ['Dokument in einen anderen Ordner verschieben', 'document-update'],
  ['set the tags of a document', 'document-update'],
  ['Schlagworte eines Dokuments setzen', 'document-update'],
  ['archive a document', 'document-update'],
  ['Dokument archivieren', 'document-update'],
  ['move a document to the bin', 'document-update'],
  ['Dokument in den Papierkorb', 'document-update'],
  ['Dokument wiederherstellen', 'document-update'],
  ['permanently delete a document', 'document-update'],
  ['Dokument endgültig löschen', 'document-update'],
  ['declare the role of a document in a project', 'document-update'],
  ['Rolle eines Dokuments festlegen', 'document-update'],
  ['ask a reviewer to allow a held upload', 'document-update'],
  ['Freigabe einer zurückgehaltenen Datei anfordern', 'document-update'],
  ['move the chosen documents of a cleanup to the bin', 'document-update'],
  ['read a document again', 'document-reingest'],
  ['Dokument erneut einlesen', 'document-reingest'],
  ['cancel the ingestion of a document', 'document-reingest'],
  ['Einlesen eines Dokuments abbrechen', 'document-reingest'],
  ['fehlgeschlagene Dokumente erneut einlesen', 'document-reingest'],
]

const TYPED_AS_THE_PERSONS: ReadonlyArray<readonly [string, string]> = [
  ['add the structural engineer to the project as a member', 'access-change'],
  ['Statiker zum Projekt hinzufügen', 'access-change'],
  ['define a custom role', 'access-change'],
  ['eigene Rolle anlegen', 'access-change'],
  ['release the legal hold', 'control-change'],
  ['Aufbewahrungssperre aufheben', 'control-change'],
]

const FOUND_WITH_DRAWING_MEASURE_ON: ReadonlyArray<readonly [string, string]> = [
  ['read the rooms of a page of a PDF drawing', 'drawing-change'],
  ['Räume eines Plans einlesen', 'drawing-change'],
  ['keep detected rooms on the sheet', 'drawing-change'],
  ['erkannte Räume übernehmen', 'drawing-change'],
  ['correct a room outline', 'drawing-change'],
  ['Raumumriss korrigieren', 'drawing-change'],
  ['undo a room correction', 'drawing-change'],
  ['Raumkorrektur rückgängig machen', 'drawing-change'],
  ['list the rooms read on a PDF drawing', 'document-read'],
  ['Räume einer Zeichnung auflisten', 'document-read'],
  ['export the rooms as an Excel room list', 'document-read'],
  ['Räume als Excel exportieren', 'document-read'],
]

const FOUND_FIRST_WITH_DRAWING_MEASURE_ON: ReadonlyArray<readonly [string, string]> = [
  ['Grundriss messen', 'drawing-measure'],
  ['measure the floor plan', 'drawing-measure'],
]

const FOUND_FIRST_THE_PLAIN_WAY: ReadonlyArray<readonly [string, string]> = [
  ['Schnitt anschauen', 'document-look'],
  ['look at a section', 'document-look'],
  ['Was ist neu im Projekt', 'project-get'],
  ['what is new in the project', 'project-get'],
  ['What’s new in the project', 'project-get'],
]

const EDITS_A_DRAWING: readonly string[] = [
  'Wand im Grundriss verschieben',
  'Tür im Schnitt löschen',
  'move a wall in the floor plan',
  'delete a window from the section drawing',
]

const FOUND_BY_THE_IN_PRODUCT_AGENT: ReadonlyArray<readonly [string, string]> = [
  ['andere Projekte des Büros', 'cross-project-search'],
]

describe('search-operations for every value an agent can reach', () => {
  const reach = new Map<AgentPrincipal, ReadonlySet<string>>()
  const codeReach = new Map<AgentPrincipal, ReadonlySet<string>>()
  let persons: readonly string[] = []

  beforeAll(() => {
    vi.stubEnv('REQUIRE_AUTH', 'true')
    for (const { principal } of SEARCHERS) {
      reach.set(principal, new Set(searchableValues(principal)))
      codeReach.set(principal, new Set(searchableValues(principal, CODE).filter((value) => !reach.get(principal)?.has(value))))
    }
    persons = personsValues()
  })
  afterAll(() => vi.unstubAllEnvs())

  it('asks for every value either searcher reaches in English and in German', () => {
    const reached = [...new Set(SEARCHERS.flatMap(({ principal }) => [...(reach.get(principal) ?? [])]))]
    expect(unasked(reached, asks.found)).toEqual([])
  })

  it('asks for every value only the person runs in English and in German, as the person’s', () => {
    expect(persons.length).toBeGreaterThan(0)
    expect(unasked(persons, asks.persons)).toEqual([])
  })

  it('asks for every code-mode-only value in English and in German, as found in code mode', () => {
    const coded = [...new Set(SEARCHERS.flatMap(({ principal }) => [...(codeReach.get(principal) ?? [])]))]
    expect(coded.length).toBeGreaterThan(0)
    expect(unasked(coded, asks.code)).toEqual([])
    expect(Object.keys(asks.code).filter((value) => !coded.includes(value))).toEqual([])
  })

  it.each(FOUND_IN_CODE_MODE)('finds $q ($lang) → $value in the first three when asked for code mode', (ask) => {
    for (const { who, principal } of SEARCHERS) {
      if (!codeReach.get(principal)?.has(ask.value)) continue
      const result = searchOperations({ principal }, { query: ask.q, limit: 3, code: true })
      expect(((result.structuredContent as { operations: { name: string }[] }).operations ?? []).map((op) => op.name), who).toContain(ask.wants)
    }
  })

  it('asks for no value nobody reaches', () => {
    const reached = new Set(SEARCHERS.flatMap(({ principal }) => [...(reach.get(principal) ?? [])]))
    expect(Object.keys(asks.found).filter((value) => !reached.has(value))).toEqual([])
    expect(Object.keys(asks.persons).filter((value) => !persons.includes(value))).toEqual([])
  })

  it.each(FOUND_FOR_EVERY_VALUE)('finds $q ($lang) → $value in the first three for each searcher it reaches', (ask) => {
    for (const { who, principal } of SEARCHERS) {
      if (reach.get(principal)?.has(ask.value)) expect(topNames(ask.q, 3, principal), who).toContain(ask.wants)
    }
  })

  it.each(SAID_TO_BE_THE_PERSONS)('says $q ($lang) matches $value, which is the person’s to change, and lists none of it', (ask) => {
    const result = searchOperations({ principal: flagged }, { query: ask.q, limit: 3 })
    const content = result.structuredContent as { operations: { name: string }[]; next: string }
    expect(content.operations.map((op) => op.name)).not.toContain(ask.wants)
    expect(content.next.startsWith(SENSITIVE_MATCH_NOTE)).toBe(true)
  })
})

describe('search-operations for the requests agents typed', () => {
  it.each(FOUND_BY_THE_IN_PRODUCT_AGENT)('finds %s → %s in the first three for the in-product agent', (query, wanted) => {
    expect(topNames(query, 3, inProduct)).toContain(wanted)
  })

  it.each(FOUND_IN_THE_FIRST_THREE)('finds %s → %s in the first three', (query, wanted) => {
    expect(topNames(query)).toContain(wanted)
  })

  it.each(FOUND_WHEN_ASKED_FOR_CODE_MODE)('finds the code-mode value %s → %s in the first three only when asked for code mode', (query, wanted) => {
    expect(topNames(query)).not.toContain(wanted)
    const result = searchOperations({ principal: agent }, { query, limit: 3, code: true })
    expect(((result.structuredContent as { operations: { name: string }[] }).operations ?? []).map((op) => op.name)).toContain(wanted)
  })

  it.each(FOUND_WHEN_ASKED_FOR_CODE_MODE)('a plain search for %s hints that code: true reaches %s', (query, wanted) => {
    const next = (searchOperations({ principal: agent }, { query, limit: 3 }).structuredContent as { next: string }).next
    expect(next).toContain(wanted)
    expect(next).toContain('`code: true`')
  })

  it('adds no code-mode hint to a search that hides nothing', () => {
    const next = (searchOperations({ principal: agent }, { query: 'list projects', limit: 3 }).structuredContent as { next: string }).next
    expect(next).not.toContain('code: true')
  })

  it.each(TYPED_AS_THE_PERSONS)('says %s matches %s, which is the person’s to change, and lists none of it', (query, hidden) => {
    const result = searchOperations({ principal: agent }, { query, limit: 3 })
    const content = result.structuredContent as { operations: { name: string }[]; next: string }
    expect(content.operations.map((op) => op.name)).not.toContain(hidden)
    expect(content.next.startsWith(SENSITIVE_MATCH_NOTE)).toBe(true)
  })

  it.each(FOUND_FIRST_THE_PLAIN_WAY)('finds %s → %s first', (query, wanted) => {
    expect(topNames(query, 3, flagged)[0]).toBe(wanted)
  })

  describe('a request to change what a drawing draws', () => {
    beforeAll(() => vi.stubEnv('REQUIRE_AUTH', 'true'))
    afterAll(() => vi.unstubAllEnvs())
    const answer = (query: string, principal: AgentPrincipal) =>
      searchOperations({ principal }, { query, limit: 3 }).structuredContent as { operations: { name: string }[]; next: string }

    it.each(EDITS_A_DRAWING)('points at the model open in the CAD program first: %s', (query) => {
      const { operations, next } = answer(query, flagged)
      expect(next).toBe(LIVE_MODEL_NOTE)
      expect(operations.map((op) => op.name)).toEqual(['cad-change', 'document-look', 'drawing-measure', 'annotation-create'])
    })

    it.each(EDITS_A_DRAWING)('says plainly that no operation does it where no CAD program can be connected: %s', (query) => {
      const { operations, next } = answer(query, withoutLiveModel)
      expect(next).toBe(NO_DRAWING_EDIT_NOTE)
      expect(operations.map((op) => op.name)).toEqual(['document-look', 'drawing-measure', 'annotation-create'])
    })

    it.each(['Dokument verschieben', 'move a document to another folder', 'list the windows of the building model', 'Plan ansehen', 'delete the plan'])(
      'does not read it into %s',
      (query) => expect(asksToEditADrawing(query)).toBe(false),
    )
  })

  describe('with the drawing-measure flag on', () => {
    beforeAll(() => vi.stubEnv('REQUIRE_AUTH', 'true'))
    afterAll(() => vi.unstubAllEnvs())
    it.each(FOUND_FIRST_WITH_DRAWING_MEASURE_ON)('finds %s → %s first', (query, wanted) => {
      expect(topNames(query, 3, flagged)[0]).toBe(wanted)
    })
    it.each(FOUND_WITH_DRAWING_MEASURE_ON)('finds %s → %s in the first three', (query, wanted) => {
      expect(topNames(query, 3, flagged)).toContain(wanted)
    })
  })

  describe('a request to make a file', () => {
    const nextFor = (query: string, principal: AgentPrincipal) =>
      (searchOperations({ principal }, { query, limit: 3 }).structuredContent as { next: string }).next

    afterAll(() => vi.unstubAllEnvs())

    it.each(['create presentation powerpoint', 'PowerPoint Präsentation erstellen', 'write a Word report', 'Excel-Tabelle erstellen'])(
      'is read as one: %s',
      (query) => expect(asksToMakeAFile(query)).toBe(true),
    )

    it.each(['Räume als Excel exportieren', 'Entwurf als PDF ansehen', 'report a missing operation', 'list projects'])('is not read into %s', (query) => {
      expect(asksToMakeAFile(query)).toBe(false)
    })

    it('names script-run as the way when the connection offers it', () => {
      vi.stubEnv('CODE_RUNNER_URL', 'http://code-runner:8080')
      const next = nextFor('PowerPoint Präsentation erstellen', agent)
      expect(next).toContain('design-system-get `view: resolved`')
      expect(next).toContain('script-run script')
    })

    it('tells an outside agent without script-run to use its own tools', () => {
      vi.stubEnv('CODE_RUNNER_URL', '')
      expect(nextFor('create presentation powerpoint', agent)).toContain('script-run is not offered on this connection')
    })

    it('sends the agent in-product to its execute tool, never to script-run', () => {
      vi.stubEnv('CODE_RUNNER_URL', 'http://code-runner:8080')
      const next = nextFor('create presentation powerpoint', inProduct)
      expect(next).toContain('execute tool')
      expect(next).not.toContain('script-run')
    })

    it('adds nothing to a search that makes no file', () => {
      expect(nextFor('list projects', agent)).not.toContain('design-system-get')
    })
  })

  it('ranks the operation whose summary opens with the verb first among same-named ones', () => {
    expect(topNames('ask piloti')[0]).toBe('agent-ask')
  })

  it('never ranks by a fragment inside a word: "to" is not in "restore"', () => {
    const restore = { name: 'project-update', summary: 'Restore a deleted project', description: 'Brings the project back.' }
    expect(operationScorer('to', [restore])(restore)).toBe(0)
  })
})
