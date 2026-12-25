'use client'

import { FIXTURE_NOW } from '../inbound-mail/fixture-base'
import type { JSX } from 'react'
import { notFound } from 'next/navigation'
import type { FolderBinListing } from '@/adapters/api/folder-bin-client'
import { SourceDeletedNote } from '@/components/projects/source-deleted-note'
import { ProjectSectionFrame } from '@/components/shell/project-section-frame'
import { primeInboundMailWaiting } from '@/hooks/use-inbound-mail-waiting'
import { FolderBinDialog } from '@/features/documents/components/folder-bin-dialog'
import { DeletedFolderContentCard } from '@/features/organization/components/deleted-folder-content-card'

const PROJECT = 'dev-project'
const BIN_DAYS = 14
const daysAgo = (days: number): string => new Date(FIXTURE_NOW - days * 86_400_000).toISOString()

const LISTING: FolderBinListing = {
  canPurge: true,
  purgeable: 3,
  nextCursor: null,
  entries: [
    {
      folderId: 'f-grundriss',
      name: 'Grundriss EG Index C.pdf',
      path: 'Pläne/Grundriss EG Index C.pdf',
      deletedAt: daysAgo(1),
      deletedBy: { userId: 'user_gf', name: 'Gerda Fischer' },
      purgeAfter: daysAgo(1 - BIN_DAYS),
      status: 'pending',
      documents: 1,
      folders: 1,
      canRestore: true,
      document: { id: 'd-grundriss', name: 'Grundriss EG Index C.pdf', isPage: false },
      subpages: 0,
    },
    {
      folderId: 'f-vertraege',
      name: 'Verträge',
      path: 'Verwaltung/Verträge',
      deletedAt: daysAgo(3),
      deletedBy: { userId: 'user_gf', name: 'Gerda Fischer' },
      purgeAfter: daysAgo(3 - BIN_DAYS),
      status: 'pending',
      documents: 14,
      folders: 2,
      canRestore: true,
      document: null,
      subpages: 0,
    },
    {
      folderId: 'f-alt',
      name: 'Alt',
      path: 'Pläne/Alt',
      deletedAt: daysAgo(2),
      deletedBy: { userId: 'user_pl', name: 'Paul Lechner' },
      purgeAfter: daysAgo(2 - BIN_DAYS),
      status: 'pending',
      documents: 3,
      folders: 1,
      canRestore: true,
      document: null,
      subpages: 0,
    },
    {
      folderId: 'f-honorare',
      name: 'Honorare',
      path: 'Honorare',
      deletedAt: daysAgo(7),
      deletedBy: { userId: null, name: null },
      purgeAfter: daysAgo(7 - BIN_DAYS),
      status: 'pending',
      documents: 6,
      folders: 0,
      canRestore: false,
      restoreBlocked: 'folder_read_only',
      document: null,
      subpages: 0,
    },
    {
      folderId: 'f-statik',
      name: 'Statik-Vorabzug',
      path: 'Statik/Statik-Vorabzug',
      deletedAt: daysAgo(13),
      deletedBy: { userId: 'user_st', name: 'Sabine Thaler' },
      purgeAfter: daysAgo(13 - BIN_DAYS),
      status: 'purging',
      documents: 21,
      folders: 4,
      canRestore: false,
      document: null,
      subpages: 0,
    },
  ],
}

const COUNTS = { documents: 14, folders: 3, memoryNotes: 0, answers: 0, conversations: 2, reports: 0, tracesErased: 0 }

const state = { entries: LISTING.entries.map((entry) => ({ ...entry })), policy: 'unchanged' }

if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') {
  const w = window as unknown as { __folderBinShim?: boolean }
  if (!w.__folderBinShim) {
    w.__folderBinShim = true
    const real = window.fetch.bind(window)
    const pause = () => new Promise((resolve) => window.setTimeout(resolve, 350))
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url.split("?")[0] === `/api/projects/${PROJECT}/bin`) return Response.json({ ...LISTING, entries: state.entries })
      const restore = /\/bin\/([^/]+)\/restore$/.exec(url)
      if (restore) {
        await pause()
        const folderId = decodeURIComponent(restore[1])
        state.entries = state.entries.filter((entry) => entry.folderId !== folderId)
        const restoredTo = folderId === 'f-alt' ? 'root' : 'original'
        return Response.json({ restoredTo, folders: 1, documents: 3 })
      }
      const held = Response.json(
        { error: 'This item is under a legal hold and cannot be deleted.', code: 'CONFLICT', details: { reason: 'legal_hold' } },
        { status: 409 }
      )
      const purge = /\/bin\/([^/]+)$/.exec(url)
      if (purge && init?.method === 'DELETE') {
        await pause()
        if (purge[1] === 'f-honorare') return held
        state.entries = state.entries.filter((entry) => entry.folderId !== decodeURIComponent(purge[1]))
        return Response.json({ status: 'purged', counts: COUNTS })
      }
      if (url === '/api/organization/deleted-folder-content') {
        if (init?.method === 'PUT') {
          await pause()
          state.policy = (JSON.parse(String(init.body)) as { policy: string }).policy
        }
        return Response.json({ policy: state.policy })
      }
      return real(input, init)
    }
  }
}

primeInboundMailWaiting(PROJECT, { count: 3, more: false })

export default function BinDevPage(): JSX.Element {
  if (process.env.NODE_ENV !== 'development') {
    notFound()
  }
  return (
    <main className="flex flex-col gap-10 pb-12" data-testid="bin-preview">
      {/* Over the Ablage, as its bin glyph opens it (`?bin=1`): a window, not a tab. */}
      <div className="h-dvh">
        <ProjectSectionFrame projectId={PROJECT} projectName="Wohnhaus Lend" pathname={`/app/projects/${PROJECT}/files`} inboundMail>
          <div className="h-full" />
        </ProjectSectionFrame>
        <FolderBinDialog shelf={{ kind: 'project', projectId: PROJECT }} open onOpenChange={() => {}} />
      </div>
      <section className="flex flex-col gap-3 px-4 sm:px-6">
        <h2 className="text-sm font-semibold">Organisation → Sensible Daten → „Inhalte aus gelöschten Ordnern“</h2>
        <DeletedFolderContentCard canEdit />
      </section>
      <section className="flex flex-col gap-2 px-4 sm:px-6">
        <h2 className="text-sm font-semibold">„Quelle gelöscht am …“ unter abgeleiteten Inhalten</h2>
        <p className="text-sm">Laut Werkvertrag ist die Abnahme bis 30. November vorgesehen. [1]</p>
        <SourceDeletedNote at={daysAgo(3 - BIN_DAYS)} />
        <p className="mt-3 text-sm">Notiz: Honorarzone III vereinbart.</p>
        <SourceDeletedNote at={daysAgo(3 - BIN_DAYS)} />
      </section>
    </main>
  )
}
