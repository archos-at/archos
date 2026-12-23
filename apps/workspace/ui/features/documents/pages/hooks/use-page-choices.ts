'use client'

import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/adapters/auth/use-auth'
import { documentHitHref, openedOwner, postSearch, readRecentPages } from '@/features/search/found-documents'
import { nameWithoutMarkdownEnding } from '@/lib/documents/display-name'
import { isPage } from '@/lib/pages/page-document'
import type { DocumentHit, SearchShelf } from '@/lib/search/search-wire'
import { storedDocumentIn } from '../../open-linked'

const PAUSE_MS = 150
const PAGES_ASKED = 12

export interface PageChoice {
  readonly id: string
  readonly title: string
  readonly href: string
  readonly shelf: SearchShelf
  readonly projectName: string | null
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

function recentPages(owner: string): PageChoice[] {
  return readRecentPages(owner).flatMap(({ title, href, projectName }) => {
    const target = storedDocumentIn(href)
    return target ? [{ id: target.documentId, title, href, shelf: SHELVES[target.source], projectName }] : []
  })
}

const choiceOf = ({ id, name, shelf, projectId, projectName }: DocumentHit): PageChoice => ({
  id,
  title: nameWithoutMarkdownEnding(name),
  href: documentHitHref({ id, shelf, projectId }),
  shelf,
  projectName,
})

const isNamed = ({ matchedOn }: DocumentHit): boolean => matchedOn.includes('name')

const inOrder = (hits: readonly DocumentHit[], query: string): DocumentHit[] =>
  query === '' ? hits.toSorted((one, other) => other.uploadedAt.localeCompare(one.uploadedAt)) : [...hits.filter(isNamed), ...hits.filter((hit) => !isNamed(hit))]

/** The office search leaves out what lies on one's own shelf, so that one is asked beside it. */
async function findPages(query: string, nearProjectId: string | null, signal: AbortSignal): Promise<Answer> {
  const body = {
    ...(query === '' ? {} : { text: query }),
    limit: PAGES_ASKED,
    facets: false,
    kinds: ['document' as const],
    filters: { fileTypes: ['md', 'markdown'] },
    ...(nearProjectId ? { nearProjectId } : {}),
  }
  const answers = await Promise.allSettled([postSearch({ scope: 'office' }, body, signal), postSearch({ scope: 'personal' }, body, signal)])
  const hits = answers.flatMap((answer) => (answer.status === 'fulfilled' ? (answer.value.sections.document?.hits ?? []) : []))
  return { query, pages: inOrder(hits.filter(isPage), query).slice(0, PAGES_ASKED).map(choiceOf), failed: answers.every(({ status }) => status === 'rejected') }
}

const holds = (title: string, query: string): boolean =>
  query
    .toLocaleLowerCase()
    .split(/\s+/)
    .every((word) => title.toLocaleLowerCase().includes(word))

/** The pages a person can pick from: the ones last opened, then what the search finds. An answer to an earlier question is never shown for this one. */
export function usePageChoices(typed: string, nearProjectId: string | null): PageChoices {
  const { user, organizationId } = useAuth()
  const query = typed.trim()
  const [answer, setAnswer] = useState<Answer | null>(null)
  const userId = user?.id ?? null
  const opened = useMemo(() => (userId ? recentPages(openedOwner(organizationId, userId)) : []), [organizationId, userId])

  useEffect(() => {
    const leaving = new AbortController()
    const timer = window.setTimeout(
      () => {
        void findPages(query, nearProjectId, leaving.signal).then((found) => {
          if (!leaving.signal.aborted) setAnswer(found)
        })
      },
      query === '' ? 0 : PAUSE_MS
    )
    return () => {
      window.clearTimeout(timer)
      leaving.abort()
    }
  }, [query, nearProjectId])

  return useMemo(() => {
    const recent = opened.filter(({ title }) => holds(title, query))
    const listed = new Set(recent.map(({ id }) => id))
    const current = answer?.query === query ? answer : null
    return {
      recent,
      others: current?.pages.filter(({ id }) => !listed.has(id)) ?? [],
      isLoading: current === null,
      failed: current?.failed ?? false,
    }
  }, [answer, opened, query])
}
