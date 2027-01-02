/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { AGENT_OPERATIONS } from './catalog'
import { annotationsOf } from './operation'

const READ_ONLY_WRITE_METHODS: Readonly<Record<string, string>> = {
  'server-files-search': 'searchOfficeServer asks the office’s servers for file names; the queue rows that carry the questions are deleted with the answers.',
  'cad-read': 'readCad asks the person’s own CAD program; the queue row that carries the question is deleted with the answer.',
  'cad-show': 'showInModel paints or selects elements on the person’s own screen; the model is not changed, and its queue row goes with the answer.',
  'cad-check':
    'exportModel judges a temporary export and keeps the person’s own copy of the report, which no other member can read. It answers with the model’s content, so the read gate must judge it.',
  'cad-change-withdraw': 'withdrawChange closes the asker’s own preview that nobody applied; the model is not touched, and the agent’s own offer goes with it.',
  'cad-change-reveal': 'revealFile opens a folder on the person’s own screen; neither file nor model is changed, and its queue row goes with the answer.',
  'cad-change-preview':
    'previewChange has the CAD program run the change and roll it back, and keeps the person’s own copy of that answer. Model and project stay as they are, and it answers with the model’s content, so the read gate must judge it.',
  'bim-model-query': 'queryAccessibleModel answers a query over the stored model; the POST carries the query.',
  'classification-evaluate': 'evaluateProjectClassification reads the profile and runs the classification on it; the POST carries the what-if values. It writes nothing.',
  'citation-format': 'renderCitations formats the citations in the body; reads no stored data and stores none.',
  'passage-check': 'checkPassages compares quotes with the text of documents the person may read; stores nothing.',
  'passage-similar-search': 'findSimilarPassages searches the projects the person may read; stores nothing.',
  'cross-project-search':
    'searchAcrossProjects reads; the POST carries the question. In a conversation it records which projects and folders it handed out, the provenance a read gate records for any read.',
  'cross-project-projects': 'listLookupProjects reads; in a conversation it records the projects it listed, as a read gate records any read.',
  'cross-project-brief': 'readProjectBrief reads; in a conversation it records the project it read, as a read gate records any read.',
  'workspace-search':
    'runSearch reads; the POST carries the question. Its one side effect is queueing a refresh of a derived search projection, which changes no answer the person sees.',
  'design-system-preview': 'previewDesignSystem reads the saved system and asks the chat tier for a sample file, which it answers; it stores nothing.',
  'design-system-draft-preview': 'previewDraftDesignSystem compiles the proposed design in memory and asks the chat tier for a sample; that file waits an hour under the caller’s own upload links, as a script-run’s does. No design system is written.',
  'design-system-check': 'checkDesignSystem compiles the proposed design.json in memory; the POST carries the proposal. It writes nothing.',
  'design-system-import': 'importDesignSystem reads the files the POST carries and proposes a design.json in memory. It writes nothing.',
  'workspace-search-suggest': 'runSuggest reads one grouped count over the search projection; the POST carries the filters. It writes nothing.',
  'workspace-search-export': 'exportPlanList reads and builds a file; the POST carries the question. It writes only the audit event.',
  'document-by-name-resolve': 'resolveProjectDocumentsByName / resolveOfficeShelfDocumentsByName look documents up by file name.',
  'document-name-match': 'probeProjectDocumentNames / probeOfficeShelfDocumentNames report which names already exist.',
  'platform-norm-verify': 'verifyNormPointer asks RIS whether a norm pointer resolves; the registry is not written.',
  'project-cleanup-propose': 'proposeCleanup returns a list of candidates (rules and a model call); deletes and stores nothing.',
  'project-consistency-check': 'checkProjectConsistency asks the model about the fields sent; the profile is not saved.',
  'document-measure': 'measureOnDocument asks the engine about points on a page of the stored file; the POST carries the points. It stores nothing.',
  'annotation-recheck': 'recheckAnnotations reads the older revision’s marks and asks the backend where each lies now; stores no result.',
  'document-revision-compare': 'compareRevisionVisually compares two Fassungen in the backend; stores no result.',
  'document-revision-candidates': 'probeProjectRevisionCandidates / probeOfficeShelfRevisionCandidates list earlier revisions by name.',
  'skill-review': 'reviewSkill asks the model to review a draft in the body; the skill is not saved.',
  'platform-knowledge-source-test':
    'testPlatformSource runs the source’s recorded fixtures and, if asked, one live probe through the fetcher; no monitor state, capture or record is written.',
}

const claims = AGENT_OPERATIONS.filter((op) => op.method !== 'GET' && annotationsOf(op).readOnlyHint)

describe('a non-GET operation that claims to change nothing', () => {
  it('is listed with the reason its service writes nothing', () => {
    const unlisted = claims.map((op) => op.name).filter((name) => !(name in READ_ONLY_WRITE_METHODS))
    expect(
      unlisted,
      'Read the route’s service. If it writes anything (a row, a file, a grant, a credential), drop readOnly; ' +
        'otherwise add the operation here with one line saying why it writes nothing.'
    ).toEqual([])
  })

  it('is listed only while it still claims it', () => {
    const claimed = new Set(claims.map((op) => op.name))
    expect(Object.keys(READ_ONLY_WRITE_METHODS).filter((name) => !claimed.has(name))).toEqual([])
  })

  it('is never sensitive: a sensitive operation hands out or widens something, which is a write', () => {
    expect(AGENT_OPERATIONS.filter((op) => op.sensitivity && op.method !== 'GET' && annotationsOf(op).readOnlyHint).map((op) => op.name)).toEqual([])
  })
})

const SENSITIVE_READS: Readonly<Record<string, string>> = {
  'organization-llm-credential-list':
    'listOrgCredentials maps every row through toView: a masked keyHint (…abcd) and a sha256 fingerprint prefix, never the key.',
}

describe('a sensitive read', () => {
  it('is listed with the reason it returns no secret', () => {
    const reads = AGENT_OPERATIONS.filter((op) => op.sensitivity && annotationsOf(op).readOnlyHint).map((op) => op.name)
    expect(reads.sort()).toEqual(Object.keys(SENSITIVE_READS).sort())
  })
})

describe('the operations the audit corrected', () => {
  const find = (name: string) => AGENT_OPERATIONS.find((op) => op.name === name)

  it('project-experience-extract writes the profile and project memory, so the in-product agent proposes it', () => {
    expect(find('project-experience-extract')).toBeDefined()
    expect(annotationsOf(find('project-experience-extract')!).readOnlyHint).toBe(false)
  })

  it('the audit-portal links mint a credential: secret, not a read', () => {
    for (const name of ['platform-audit-portal-link', 'organization-audit-portal-link-create']) {
      expect(find(name), name).toMatchObject({ sensitivity: 'secret' })
      expect(annotationsOf(find(name)!).readOnlyHint, name).toBe(false)
    }
  })
})
