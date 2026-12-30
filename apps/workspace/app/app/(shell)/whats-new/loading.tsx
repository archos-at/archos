import type { JSX } from 'react'
import { listReleaseNotes } from '@/lib/release-notes/release-notes'
import { WhatsNewSkeleton } from './whats-new-skeleton'

export default function WhatsNewLoading(): JSX.Element {
  return <WhatsNewSkeleton areas={listReleaseNotes({}).areas.filter((area) => area.count > 0)} />
}
