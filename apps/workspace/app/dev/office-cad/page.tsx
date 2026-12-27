import { Suspense, type JSX } from 'react'
import { notFound } from 'next/navigation'
import { OfficeCadPreview } from './preview'

export default function OfficeCadDevPage(): JSX.Element {
  if (process.env.NODE_ENV !== 'development') notFound()
  return (
    <Suspense fallback={null}>
      <OfficeCadPreview />
    </Suspense>
  )
}
