'use client'

import { useEffect, useState } from 'react'
import type { LocatedDocumentRow } from '@/lib/documents/level-client'
import type { PageOpening } from '@/lib/pages/opening-wire'
import { DEMO_PROJECT_ID } from './fake-proposals'

const id = (n: number): string => `00000000-0000-4000-8000-0000000004${String(n).padStart(2, '0')}`

export const DEMO_PAGE = {
  minutes: id(1),
  roof: id(2),
  own: id(3),
  office: id(4),
  empty: id(5),
  costs: id(6),
  schedule: id(7),
  gone: id(90),
  unread: id(91),
} as const

const FOLDER = id(50)
const UNREAD_STATUS = 503

const MINUTES: PageOpening = [
  { kind: 'heading', level: 1, runs: [{ text: 'Teilnehmende' }] },
  { kind: 'text', runs: [{ text: 'Bauherrschaft, Tragwerk, Büro' }] },
  { kind: 'heading', level: 2, runs: [{ text: 'Beschlüsse' }] },
  { kind: 'item', mark: 'done', depth: 0, runs: [{ text: 'Variante B wird weiterverfolgt' }] },
  { kind: 'item', mark: 'open', depth: 0, runs: [{ text: 'Geländer bis Ende der Woche bemustern' }] },
  { kind: 'callout', tone: 'note', icon: null, blocks: [{ kind: 'text', runs: [{ text: 'Nächster Termin auf der Baustelle.' }] }] },
]

const LIST: PageOpening = [
  { kind: 'text', runs: [{ text: 'Der Aufbau der Dachflächen, Schicht für Schicht.' }] },
  { kind: 'table', rows: [['Schicht', 'Dicke'], ['Kies', '5 cm'], ['Dämmung', '24 cm'], ['Decke', '20 cm']] },
]

interface DemoPage {
  title: string
  icon?: string
  projectId?: string
  personal?: true
  folderId?: string
  parent?: string
  opening: PageOpening
}

const PAGES: Record<string, DemoPage> = {
  [DEMO_PAGE.minutes]: { title: 'Bauherrengespräch vom 14. Oktober', icon: '🏗️', projectId: DEMO_PROJECT_ID, folderId: FOLDER, opening: MINUTES },
  [DEMO_PAGE.roof]: { title: 'Dachaufbauten', projectId: DEMO_PROJECT_ID, parent: 'Bauteilkatalog', opening: LIST },
  [DEMO_PAGE.own]: { title: 'Merkliste für die nächste Begehung mit allen offenen Punkten aus dem Rohbau', icon: '📌', personal: true, opening: MINUTES },
  [DEMO_PAGE.office]: { title: 'So schreiben wir Protokolle', icon: '✍️', opening: LIST },
  [DEMO_PAGE.empty]: { title: 'Unbenannte Seite', projectId: DEMO_PROJECT_ID, opening: [] },
  [DEMO_PAGE.costs]: { title: 'Kostenstand', icon: '📊', projectId: DEMO_PROJECT_ID, opening: LIST },
  [DEMO_PAGE.schedule]: { title: 'Bauablauf', icon: '📅', projectId: DEMO_PROJECT_ID, opening: MINUTES },
}

const rowOf = (pageId: string, page: DemoPage): LocatedDocumentRow => ({
  id: pageId,
  filename: `${page.title}.md`,
  displayName: null,
  fileSize: 900,
  contentType: 'text/markdown',
  status: 'stored',
  folderId: page.folderId ?? null,
  createdAt: '2026-10-14T08:00:00.000Z',
  authoredBy: 'agent',
  projectId: page.projectId ?? null,
  collectionName: page.personal ? 'personal_demo__demo' : 'demo',
  pageFacts: {
    icon: page.icon ?? null,
    parent: page.parent ? { id: id(60), title: page.parent } : null,
    editedAt: '2026-10-14T08:00:00.000Z',
    editedBy: null,
  },
})

const DOCUMENT = /^\/api\/documents\/([^/]+)(\/thumbnail)?$/

function answerFor(pathname: string): Response | null {
  if (pathname === `/api/projects/${DEMO_PROJECT_ID}`) return Response.json({ id: DEMO_PROJECT_ID, name: 'Wohnbau Nord' })
  if (pathname === `/api/projects/${DEMO_PROJECT_ID}/folders`) return Response.json({ folders: [{ id: FOLDER, name: 'Protokolle' }] })
  const [, pageId = '', thumbnail] = DOCUMENT.exec(pathname) ?? []
  if (pageId === DEMO_PAGE.gone) return Response.json({ error: 'Not found' }, { status: 404 })
  if (pageId === DEMO_PAGE.unread) return Response.json({ error: 'Unavailable' }, { status: UNREAD_STATUS })
  const page = PAGES[pageId]
  if (!page) return null
  return Response.json(thumbnail ? { opening: page.opening } : { document: rowOf(pageId, page) })
}

export function installFakePages(): () => void {
  const real = window.fetch
  window.fetch = (input, init) => {
    const { pathname } = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, window.location.href)
    const answer = answerFor(pathname)
    return answer ? Promise.resolve(answer) : real(input, init)
  }
  return () => {
    window.fetch = real
  }
}

export function useFakePages(): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const restore = installFakePages()
    setReady(true)
    return () => {
      restore()
      setReady(false)
    }
  }, [])
  return ready
}
