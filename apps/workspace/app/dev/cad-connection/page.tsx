import { Suspense, type JSX } from 'react'
import { notFound } from 'next/navigation'
import { CadConnectionPreview } from './preview'

export default function CadConnectionDevPage(): JSX.Element {
  if (process.env.NODE_ENV !== 'development') notFound()
  return (
    <Suspense fallback={null}>
      <CadConnectionPreview />
    </Suspense>
  )
}
