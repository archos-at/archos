'use client'

import { useMemo, useState, type FC } from 'react'
import { AnimatePresence, motion, motionMove, useMotionToken } from '@/components/motion'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import type { CitedDocument } from '../lib/citations'
import { CardShelf } from './card-shelf'
import { SourceCard } from './SourceCard'

/** The documents in the order each was first seen, so a card that arrives never pushes one that stands. */
function useArrivalOrder(documents: readonly CitedDocument[]): readonly CitedDocument[] {
  const [seen, setSeen] = useState<readonly string[]>([])
  const fresh = documents.filter(({ id }) => !seen.includes(id)).map(({ id }) => id)
  if (fresh.length > 0) setSeen([...seen, ...fresh])
  return useMemo(() => [...documents].sort((a, b) => seen.indexOf(a.id) - seen.indexOf(b.id)), [documents, seen])
}

/** What ARCHOS is reading for an answer it has not begun to write: each document lies down as it is opened. */
export const SourceTray: FC<{ documents: readonly CitedDocument[]; anchorPrefix: string }> = ({ documents, anchorPrefix }) => {
  const t = useTranslations(chatCopy)
  const arrived = useArrivalOrder(documents)
  const move = useMotionToken(motionMove)
  return (
    <div className="px-2.5 pt-1 pb-2.5" data-testid="source-tray">
      <CardShelf label={t('sourceTray.reading')} count={arrived.length} previousLabel={t('sourceTray.previous')} nextLabel={t('sourceTray.next')}>
        <AnimatePresence>
          {arrived.map((doc) => (
            <motion.li key={doc.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={move} className="w-37 shrink-0 snap-start">
              <SourceCard document={doc} anchorPrefix={anchorPrefix} numbered={false} />
            </motion.li>
          ))}
        </AnimatePresence>
      </CardShelf>
    </div>
  )
}
