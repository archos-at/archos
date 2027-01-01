'use client'

import { PROFILE_REVIEW } from '@/app/dev/_fixtures/project-setup-profile'
import { READING_READY } from '@/app/dev/_fixtures/project-setup-reading'
import { DoneStep } from '@/features/project-intake/components/done/done-step'
import type { JSX } from 'react'

export default function SetupDonePreview(): JSX.Element {
  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <DoneStep view={PROFILE_REVIEW} projectName="Aufstockung Lacknergasse" starters={READING_READY.start?.starters ?? []} onAsk={() => {}} />
    </main>
  )
}
