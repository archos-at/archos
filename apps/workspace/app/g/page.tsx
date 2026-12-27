import { type ReactNode } from 'react'
import { type Metadata } from 'next'
import { GuestReviewPage } from '@/features/documents/components/review/guests/guest-review-page'

export const metadata: Metadata = { title: 'Review', referrer: 'no-referrer' }

interface GuestPageProps {
  searchParams: Promise<{ link?: string | string[] }>
}

/** Where a guest link lands once its token has started a session (ADR-0214). The token never reaches this page. */
const GuestPage = async ({ searchParams }: GuestPageProps): Promise<ReactNode> => {
  const { link } = await searchParams
  return <GuestReviewPage refused={link === 'closed'} />
}

export default GuestPage
