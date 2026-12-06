'use client'

import type { JSX } from 'react'
import type { SkillCategoryListItem, SkillListItem } from '@/adapters/api/skills-client'

import { I18nProvider } from '@/i18n'
import { SkillsSection } from '@/features/skills/components/skills-section'

const CATEGORIES: SkillCategoryListItem[] = [
  {
    id: 'cat-processes',
    name: 'Arbeitsweisen',
    description: null,
    slug: 'processes',
    sortOrder: 10,
    scope: 'platform',
  },
  {
    id: 'cat-eigene',
    name: 'Büroabläufe',
    description: 'Wie dieses Büro arbeitet.',
    slug: null,
    sortOrder: 0,
    scope: 'org',
  },
]

const own = { metadata: {}, origin: 'org' as const, clonedFrom: null, projectId: null, createdAt: '2026-11-10T09:00:00Z', updatedAt: '2026-11-16T09:00:00Z' }
const offer = { origin: 'platform' as const, scope: 'platform' as const, projectId: null, shadowedBy: null, canEdit: true, clonedFrom: null, createdAt: null, updatedAt: null }

const SKILLS: SkillListItem[] = [
  {
    ...own,
    id: 'skill-1',
    name: 'baustellenprotokoll',
    description: 'Ein Protokoll der Baustellenbesprechung: Teilnehmer, Punkte, wer bis wann.',
    body: '1. Teilnehmer und Datum aus der Einladung.\n2. Jeder Punkt mit Zuständigen und Frist.\n3. Offene Punkte der letzten Besprechung zuerst.',
    scope: 'user',
    shadowedBy: null,
    canEdit: true,
    enabled: true,
    categoryId: null,
  },
  {
    ...own,
    id: 'skill-2',
    name: 'planlauf',
    description: 'Wie das Büro einen Planstand an die Fachplaner verschickt und den Rücklauf verfolgt.',
    body: '1. Planliste aus dem aktuellen Stand.\n2. Verteiler aus dem Steckbrief.\n3. Rücklauf je Fachplaner mit Frist.',
    scope: 'organization',
    shadowedBy: null,
    canEdit: true,
    enabled: true,
    categoryId: 'cat-eigene',
  },
  {
    ...own,
    id: 'skill-3',
    name: 'baustellenprotokoll',
    description: 'Das Büroformat für Baustellenprotokolle.',
    body: 'Kopf, Teilnehmer, Punkte, Verteiler.',
    scope: 'organization',
    shadowedBy: 'user',
    canEdit: true,
    enabled: true,
    categoryId: 'cat-eigene',
  },
  {
    ...own,
    id: 'skill-4',
    name: 'uebergabe-bauherr',
    description: 'Wie in diesem Projekt Unterlagen an die Bauherrschaft übergeben werden.',
    body: '1. Mappe nach Planliste.\n2. Übergabe mit Protokoll.',
    scope: 'project',
    projectId: 'p1',
    shadowedBy: null,
    canEdit: false,
    enabled: true,
    categoryId: null,
  },
  {
    ...offer,
    id: null,
    name: 'submission-check',
    description: 'What this building application still lacks for the authority it goes to.',
    body: '# Completeness of the submission, not the quality of the design',
    metadata: { catalog: 'curated' },
    enabled: true,
    categoryId: 'cat-processes',
  },
  {
    ...offer,
    id: null,
    name: 'existing-building',
    description: 'What still binds after a conversion, change of use or major renovation.',
    body: '# The regime first, then the requirement',
    metadata: { catalog: 'curated' },
    enabled: false,
    categoryId: 'cat-processes',
  },
]

if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') {
  const w = window as unknown as { __skillsPanelShim?: boolean }
  if (!w.__skillsPanelShim) {
    w.__skillsPanelShim = true
    const categories: SkillCategoryListItem[] = [...CATEGORIES]

    const parseJsonBody = (body: BodyInit | null | undefined): { name?: unknown } => {
      if (typeof body !== 'string') return {}
      try {
        return JSON.parse(body) as { name?: unknown }
      } catch {
        return {}
      }
    }
    const real = window.fetch.bind(window)
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url === '/api/skills' || url.startsWith('/api/skills?')) {
        return Response.json({ skills: SKILLS, categories })
      }
      if (url === '/api/skill-categories' && method === 'GET') {
        return Response.json({ categories })
      }
      if (url === '/api/skill-categories' && method === 'POST') {
        const body = parseJsonBody(init?.body)
        const created = {
          id: `cat-dev-${Date.now()}`,
          name: typeof body?.name === 'string' && body.name.trim() ? body.name.trim() : 'Neue Kategorie',
          description: null,
          slug: null,
          sortOrder: 0,
          scope: 'org' as const,
        }
        categories.push(created)
        return Response.json({ category: created }, { status: 201 })
      }
      const match = /^\/api\/skill-categories\/([^/]+)$/.exec(new URL(url, location.origin).pathname)
      if (match && (method === 'PATCH' || method === 'DELETE')) {
        const index = categories.findIndex((category) => category.id === match[1])
        if (index === -1) return Response.json({ error: 'not found' }, { status: 404 })
        if (method === 'DELETE') {
          categories.splice(index, 1)
          return Response.json({ deleted: true })
        }
        const body = parseJsonBody(init?.body)
        if (typeof body?.name === 'string' && body.name.trim()) {
          categories[index] = { ...categories[index], name: body.name.trim() }
        }
        return Response.json({ category: categories[index] })
      }
      if (url.startsWith('/api/skills/curated/')) {
        return Response.json({ skill: null })
      }
      return real(input, init)
    }
  }
}

export default function SkillsDevPage(): JSX.Element {
  return (
    <I18nProvider initialLocale="de" fixedLocale>
      <main className="mx-auto flex max-w-3xl flex-col gap-6 p-8" data-testid="skills-panel-preview">
        <SkillsSection holder="user" canWrite />
        <SkillsSection holder="organization" canWrite />
        <SkillsSection holder="project" projectId="p1" canWrite={false} />
      </main>
    </I18nProvider>
  )
}
