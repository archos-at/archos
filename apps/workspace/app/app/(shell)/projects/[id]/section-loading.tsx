'use client'

import { useSyncExternalStore, type CSSProperties, type JSX, type ReactNode } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { ProjectSectionActions, useSectionBackSlot } from '@/components/shell/project-section-frame'
import { SECTION_CONTENT_WIDTH, SECTION_HEADER_CLASS } from '@/components/shell/section-layout'
import { Skeleton } from '@/components/ui/skeleton'
import { CHAT_COLUMN_FULL_HEIGHT, THREAD_COLUMN, THREAD_GUTTER } from '@/components/ui/thread-column'
import { resumeCookieNames } from '@/features/chat/lib/resume-cookie'
import { PHONE_STANDING_ROOM, RESTING_COMPOSER_TOP, WELCOME_REST } from '@/features/layout/hooks/use-composer-metrics'
import { IntakeSkeleton } from '@/features/projects/components/project-intake-frame'
import { AutomationPlaces } from '@/features/tasks/components/automation-places'
import { SuggestionsSkeleton } from '@/features/tasks/components/suggestions'
import { TaskBoardSkeleton } from '@/features/tasks/components/task-board'
import { arrivalResumes, chatResumeCookie } from '@/lib/conversations/chat-resume-cookie'
import { cn } from '@/lib/utils'
import { HeadTitleSkeleton, ShelfHeadSkeleton } from '../../shelf-head-skeleton'
import { ShelfListingSkeleton } from '../../shelf-listing-skeleton'

/** The shape of the section on its way. Under the project's frame the title already stands, so only the content waits. */
export function SectionLoading(): JSX.Element {
  const [, , , projectId = '', section = '', place] = usePathname()?.split('/') ?? []
  const framed = useSectionBackSlot()
  if (section === 'intake') return <IntakeSkeleton isEdit={false} checksBeforeSaving={false} />
  if (section === 'chat') return <ChatSkeleton />
  return (
    <div className="@container/section flex w-full flex-col" aria-busy="true" data-testid="section-loading">
      {!framed && section !== 'setup' && <HeadSkeleton section={section} />}
      {section === 'automation' && !place ? (
        <AutomationSkeleton projectId={projectId} framed={framed} />
      ) : (
        <ContentSkeleton section={section} />
      )}
    </div>
  )
}

const neverChanges = (): (() => void) => () => undefined

function useOpensEmptyChat(): boolean {
  const projectId = usePathname()?.split('/')[3] ?? ''
  const search = useSearchParams()
  const resumeCookie = useSyncExternalStore(
    neverChanges,
    () => resumeCookieNames(document.cookie).includes(chatResumeCookie(projectId) ?? ''),
    () => false
  )
  return !arrivalResumes({ session: search?.get('session'), new: search?.get('new') }, resumeCookie)
}

export function ChatSkeleton({ children }: { children?: ReactNode }): JSX.Element {
  const empty = useOpensEmptyChat()
  return (
    <div
      className={cn(CHAT_COLUMN_FULL_HEIGHT, 'bg-background relative flex h-full min-h-0 flex-1 flex-col justify-end')}
      style={{ '--welcome-rest': WELCOME_REST, '--composer-top': RESTING_COMPOSER_TOP } as CSSProperties}
      aria-busy="true"
      data-slot="chat-loading"
    >
      {children}
      {empty && (
        <div className="bottom-(--welcome-rest) absolute inset-x-0 flex flex-col items-center px-6" data-testid="chat-loading-greeting">
          <Skeleton className="h-7 w-56" />
          <Skeleton className="mt-3 h-4 w-40" />
          <div className={PHONE_STANDING_ROOM} data-testid="chat-loading-standing-room" />
        </div>
      )}
      <div
        className={cn(THREAD_COLUMN, THREAD_GUTTER, 'pb-9 pt-3 sm:pb-16 sm:pt-4', empty && 'md:top-(--composer-top) md:absolute md:inset-x-0')}
        data-testid="chat-loading-composer"
      >
        <Skeleton className={cn('h-26 w-full rounded-xl', empty ? 'phone:h-27' : 'phone:h-13')} />
      </div>
    </div>
  )
}

const TOOL_ROW_HELD = <Skeleton className="phone:h-11 phone:max-w-none h-8 w-full max-w-xl" data-testid="shelf-tools-loading" />

/** One of the Ablage's places on its way: the files themselves as the shelf draws them, the other places as rows. */
export function AblagePlaceSkeleton(): JSX.Element {
  const place = usePathname()?.split('/')[5]
  if (place) {
    return (
      <div className="listing-container flex flex-col gap-3 px-4 pt-6 md:px-8">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-2/3" />
      </div>
    )
  }
  return (
    <>
      <ProjectSectionActions>{TOOL_ROW_HELD}</ProjectSectionActions>
      <ShelfListingSkeleton />
    </>
  )
}

export function SettingsCardsSkeleton(): JSX.Element {
  return (
    <>
      <Skeleton className="h-40 rounded-xl" />
      <Skeleton className="h-28 rounded-xl" />
    </>
  )
}

const TABBED = new Map([
  ['automation', 'pointer-coarse:min-h-11'],
  ['settings', 'pointer-coarse:min-h-14'],
])

function HeadSkeleton({ section }: { section: string }): JSX.Element {
  if (section === 'files' || section === 'open-points') return <ShelfHeadSkeleton places={section === 'files'} />
  const tabs = TABBED.get(section)
  return (
    <div className={cn(SECTION_HEADER_CLASS, SECTION_CONTENT_WIDTH)} data-testid="section-head-loading">
      <HeadTitleSkeleton subtitle={section === 'knowledge'} />
      {tabs && (
        <div className={cn('-mb-2 mt-6 flex min-h-10 items-center gap-4 max-md:mt-0', tabs)}>
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-4 w-24" />
        </div>
      )}
    </div>
  )
}

function AutomationSkeleton({ projectId, framed }: { projectId: string; framed: boolean }): JSX.Element {
  return (
    <>
      {framed && <AutomationPlaces projectId={projectId} />}
      <TaskBoardSkeleton />
      <SuggestionsSkeleton />
    </>
  )
}

function ContentSkeleton({ section }: { section: string }): JSX.Element {
  if (section === 'files') return <AblagePlaceSkeleton />
  if (section === 'settings') {
    return (
      <div className="listing-container flex flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
        <SettingsCardsSkeleton />
      </div>
    )
  }
  return (
    <div
      className={cn(
        'flex w-full flex-col gap-4 px-4 md:px-8',
        section === 'knowledge' ? 'mx-auto max-w-5xl py-6' : 'listing-container [&>*]:max-w-4xl',
        section === 'open-points' || section === 'topics' ? 'pt-2' : 'pt-6'
      )}
    >
      <Skeleton className="h-28 rounded-lg" />
      <Skeleton className="h-28 rounded-lg" />
      <Skeleton className="h-28 rounded-lg" />
    </div>
  )
}
