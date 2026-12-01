'use client'

import type { JSX } from 'react'
import { I18nProvider } from '@/i18n'
import { PlatformSkillPage } from '@/app/app/(shell)/platform/skills/platform-skill-page'

const SKILL_MD = `---
name: fire-compartment-check
description: Checks a floor plan's fire compartments against the sizes and exits the project's building code sets. Use when a person asks whether a compartment is too large or an exit too far.
license: Apache-2.0
---

# Fire compartment check

1. Read the compartments from the plan or the model.
2. Look up the limits in [the limits table](references/limits.md).
3. Run \`scripts/measure.js\` on the outlines to get each area and the longest escape route.
4. List every compartment that exceeds a limit, with the clause it rests on.
`

const SKILL = {
  id: 'ps-dev-1',
  name: 'fire-compartment-check',
  description: 'Checks a floor plan’s fire compartments.',
  body: 'Read the compartments.',
  metadata: {},
  published: true,
  delivery: 'offer' as 'offer' | 'always',
  revision: 'rev-1',
  categoryId: 'cat-fire',
  createdAt: '2026-11-20T09:00:00Z',
  updatedAt: '2026-11-28T09:00:00Z',
  files: [
    { path: 'SKILL.md', size: SKILL_MD.length, sha256: 'a', isText: true, text: SKILL_MD },
    {
      path: 'references/limits.md',
      size: 120,
      sha256: 'b',
      isText: true,
      text: '| Use | Largest compartment | Longest escape route |\n|---|---|---|\n| Office | 1600 m² | 40 m |\n',
    },
    {
      path: 'scripts/measure.js',
      size: 90,
      sha256: 'c',
      isText: true,
      text: 'export function area(points) {\n  return points.reduce((sum, [x, y], i) => sum + x * points[(i + 1) % points.length][1] - y * points[(i + 1) % points.length][0], 0) / 2\n}\n',
    },
    { path: 'assets/legend.png', size: 18432, sha256: 'd', isText: false, base64: 'iVBORw0KGgo=' },
    { path: 'LICENSE.txt', size: 40, sha256: 'e', isText: true, text: 'Apache License, Version 2.0\n' },
  ],
}

if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') {
  const w = window as unknown as { __platformSkillFolderShim?: boolean }
  if (!w.__platformSkillFolderShim) {
    w.__platformSkillFolderShim = true
    const real = window.fetch.bind(window)
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url === '/api/platform/skill-categories') {
        return Response.json({
          categories: [{ id: 'cat-fire', name: 'Fire safety', description: null, slug: 'fire', sortOrder: 0, scope: 'platform' }],
        })
      }
      if (url === `/api/platform/skills/${SKILL.id}` && method === 'GET') return Response.json({ skill: SKILL })
      if (url === `/api/platform/skills/${SKILL.id}` && method === 'PATCH') {
        const patch = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Partial<typeof SKILL>
        if (patch.delivery === 'offer' || patch.delivery === 'always') SKILL.delivery = patch.delivery
        if (typeof patch.published === 'boolean') SKILL.published = patch.published
        if (typeof patch.categoryId === 'string') SKILL.categoryId = patch.categoryId
        return Response.json({ skill: SKILL })
      }
      if (url === `/api/platform/skills/${SKILL.id}/files`) {
        return Response.json(
          {
            error: 'The skill folder is not valid',
            code: 'UNPROCESSABLE',
            details: {
              problems: [{ path: 'references/limits.md', message: 'Link it from SKILL.md (`references/limits.md`).' }],
            },
          },
          { status: 422 }
        )
      }
      return real(input, init)
    }
  }
}

export default function PlatformSkillFolderDevPage(): JSX.Element {
  return (
    <I18nProvider initialLocale="de" fixedLocale>
      <main className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-8 md:px-8" data-testid="platform-skill-folder-preview">
        <PlatformSkillPage skillId={SKILL.id} />
      </main>
    </I18nProvider>
  )
}
