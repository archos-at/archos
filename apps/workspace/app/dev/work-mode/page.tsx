import { Suspense, type JSX } from 'react'
import { notFound } from 'next/navigation'
import { WorkModePreview } from './preview'

export default function WorkModeDevPage(): JSX.Element {
  if (process.env.NODE_ENV !== 'development') notFound()
  return (
    <Suspense fallback={null}>
      <WorkModePreview />
    </Suspense>
  )
}
