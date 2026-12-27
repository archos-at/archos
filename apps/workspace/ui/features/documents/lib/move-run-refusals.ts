import type { useTranslations } from '@/i18n'
import type { MoveRefusal } from '@/lib/projects/document-move-runs/types'

type Translate = ReturnType<typeof useTranslations>

export function moveRefusalCopy(refused: readonly MoveRefusal[], mixed: boolean, t: Translate): string[] {
  const count = (test: (refusal: MoveRefusal) => boolean) => refused.filter(test).length
  const intoItself = count((refusal) => refusal.reason === 'into_itself')
  const nameTaken = count((refusal) => refusal.reason === 'name_taken')
  const ifc = count((refusal) => refusal.reason === 'ifc_restricted')
  const readOnly = count((refusal) => refusal.reason === 'forbidden')
  const gone = count((refusal) => refusal.reason === 'gone')
  const other = refused.length - intoItself - nameTaken - ifc - readOnly - gone
  const noun = mixed ? 'selection.mixed' : 'selection'
  const messages: string[] = []
  if (intoItself > 0) messages.push(t('selection.moveRefusedIntoItself'))
  if (nameTaken > 0) messages.push(t('selection.moveRefusedNameTaken', { count: nameTaken }))
  if (ifc > 0) messages.push(t('folders.access.ifcRefused'))
  if (readOnly > 0) messages.push(t(`${noun}.moveFailedReadOnly`, { count: readOnly }))
  if (gone > 0) messages.push(t(`${noun}.moveFailedGone`, { count: gone }))
  if (other > 0) messages.push(t(`${noun}.moveFailed`, { count: other }))
  return messages
}
