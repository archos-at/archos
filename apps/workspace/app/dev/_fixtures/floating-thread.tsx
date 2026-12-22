'use client'

import type { JSX, ReactNode } from 'react'
import { motion } from '@/components/motion'
import { CHAT_COLUMN_FULL_HEIGHT } from '@/components/ui/thread-column'
import { ChatArea } from '@/features/layout/components'
import { ComposerScrim } from '@/features/layout/components/ComposerScrim'
import { useIsMobileOnceKnown } from '@/hooks/use-is-mobile-once-known'
import { COMPOSER_ON_PHONE_FLOOR, useComposerMetrics } from '@/features/layout/hooks/use-composer-metrics'
import { useArrivalPredicted, useThreadPhase } from '@/features/layout/hooks/use-thread-phase'
import { cn } from '@/lib/utils'

export function FloatingThread({
  composer,
  toolbar,
  ready = true,
  canCollaborate = false,
  className,
}: {
  composer: ReactNode
  toolbar?: ReactNode
  ready?: boolean
  canCollaborate?: boolean
  className?: string
}): JSX.Element {
  const isThreadEmpty = useThreadPhase() === 'empty'
  const phone = useIsMobileOnceKnown()
  const { composerRef, columnVars, composerStyle, composerMotion } = useComposerMetrics(isThreadEmpty, false, {
    predicted: useArrivalPredicted(),
    phone,
  })
  return (
    <div className={cn('relative flex min-h-0 flex-1 flex-col', CHAT_COLUMN_FULL_HEIGHT, COMPOSER_ON_PHONE_FLOOR, className)} style={columnVars} data-testid="chat-column">
      {toolbar}
      {ready && <ChatArea isAuthenticated canCollaborate={canCollaborate} />}
      <ComposerScrim />
      <motion.div ref={composerRef} className="absolute inset-x-0 z-10 flex flex-col" style={composerStyle} {...composerMotion}>
        {ready && composer}
      </motion.div>
    </div>
  )
}
