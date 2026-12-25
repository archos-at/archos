'use client'

import { useMemo, useState, type FC } from 'react'
import { Globe } from 'lucide-react'
import { AnimatePresence, motion, motionMove, useMotionToken } from '@/components/motion'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import { answerDocuments, citationNumbers, type CitedDocument } from '../lib/citations'
import { CardShelf } from './card-shelf'
import { SourceCard } from './SourceCard'

const STEP_SECONDS = 0.05

const firstNumber = (document: CitedDocument): number => citationNumbers(document)[0] ?? Infinity

/** What an answer stands on, in the order of its numbers. Nothing when its own cards already name every document. */
export function evidenceOf(documents: CitedDocument[]): CitedDocument[] {
  const evidence = answerDocuments(documents)
  if (evidence.every(({ isNamedByCard }) => isNamedByCard)) return []
  return [...evidence].sort((a, b) => firstNumber(a) - firstNumber(b))
}

/** The documents an answer stands on, as cards at its foot that light up with their numbers in the text. */
export const AnswerSourcesRow: FC<{ documents: CitedDocument[]; anchorPrefix?: string; className?: string; arrives?: boolean }> = ({
  documents,
  anchorPrefix = '',
  className,
  arrives = false,
}) => {
  const t = useTranslations(chatCopy)
  const evidence = useMemo(() => evidenceOf(documents), [documents])
  const move = useMotionToken(motionMove)
  if (evidence.length === 0) return null
  return (
    <div className={className} data-testid="answer-sources">
      <CardShelf label={t('answerSources.ariaLabel')} count={evidence.length} previousLabel={t('sourceTray.previous')} nextLabel={t('sourceTray.next')}>
        <AnimatePresence initial={arrives}>
          {evidence.map((doc, index) => (
            <motion.li
              key={doc.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ ...move, delay: move.duration === 0 ? 0 : index * STEP_SECONDS }}
              className="w-37 shrink-0 snap-start"
            >
              <SourceCard document={doc} anchorPrefix={anchorPrefix} numbered />
            </motion.li>
          ))}
        </AnimatePresence>
      </CardShelf>
    </div>
  )
}

/** Says that a substantive answer rests on no source of its own. */
export const NoAnswerSourcesNote: FC<{
  documents: CitedDocument[]
  routingDecision?: 'meta' | 'shallow' | 'deep' | 'error'
  isStreaming?: boolean
}> = ({ documents, routingDecision, isStreaming = false }) => {
  const t = useTranslations(chatCopy)
  const [arrivesLive] = useState(isStreaming)
  if (answerDocuments(documents).length > 0 || routingDecision === 'meta' || routingDecision === 'error') return null
  if (isStreaming) return <div className="min-h-6" aria-hidden="true" />
  return (
    <div
      className={cn('flex min-h-6 flex-wrap items-center gap-1.5', arrivesLive && 'animate-in fade-in-0 duration-base ease-entrance motion-reduce:animate-none')}
      role="note"
      aria-label={t('answerSources.gapAria')}
    >
      <span className="border-source-auto/40 bg-source-auto-tint text-source-auto-text inline-flex items-center gap-1.5 rounded-control border px-2 py-0.5 text-xs font-medium">
        <Globe className="size-3 shrink-0" aria-hidden="true" />
        <span className="phone:hidden">{t('answerSources.gapLabel')}</span>
        <span className="phone:inline hidden">{t('answerSources.gapLabelShort')}</span>
      </span>
    </div>
  )
}
