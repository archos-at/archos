'use client'

import type { JSX } from 'react'
import { PersonInks } from '@/components/ui/person-inks'
import { DocumentView } from '@/features/documents/components/document-view/document-view'
import { FILE, INKS } from '../annotations/fixtures'
import { installTapeShim } from '../drawing-tape/shim'

installTapeShim(null)

export default function SheetReviewPreview(): JSX.Element {
  return (
    <main className="bg-muted/40 flex min-h-dvh items-center justify-center">
      <PersonInks inks={INKS} />
      <div className="bg-popover text-popover-foreground h-[85dvh] w-[min(1100px,calc(100%-2rem))] overflow-hidden rounded-2xl border shadow-lg phone:fixed phone:inset-0 phone:h-dvh phone:w-full phone:rounded-none phone:border-0">
        <DocumentView
          placement="page"
          file={FILE}
          projectId="proj-demo"
          projectName="Wohnbau Nord — Linz"
          canManage
          canCollaborate
          viewerUserId="u-1"
          onClose={() => {}}
        />
      </div>
    </main>
  )
}
