'use client'

import { use, useState, type JSX } from 'react'
import { notFound } from 'next/navigation'
import { DocumentView } from '@/features/documents/components/document-view/document-view'
import { PageDocument } from '@/features/documents/pages/components/page-document'
import { PAGE_FIXTURES, fileOf, stubPageRequests, type PageVariant } from './fixtures'

const isVariant = (value: unknown): value is PageVariant => typeof value === 'string' && value in PAGE_FIXTURES

export default function PagesDevPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }): JSX.Element {
  if (process.env.NODE_ENV !== 'development') notFound()
  const { variant: asked, view } = use(searchParams)
  const variant: PageVariant = isVariant(asked) ? asked : 'full'
  const [ready] = useState(() => {
    if (typeof window !== 'undefined') stubPageRequests(variant)
    return true
  })
  if (view === 'document') {
    return (
      <main className="bg-desk h-dvh" data-variant={variant}>
        {ready && <DocumentView placement="page" file={fileOf(PAGE_FIXTURES[variant])} projectId="proj-demo" projectName="Wohnbau Nord" canManage canCollaborate viewerUserId="u-1" onClose={() => undefined} />}
      </main>
    )
  }
  return (
    <main className="bg-desk min-h-dvh px-2 py-6 sm:px-6" data-variant={variant}>
      {ready && <PageDocument documentId={PAGE_FIXTURES[variant].id} openDocument={() => undefined} />}
    </main>
  )
}
