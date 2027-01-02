import type { FC } from 'react'
import { Table2 } from 'lucide-react'
import { TextBlock } from '@/features/a2ui/catalog'
import { useTranslations } from '@/i18n'
import { answerExportCopy } from '@/i18n/namespaces/answer-export'
import type { StoredDrawing } from '@/shared/cards/stored-drawing'
import { cardBodyText } from '../lib/card-text'
import { CardFrame } from './card-kit'

const StoredDrawingTable: FC<{ drawing: StoredDrawing }> = ({ drawing }) => {
  const t = useTranslations(answerExportCopy)
  const name = t(`cardTypes.${drawing.type}`)
  return (
    <CardFrame icon={Table2} eyebrow={name} title={typeof drawing.title === 'string' ? drawing.title : name}>
      <TextBlock text={cardBodyText(drawing, t)} />
    </CardFrame>
  )
}

export default StoredDrawingTable
