'use client'

import dynamic from 'next/dynamic'
import { PageOutline, PageSheet } from './components/page-sheet'

export const loadPageDocument = (): Promise<unknown> => import('./components/page-document')

export const LazyPageDocument = dynamic(() => import('./components/page-document').then((module) => module.PageDocument), {
  ssr: false,
  loading: () => (
    <PageSheet>
      <PageOutline />
    </PageSheet>
  ),
})
