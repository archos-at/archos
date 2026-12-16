/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { searchOperations } from './discovery'
import { AGENT_KIND } from '@/lib/agent-kind'
import { operationScorer } from '@/lib/text/operation-search'
import type { AgentPrincipal } from './principal'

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
const agent: AgentPrincipal = { actor: 'external_agent', session, clientId: 'eval', scopes: [] }
const inProduct: AgentPrincipal = { actor: AGENT_KIND, session, clientId: null, scopes: [] }

function topNames(query: string, limit = 3, principal: AgentPrincipal = agent): string[] {
  const result = searchOperations({ principal, mode: 'search' }, { query, limit })
  return ((result.structuredContent as { operations: { name: string }[] }).operations ?? []).map((op) => op.name)
}

const FOUND_IN_THE_FIRST_THREE: ReadonlyArray<readonly [string, string]> = [
  ['which OIB guidelines apply to project', 'knowledge-search'],
  ['what does the project require under building law', 'knowledge-search'],
  ['ask piloti', 'agent-ask-create'],
  ['ask Piloti a question about the project', 'agent-ask-create'],
  ['passage read exact match in building law text', 'passage-read'],
  ['quote a clause from an OIB guideline', 'passage-read'],
  ['Austrian law paragraph Bauordnung', 'law-lookup'],
  ['find documents by file name', 'document-by-name-resolve'],
  ['download link for a document', 'document-download'],
  ['IFC model storeys rooms', 'bim-model-query'],
  ['project memory', 'project-memory-list'],
  ['list projects', 'project-list'],
  ['add member project', 'project-update'],
  ['search documents for a topic', 'knowledge-search'],
  ['rename a document', 'document-rename'],
  ['undo deleting a document', 'document-restore'],
  ['create a task', 'task-create'],
  ['open points of the project', 'project-annotation-list'],
  ['incoming email', 'inbound-mail-list'],
  ['file email attachment', 'inbound-mail-file'],
  ['project email address', 'inbound-mail-address-get'],
  ['E-Mail-Anhang ablegen', 'inbound-mail-file'],
  ['email thread of the project', 'mail-thread-list'],
  ['stop following email thread', 'mail-thread-unfollow'],
  ['create folder', 'folder-change'],
  ['Ordner anlegen', 'folder-change'],
  ['rename a folder', 'folder-change'],
  ['restore a deleted folder', 'folder-change'],
  ['delete folder', 'folder-change'],
  ['ensure folder path exists', 'folder-change'],
  ['list folders of the project', 'folder-list'],
  ['list the bin of the project', 'folder-list'],
  ['Projekte auflisten', 'project-list'],
  ['find projects at an address', 'project-list'],
  ['Projekte an dieser Adresse', 'project-list'],
  ['read a project', 'project-get'],
  ['Projekt lesen', 'project-get'],
  ['project overview', 'project-get'],
  ['Projektübersicht', 'project-get'],
  ['project profile', 'project-get'],
  ['Projektprofil lesen', 'project-get'],
  ['project record people period', 'project-get'],
  ['Projektakte Beteiligte', 'project-get'],
  ['intake review', 'project-get'],
  ['Projektaufnahme ansehen', 'project-get'],
  ['intake questionnaire', 'project-get'],
  ['Fragebogen der Aufnahme', 'project-get'],
  ['what the intake reading still needs', 'project-get'],
  ['base knowledge of the project', 'project-get'],
  ['Rechtsgrundlage des Projekts', 'project-get'],
  ['document findings contradictions', 'project-get'],
  ['Widersprüche in den Dokumenten', 'project-get'],
  ['document roles of the project', 'project-get'],
  ['Dokumentrollen', 'project-get'],
  ['key facts of another project', 'project-get'],
  ['Eckdaten eines anderen Projekts', 'project-get'],
  ['rename project', 'project-update'],
  ['Projekt umbenennen', 'project-update'],
  ['close project', 'project-update'],
  ['Projekt abschließen', 'project-update'],
  ['pause project', 'project-update'],
  ['Projekt pausieren', 'project-update'],
  ['set project start month', 'project-update'],
  ['Projektbeginn setzen', 'project-update'],
  ['set project site address', 'project-update'],
  ['Bauplatz Adresse setzen', 'project-update'],
  ['change profile fact', 'project-update'],
  ['Profil ändern', 'project-update'],
  ['replace whole profile', 'project-profile-replace'],
  ['Profil ersetzen', 'project-profile-replace'],
  ['generate project summary', 'project-update'],
  ['Projektzusammenfassung erstellen', 'project-update'],
  ['add person to project record', 'project-update'],
  ['Person zur Projektakte hinzufügen', 'project-update'],
  ['change person on project record', 'project-update'],
  ['Person in der Projektakte ändern', 'project-update'],
  ['erase person from project record', 'project-update'],
  ['Person aus der Projektakte löschen', 'project-update'],
  ['confirm base knowledge', 'project-update'],
  ['Rechtsgrundlage bestätigen', 'project-update'],
  ['delete project', 'project-update'],
  ['Projekt löschen', 'project-update'],
  ['restore deleted project', 'project-update'],
  ['Projekt wiederherstellen', 'project-update'],
  ['create project', 'project-create'],
  ['Projekt anlegen', 'project-create'],
  ['building class', 'project-check'],
  ['Gebäudeklasse ermitteln', 'project-check'],
  ['check intake answers for contradictions', 'project-check'],
  ['Widersprüche prüfen', 'project-check'],
  ['propose cleanup of documents', 'project-check'],
  ['Projekt aufräumen', 'project-check'],
  ['start intake reading', 'project-intake-change'],
  ['Projektaufnahme starten', 'project-intake-change'],
  ['decide intake suggestions', 'project-intake-change'],
  ['Vorschläge der Aufnahme bestätigen', 'project-intake-change'],
  ['add building to project', 'project-intake-change'],
  ['Gebäude hinzufügen', 'project-intake-change'],
  ['finish intake', 'project-intake-change'],
  ['Aufnahme abschließen', 'project-intake-change'],
  ['record intake reading values', 'project-intake-change'],
  ['withdraw intake reading values', 'project-intake-change'],
  ['project-rename', 'project-update'],
  ['project-base-get', 'project-get'],
  ['project-intake-start', 'project-intake-change'],
  ['classification-evaluate', 'project-check'],
  ['move several documents and folders at once', 'file-run-start'],
  ['mehrere Dateien in einen Ordner verschieben', 'file-run-start'],
  ['copy documents to another project', 'file-run-start'],
  ['Dokumente in ein anderes Projekt kopieren', 'file-run-start'],
  ['delete several documents at once', 'file-run-start'],
  ['mehrere Dokumente auf einmal löschen', 'file-run-start'],
  ['empty the bin', 'file-run-start'],
  ['Papierkorb leeren', 'file-run-start'],
  ['restore several folders from the bin', 'file-run-start'],
  ['mehrere Ordner aus dem Papierkorb wiederherstellen', 'file-run-start'],
  ['sort loose files of the project root into folders', 'file-run-start'],
  ['lose Dateien im Projekt in Ordner sortieren', 'file-run-start'],
  ['sort the office shelf root', 'file-run-start'],
  ['Büroablage sortieren', 'file-run-start'],
  ['follow the progress of a move run', 'file-run-get'],
  ['Fortschritt des Verschiebe-Laufs', 'file-run-get'],
  ['copy run status', 'file-run-get'],
  ['Status des Kopier-Laufs', 'file-run-get'],
  ['status of the delete run', 'file-run-get'],
  ['Fortschritt beim Löschen mehrerer Dokumente', 'file-run-get'],
  ['progress of emptying the bin', 'file-run-get'],
  ['Fortschritt beim Leeren des Papierkorbs', 'file-run-get'],
  ['what did the root sort propose', 'file-run-get'],
  ['Sortierung der Projektwurzel prüfen', 'file-run-get'],
  ['what does the office shelf root hold', 'file-run-get'],
  ['Büroablage-Wurzel Inhalt', 'file-run-get'],
  ['how long do deleted files stay restorable', 'file-run-get'],
  ['wie lange sind gelöschte Dateien wiederherstellbar', 'file-run-get'],
  ['answer the name conflicts of a move', 'file-run-change'],
  ['Konflikte beim Verschieben auflösen', 'file-run-change'],
  ['resolve the name conflicts of a copy', 'file-run-change'],
  ['Konflikte beim Kopieren lösen', 'file-run-change'],
  ['undo a move', 'file-run-change'],
  ['Verschieben rückgängig machen', 'file-run-change'],
  ['undo a copy', 'file-run-change'],
  ['Kopieren rückgängig machen', 'file-run-change'],
  ['undo the delete of several documents', 'file-run-change'],
  ['Löschen mehrerer Dokumente rückgängig machen', 'file-run-change'],
  ['apply the root sort', 'file-run-change'],
  ['Sortierung anwenden', 'file-run-change'],
  ['cancel a root sort', 'file-run-change'],
  ['Sortierung abbrechen', 'file-run-change'],
  ['undo the root sort', 'file-run-change'],
  ['Sortierung rückgängig machen', 'file-run-change'],
]

const FOUND_BY_THE_IN_PRODUCT_AGENT: ReadonlyArray<readonly [string, string]> = [
  ['other projects of the office', 'project-list'],
  ['andere Projekte des Büros', 'project-list'],
  ['reference projects', 'project-list'],
  ['Referenzprojekte', 'project-list'],
]

describe('search-operations for the requests agents typed', () => {
  it.each(FOUND_BY_THE_IN_PRODUCT_AGENT)('finds %s → %s in the first three for the in-product agent', (query, wanted) => {
    expect(topNames(query, 3, inProduct)).toContain(wanted)
  })


  it.each(FOUND_IN_THE_FIRST_THREE)('finds %s → %s in the first three', (query, wanted) => {
    expect(topNames(query)).toContain(wanted)
  })

  it('ranks the operation whose summary opens with the verb first among same-named ones', () => {
    expect(topNames('ask piloti')[0]).toBe('agent-ask-create')
  })

  it('never ranks by a fragment inside a word: "to" is not in "restore"', () => {
    const restore = { name: 'project-update', summary: 'Restore a deleted project', description: 'Brings the project back.' }
    expect(operationScorer('to', [restore])(restore)).toBe(0)
  })
})
