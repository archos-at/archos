import { Suspense, type JSX } from 'react'
import { notFound } from 'next/navigation'
import { CadPalettePreview } from './preview'

export default function CadPaletteDevPage(): JSX.Element {
  if (process.env.NODE_ENV !== 'development') notFound()
  return (
    <Suspense fallback={null}>
      <CadPalettePreview />
    </Suspense>
  )
}
