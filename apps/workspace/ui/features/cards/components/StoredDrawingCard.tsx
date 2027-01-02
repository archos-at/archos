import { lazy, Suspense, type FC } from 'react'
import type { StoredDrawing } from '@/shared/cards/stored-drawing'
import { CardPlaceholder } from './CardPlaceholder'

const StoredDrawingTable = lazy(() => import('./StoredDrawingTable'))

export const StoredDrawingCard: FC<{ drawing: StoredDrawing }> = ({ drawing }) => (
  <Suspense fallback={<CardPlaceholder height={240} />}>
    <StoredDrawingTable drawing={drawing} />
  </Suspense>
)
