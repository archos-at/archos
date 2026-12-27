import { Suspense, type JSX } from 'react'
import { notFound } from 'next/navigation'
import { CadChangePreview } from './preview'

export default function CadChangeDevPage(): JSX.Element {
  if (process.env.NODE_ENV !== 'development') notFound()
  return (
    <Suspense fallback={null}>
      <CadChangePreview />
    </Suspense>
  )
}
