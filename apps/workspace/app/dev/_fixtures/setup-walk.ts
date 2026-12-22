import type { ProjectIntakeClient } from '@/lib/project-intake/client'
import type { IntakeDecision, IntakeView } from '@/lib/project-intake/types'
import { createFixtureParticipantsClient } from './project-setup-project'
import { FILING_SCREENING } from './project-setup-filing'
import { INTAKE_COMPLETED, INTAKE_READING, INTAKE_WAITING } from './project-intake'
import { QUESTIONS_READY } from './project-setup-questions'
import { PROFILE_CONFIRMED } from './project-setup-profile'

const UPLOAD_MS = 2500
const QUEUED_MS = 3000
const READING_MS = 20_000

export interface SetupWalk {
  client: ProjectIntakeClient
}

interface WalkState {
  view: IntakeView
  documents: number
  uploading: number
  arrivedAt: number | null
}

const json = (body: unknown, status = 200): Response => Response.json(body, { status })

function readingView(state: WalkState, elapsed: number): IntakeView {
  const share = Math.min(1, elapsed / READING_MS)
  return {
    ...INTAKE_READING,
    readingProgress: {
      ...INTAKE_READING.readingProgress,
      documentsOpened: Math.floor(share * state.documents),
      documentsTotal: state.documents,
    },
  }
}

function readyView(documents: number): IntakeView {
  return { ...QUESTIONS_READY, summary: null, counts: { ...QUESTIONS_READY.counts, documentsRead: documents, unreadDocuments: 0 } }
}

/** The reading of the walk: queued once the last file has arrived, then document by document, then ready. */
function advance(state: WalkState): void {
  if (state.arrivedAt === null || state.uploading > 0) return
  const elapsed = Date.now() - state.arrivedAt
  if (elapsed < QUEUED_MS) {
    state.view = { ...INTAKE_WAITING, counts: { ...INTAKE_WAITING.counts, documentsRead: 0, unreadDocuments: state.documents } }
  } else if (elapsed < QUEUED_MS + READING_MS) {
    state.view = readingView(state, elapsed - QUEUED_MS)
  } else {
    state.view = readyView(state.documents)
    state.arrivedAt = null
  }
}

function answered(view: IntakeView, decisions: IntakeDecision[]): IntakeView {
  const keys = new Set(decisions.map(({ key }) => key))
  const open = <T extends { key: string }>(items: T[]): T[] => items.filter((item) => !keys.has(item.key))
  return {
    ...view,
    questions: open(view.questions),
    contradictions: open(view.contradictions),
    openQuestions: open(view.openQuestions),
    locationRegister: view.locationRegister && {
      ...view.locationRegister,
      questions: open(view.locationRegister.questions),
      documentRequests: view.locationRegister.documentRequests.map((request) =>
        request.keys.some((key) => keys.has(key)) ? { ...request, satisfied: true } : request
      ),
    },
  }
}

function fakeUploads(state: WalkState): void {
  const Real = window.XMLHttpRequest
  window.XMLHttpRequest = class extends Real {
    private walked = false
    override open(method: string, url: string | URL, async = true): void {
      this.walked = String(url).startsWith('/api/documents/upload')
      super.open(method, url, async)
    }
    override send(body?: Document | XMLHttpRequestBodyInit | null): void {
      if (!this.walked) return super.send(body)
      state.uploading += 1
      const started = Date.now()
      const length = UPLOAD_MS * (0.6 + Math.random())
      const timer = setInterval(() => {
        const share = Math.min(1, (Date.now() - started) / length)
        this.upload.dispatchEvent(new ProgressEvent('progress', { lengthComputable: true, loaded: share * 100, total: 100 }))
        if (share < 1) return
        clearInterval(timer)
        state.uploading -= 1
        state.documents += 1
        state.arrivedAt = Date.now()
        Object.defineProperty(this, 'status', { value: 202 })
        Object.defineProperty(this, 'responseText', { value: JSON.stringify({ documentId: `walk-${state.documents}`, status: 'pending' }) })
        this.dispatchEvent(new ProgressEvent('load'))
      }, 120)
    }
  }
}

function fakeRequests(projectId: string): void {
  const real = window.fetch.bind(window)
  const participants = createFixtureParticipantsClient('fresh')
  const folders = new Map<string, { id: string; parentId: string | null; name: string; path: string; ownAccess: null; access: 'write' }>()
  const base = `/api/projects/${projectId}`

  const ensure = (path: string): string => {
    const known = folders.get(path)
    if (known) return known.id
    const cut = path.lastIndexOf('/')
    const parentId = cut < 0 ? null : ensure(path.slice(0, cut))
    const id = `walk-folder-${folders.size + 1}`
    folders.set(path, { id, parentId, name: path.slice(cut + 1), path, ownAccess: null, access: 'write' })
    return id
  }

  const answer = async (path: string, method: string, body: Record<string, unknown>): Promise<Response | null> => {
    if (path === base) return json(await participants.project(projectId))
    if (path === `${base}/project-record`) return json(await participants.peopleRecord(projectId))
    if (path === `${base}/members`) {
      if (method === 'GET') return json({ ...(await participants.roster(projectId)), nextCursor: null })
      await participants.setRole(projectId, String(body.organizationMembershipId), body.roleSlug as Parameters<typeof participants.setRole>[2])
      return json({})
    }
    if (path.startsWith(`${base}/people`)) {
      const personId = path.slice(`${base}/people/`.length) || null
      if (method === 'DELETE' && personId) await participants.removePerson(projectId, personId)
      else await participants.savePerson(projectId, body as unknown as Parameters<typeof participants.savePerson>[1], personId)
      return json({})
    }
    if (path === `${base}/upload-screening` || path === '/api/organization/upload-screening') return json(FILING_SCREENING)
    if (path === `${base}/folders`) return json({ folders: [...folders.values()], rootAccess: 'write' })
    if (path === `${base}/folders/ensure`) {
      const folderIdByPath = Object.fromEntries((body.paths as string[]).map((entry) => [entry, ensure(entry)]))
      return json({ folders: [...folders.values()], folderIdByPath })
    }
    if (path === '/api/documents/name-matches') return json({ documents: [] })
    if (path === '/api/documents/revision-candidates') return json({ candidates: [] })
    if (path.startsWith('/api/upload-batches')) return json({})
    if (/^\/api\/documents\/walk-\d+\/status$/.test(path)) return json({ status: 'completed' })
    return null
  }

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, window.location.origin)
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {}
    const known = url.pathname.startsWith('/api/') ? await answer(url.pathname, init?.method ?? 'GET', body) : null
    return known ?? real(input, init)
  }
}

/** A project setup that answers like the server, from the first file to the finished profile. */
export function installSetupWalk(projectId: string): SetupWalk {
  const own = (view: IntakeView): IntakeView => ({ ...view, projectId })
  const state: WalkState = { view: INTAKE_WAITING, documents: 0, uploading: 0, arrivedAt: null }
  fakeUploads(state)
  fakeRequests(projectId)
  return {
    client: {
      get: async () => {
        advance(state)
        return own(state.view)
      },
      start: async () => own(state.view),
      decide: async (_projectId, decisions) => {
        state.view = answered(state.view, decisions)
        return { results: decisions.map(({ key }) => ({ key, ok: true })), intake: own(state.view) }
      },
      changeBuilding: async () => ({ buildingId: null, intake: own(PROFILE_CONFIRMED) }),
      complete: async () => {
        state.view = INTAKE_COMPLETED
        return own(state.view)
      },
      saveStep: async (_projectId, step) => step,
    },
  }
}
