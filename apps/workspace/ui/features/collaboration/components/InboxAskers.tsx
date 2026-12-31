'use client'

import type { JSX } from 'react'
import { PresentRows } from '@/components/motion/presence-list'
import { AgentGlyph } from '@/components/ui/agent-glyph'
import { PersonAvatar } from '@/components/ui/avatar-stack'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import type { InboxItemView } from '@/lib/inbox/types'
import { cn } from '@/lib/utils'
import type { InboxAsker } from '../lib/inbox-askers'
import type { PressingMatter } from '../lib/inbox-desk'
import { InboxAskedRow } from './InboxAskedRow'

export interface InboxAskersProps {
  askers: readonly InboxAsker[]
  pressing: readonly PressingMatter[]
  viewerId: string | null
  openId: string | null
  onPick: (item: InboxItemView) => void
}

export function InboxAskers({ askers, pressing, viewerId, openId, onPick }: InboxAskersProps): JSX.Element {
  const t = useTranslations(collaborationCopy)
  /** The headline already says that only the agent waits. */
  const onlyAgent = pressing.length === 0 && askers.length === 1 && askers[0].userId === null
  const nameOf = ({ userId, name }: InboxAsker): string =>
    userId === null ? t('mentions.picker.agentName') : userId === viewerId ? t('inbox.askers.yourself') : (name ?? t('inbox.unknownActor'))
  return (
    <div className="flex flex-col gap-6" data-testid="inbox-askers">
      {pressing.length > 0 && (
        <section aria-labelledby="inbox-pressing" className="flex flex-col gap-1" data-testid="inbox-pressing">
          <h2 id="inbox-pressing" className="flex min-h-8 items-center text-lg font-medium">
            {t('inbox.pressing')}
          </h2>
          <ul className="-mx-3 flex flex-col">
            <PresentRows>
              {pressing.map(({ asker, matter }) => (
                <li key={matter.key}>
                  <InboxAskedRow matter={matter} who={nameOf(asker)} openId={openId} onPick={onPick} />
                </li>
              ))}
            </PresentRows>
          </ul>
        </section>
      )}
      <ul className="flex flex-col gap-6">
        <PresentRows>
          {askers.map((asker) => {
            const name = nameOf(asker)
            const named = !onlyAgent
            return (
              <li key={asker.key} className="flex flex-col gap-1" data-testid="inbox-asker">
                {named && (
                  <div className="flex min-h-8 items-center gap-3">
                    {asker.userId === null ? <AgentGlyph size="lg" tone="outline" /> : <PersonAvatar person={{ userId: asker.userId, name }} />}
                    <h2 className="min-w-0 flex-1 truncate font-medium">{name}</h2>
                  </div>
                )}
                <ul className={cn('-mx-3 flex flex-col', named && 'md:ms-0 md:ps-8')}>
                  <PresentRows>
                    {asker.matters.map((matter) => (
                      <li key={matter.key}>
                        <InboxAskedRow matter={matter} openId={openId} onPick={onPick} />
                      </li>
                    ))}
                  </PresentRows>
                </ul>
              </li>
            )
          })}
        </PresentRows>
      </ul>
    </div>
  )
}
