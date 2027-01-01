import { SheetDrawing } from '@/components/brand/sheet-drawing'
import { FirstSteps } from '@/features/onboarding/components/first-steps'
import { NewcomerStart } from '@/features/onboarding/components/newcomer-start'
import type { JSX } from 'react'

const PROJECTS = [
  { id: 'seestadt', name: 'Wohnbau Seestadt D12' },
  { id: 'lacknergasse', name: 'Aufstockung Lacknergasse' },
]

const drawings = {
  project: <SheetDrawing kind="project" />,
  documents: <SheetDrawing kind="documents" />,
  question: <SheetDrawing kind="question" />,
}

export default function FirstDayPreview(): JSX.Element {
  return (
    <main className="grid min-h-dvh content-center gap-16 px-4 py-10">
      <FirstSteps canCreate canInvite addedBy={null} drawings={drawings} />
      <FirstSteps canCreate={false} canInvite={false} addedBy={['Anna Erste']} drawings={drawings} />
      <NewcomerStart projects={PROJECTS} drawings={PROJECTS.map(({ id }) => <SheetDrawing key={id} kind="project" />)} />
    </main>
  )
}
