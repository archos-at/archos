'use client'

import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/adapters/auth/use-auth'
import { documentHitHref, openedOwner, postSearch, readRecentPages } from '@/features/search/found-documents'
import { nameWithoutMarkdownEnding } from '@/lib/documents/display-name'
import { isPage } from '@/lib/pages/page-document'
import type { CopyTarget } from '@/lib/projects/document-copy-runs/types'
import type { DocumentHit, SearchScopeQuery, SearchShelf } from '@/lib/search/search-wire'
import { storedDocumentIn } from '../../open-linked'

const PAUSE_MS = 150
const PAGES_ASKED = 12

export interface PageChoice {
  readonly id: string
  readonly title: string
  readonly href: string
  readonly shelf: SearchShelf
  readonly projectName: string | null
  readonly icon: string | null
}

export interface PagesOffered {
  readonly nearProjectId?: string | null
  readonly shelf?: CopyTarget
  readonly except?: ReadonlySet<string>
}

export interface PageChoices {
  readonly recent: readonly PageChoice[]
  readonly others: readonly PageChoice[]
  readonly isLoading: boolean
  readonly failed: boolean
}

interface Answer {
  readonly query: string
  readonly pages: readonly PageChoice[]
  readonly failed: boolean
}

const SHELVES = { project: 'project', personal: 'personal', office: 'office_shelf', session: 'project' } as const

function recentPages(owner: string, only: CopyTarget['scope'] | undefined, projectId: string | null): PageChoice[] {
  return readRecentPages(owner).flatMap(({ title, href, projectName }) => {
    const target = storedDocumentIn(href)
    const isOffered = target && (!only || (SHELVES[target.source] === only && (target.projectId ?? null) === projectId))
    return isOffered ? [{ id: target.documentId, title, href, shelf: SHELVES[target.source], projectName, icon: null }] : []
  })
}

const choiceOf = ({ id, name, shelf, projectId, projectName, pageIcon }: DocumentHit): PageChoice => ({
  id,
  title: nameWithoutMarkdownEnding(name),
  href: documentHitHref({ id, shelf, projectId }),
  shelf,
  projectName,
  icon: pageIcon ?? null,
})

const isNamed = ({ matchedOn }: DocumentHit): boolean => matchedOn.includes('name')

const inOrder = (hits: readonly DocumentHit[], query: string): DocumentHit[] =>
  query === '' ? hits.toSorted((one, other) => other.uploadedAt.localeCompare(one.uploadedAt)) : [...hits.filter(isNamed), ...hits.filter((hit) => !isNamed(hit))]

/** The office search leaves out what lies on one's own shelf, so that one is asked beside it. */
async function findPages(query: string, scopes: readonly SearchScopeQuery[], nearProjectId: string | null, signal: AbortSignal): Promise<Answer> {
  const body = {
    ...(query === '' ? {} : { text: query }),
    limit: PAGES_ASKED,
    facets: false,
    kinds: ['document' as const],
    filters: { fileTypes: ['md', 'markdown'] },
    ...(nearProjectId ? { nearProjectId } : {}),
  }
  const answers = await Promise.allSettled(scopes.map((scope) => postSearch(scope, body, signal)))
  const hits = answers.flatMap((answer) => (answer.status === 'fulfilled' ? (answer.value.sections.document?.hits ?? []) : []))
  return { query, pages: inOrder(hits.filter(isPage), query).slice(0, PAGES_ASKED).map(choiceOf), failed: answers.every(({ status }) => status === 'rejected') }
}

const holds = (title: string, query: string): boolean =>
  query
    .toLocaleLowerCase()
    .split(/\s+/)
    .every((word) => title.toLocaleLowerCase().includes(word))

/** The pages a person can pick from: the ones last opened, then what the search finds. An answer to an earlier question is never shown for this one. */
export function usePageChoices(typed: string, { nearProjectId = null, shelf, except }: PagesOffered): PageChoices {
  const { user, organizationId } = useAuth()
  const query = typed.trim()
  const [answer, setAnswer] = useState<Answer | null>(null)
  const userId = user?.id ?? null
  const only = shelf?.scope
  const shelfProjectId = shelf?.scope === 'project' ? shelf.projectId : null
  const opened = useMemo(() => (userId ? recentPages(openedOwner(organizationId, userId), only, shelfProjectId) : []), [organizationId, userId, only, shelfProjectId])

  useEffect(() => {
    const leaving = new AbortController()
    const scopes: SearchScopeQuery[] = only ? [{ scope: only, ...(shelfProjectId ? { projectId: shelfProjectId } : {}) }] : [{ scope: 'office' }, { scope: 'personal' }]
    const timer = window.setTimeout(
      () => {
        void findPages(query, scopes, nearProjectId, leaving.signal).then((found) => {
          if (!leaving.signal.aborted) setAnswer(found)
        })
      },
      query === '' ? 0 : PAUSE_MS
    )
    return () => {
      window.clearTimeout(timer)
      leaving.abort()
    }
  }, [query, nearProjectId, only, shelfProjectId])

  return useMemo(() => {
    const isOffered = ({ id }: PageChoice): boolean => !except?.has(id)
    const recent = opened.filter((page) => isOffered(page) && holds(page.title, query))
    const listed = new Set(recent.map(({ id }) => id))
    const current = answer?.query === query ? answer : null
    const icons = new Map(current?.pages.map(({ id, icon }) => [id, icon]))
    return {
      recent: recent.map((page) => ({ ...page, icon: icons.get(page.id) ?? null })),
      others: current?.pages.filter((page) => isOffered(page) && !listed.has(page.id)) ?? [],
      isLoading: current === null,
      failed: current?.failed ?? false,
    }
  }, [answer, except, opened, query])
}
