import dynamic from 'next/dynamic'

export const ModelView = dynamic(
  () => import('@/features/bim/model-view-well').then((module) => module.ModelView),
  { ssr: false }
)

export const IfcFileFacts = dynamic(
  () => import('@/features/bim/components/ifc-file-facts').then((module) => module.IfcFileFacts),
  { ssr: false }
)
