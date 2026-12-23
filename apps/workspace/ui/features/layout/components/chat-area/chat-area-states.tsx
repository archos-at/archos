import { type CSSProperties, type FC, type ReactNode, useSyncExternalStore } from 'react'
import { OFFICE_TIME_ZONE } from '@/lib/format'
import { useChatArrival } from '../../hooks/use-thread-phase'
import { ShimmerText } from '@/components/ui/shimmer-text'
import { HatGlasses, Lock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useChatStore } from '@/features/chat/store'
import { useTemporarySwitch } from '@/features/chat/conversation-privacy'
import { useElapsedSeconds, formatElapsed } from '@/features/chat'
import { cn } from '@/lib/utils'
import { THREAD_COLUMN, THREAD_GUTTER } from '@/components/ui/thread-column'
import { useAuth } from '@/adapters/auth'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { presenceCopy } from '@/i18n/namespaces/presence'
import { useSignInLink } from '@/shared/hooks/use-sign-in-link'
import { researchCopy } from '@/i18n/namespaces/research'
import { WELCOME_FLOOR, WELCOME_REST } from '../../hooks/use-composer-metrics'
import { TOOLBAR_CLEAR_PADDING } from '../../lib/toolbar-clearance'
import { SetupResumeCard } from '@/components/shell/setup-entries'
import { LIST_END } from './chat-area-helpers'

export const UnreadDivider: FC<{ label: string }> = ({ label }) => (
  <div
    className="flex items-center gap-3"
    role="separator"
    aria-label={label}
    data-testid="unread-divider"
  >
    <span className="bg-border h-px flex-1" aria-hidden="true" />
    <SectionLabel>{label}</SectionLabel>
    <span className="bg-border h-px flex-1" aria-hidden="true" />
  </div>
)

export const TurnInFlightBanner: FC<{ label: string }> = ({ label }) => (
  <div
    className="bg-card flex min-h-9 w-fit items-center gap-2 rounded-surface px-3.5 py-2 shadow-xs"
    role="status"
    data-testid="turn-in-flight"
  >
    <ShimmerText className="text-xs font-medium">{label}</ShimmerText>
  </div>
)

export const TypingIndicator: FC<{ arrives?: boolean }> = ({ arrives = true }) => {
  const t = useTranslations(researchCopy)
  const label = t('chatArea.status.thinking')
  const elapsed = useElapsedSeconds(true)
  return (
    <div
      className={cn(
        'bg-muted flex min-h-9 w-fit items-center gap-2 rounded-bubble px-3.5 py-2.5',
        arrives && 'animate-in fade-in-0 duration-base ease-out motion-reduce:animate-none'
      )}
      role="status"
      aria-label={label}
    >
      <span className="flex items-center gap-1 motion-reduce:hidden" aria-hidden="true">
        {/* CSS, not a JS loop: transform and opacity run on the compositor,
            so the dots cost the main thread nothing while a phone waits. */}
        <span className="animate-typing-dot bg-muted-foreground/70 size-1.5 rounded-full" />
        <span className="animate-typing-dot bg-muted-foreground/70 size-1.5 rounded-full" />
        <span className="animate-typing-dot bg-muted-foreground/70 size-1.5 rounded-full" />
      </span>
      <span
        className="text-muted-foreground hidden text-xs motion-reduce:inline"
        aria-hidden="true"
      >
        …
      </span>
      {/* Always word the wait (shimmering), and surface elapsed seconds once
          past a couple of seconds so a slow first token never feels stalled. */}
      <ShimmerText className="text-xs font-medium">{label}</ShimmerText>
      {/* aria-hidden: inside a status region, a figure that changes every
          second was re-announced every second. */}
      {elapsed > 2 && (
        <span className="text-muted-foreground text-xs tabular-nums" aria-hidden="true">
          {formatElapsed(elapsed)}
        </span>
      )}
    </div>
  )
}

export const MessageListSkeleton: FC = () => {
  const t = useTranslations(researchCopy)
  return (
    <div
      className={cn(
        THREAD_COLUMN,
        THREAD_GUTTER,
        'flex flex-col gap-4',
        TOOLBAR_CLEAR_PADDING
      )}
      style={{ paddingBottom: LIST_END }}
      role="status"
      aria-label={t('chatArea.loading')}
      aria-busy="true"
    >
      {/* user bubble (right) */}
      <div className="flex justify-end">
        <Skeleton className="h-10 w-1/2 rounded-control" />
      </div>
      {/* assistant answer card (left): a tab-width bar and a footer line around
          the body, mirroring the answer card's shape rather than a bare slab */}
      <div className="flex justify-start">
        <div className="flex w-4/5 flex-col gap-2">
          <Skeleton className="h-4 w-20 rounded-control" />
          <Skeleton className="h-24 w-full rounded-control" />
          <Skeleton className="h-3 w-1/3 rounded-control" />
        </div>
      </div>
      {/* user bubble (right) */}
      <div className="flex justify-end">
        <Skeleton className="h-10 w-1/3 rounded-control" />
      </div>
    </div>
  )
}

interface WelcomeStateProps {
  isAuthenticated?: boolean
  onSignIn?: () => void
}

const greetingKeyForHour = (hour: number): 'morning' | 'afternoon' | 'evening' => {
  if (hour < 12) return 'morning'
  if (hour < 17) return 'afternoon'
  return 'evening'
}

const officeHour = (): number =>
  Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: OFFICE_TIME_ZONE }).format(new Date()))
const localHour = (): number => new Date().getHours()
const neverChanges = (): (() => void) => () => undefined

export const useGreetingHour = (): number => useSyncExternalStore(neverChanges, localHour, officeHour)

export const WelcomeState: FC<WelcomeStateProps> = ({
  isAuthenticated = false,
  onSignIn,
}) => {
  const t = useTranslations(researchCopy)
  const tChat = useTranslations(chatCopy)
  const tPresence = useTranslations(presenceCopy)
  const { user, isLoading, absence } = useAuth()
  const conversationId = useChatStore((s) => s.currentConversation?.id)
  const projectId = useChatStore((s) => s.projectId)
  const temporary = useTemporarySwitch(conversationId).pressed
  const { greetingName, standing } = useChatArrival()
  const hour = useGreetingHour()
  const { inside, ...signInLink } = useSignInLink()

  if (!isAuthenticated && !isLoading) {
    return (
      <div
        className="flex flex-1 items-end justify-center px-4 pt-20 sm:pt-16"
        style={{ paddingBottom: WELCOME_REST }}
      >
        <div className="flex w-full max-w-md flex-col items-center gap-4 text-center">
          <div className="bg-muted text-brand flex size-12 items-center justify-center rounded-surface border">
            <Lock className="size-5" aria-hidden="true" />
          </div>
          {absence === 'without-organization' ? (
            <>
              <h1 className="text-xl font-medium">{t('chatArea.loggedOutTitle')}</h1>
              <p className="text-muted-foreground text-sm">{t('chatArea.loggedOutBody')}</p>
              <Button onClick={onSignIn} aria-label={t('chatArea.signInSso')}>
                {t('chatArea.signInSso')}
              </Button>
            </>
          ) : (
            <>
              <h1 className="text-xl font-medium">{tPresence('signedOut.title')}</h1>
              <p className="text-muted-foreground text-sm">{tPresence(inside ? 'signedOut.descriptionInside' : 'signedOut.description')}</p>
              <Button asChild data-attr="signed-out-sign-in-open">
                <a {...signInLink}>
                  {tPresence('signedOut.signIn')}
                </a>
              </Button>
            </>
          )}
        </div>
      </div>
    )
  }

  const greeting = tChat(`greeting.${greetingKeyForHour(hour)}`)
  const nameKnown = !isLoading || greetingName !== undefined
  const firstName = (user?.name ?? greetingName)?.trim().split(/\s+/)[0]
  const heading = firstName ? tChat('greeting.withName', { greeting, name: firstName }) : greeting

  return (
    <div
      className="flex flex-1 flex-col items-center justify-end px-6 pt-16 pb-(--welcome-floor) md:pb-(--welcome-rest)"
      style={{ '--welcome-floor': WELCOME_FLOOR, '--welcome-rest': WELCOME_REST } as CSSProperties}
    >
      {/* Hero greeting — the one larger moment in the app, and the only place
          the ramp's 23px step is used (design language, "Type ramp"). The
          project-grounded starters live in their own plan (categorized,
          backend-driven) — until they land, the canvas stays quiet rather
          than showing static examples. */}
      <div className="relative grid w-full max-w-md items-end justify-items-center" data-temporary={temporary || undefined}>
        <WelcomeFace shown={!temporary} testId="new-chat-greeting">
          <h1 className={cn('text-foreground text-center text-[23px] font-medium', !nameKnown && 'invisible')}>{heading}</h1>
          <p className="text-muted-foreground mt-2 flex items-center gap-1.5 text-center text-sm" data-testid="new-chat-only-you">
            <Lock className="size-3.5 shrink-0" aria-hidden="true" />
            {tChat('privacy.newChat')}
          </p>
        </WelcomeFace>
        <WelcomeFace shown={temporary} testId="new-chat-temporary">
          <HatGlasses className="text-foreground mb-3 size-7" aria-hidden="true" />
          <h1 className="text-foreground text-center text-[23px] font-medium">{tChat('temporary.welcomeTitle')}</h1>
          <p className="text-muted-foreground mt-2 text-center text-sm text-balance">{tChat('temporary.welcomeBody')}</p>
        </WelcomeFace>
      </div>

      {!inside && <SetupResumeCard projectId={projectId} />}
      {standing && <div className="mt-6 min-h-11 w-full md:hidden [[data-keyboard=up]_&]:hidden">{standing}</div>}
      <div
        aria-hidden
        className="min-h-0 w-full flex-1 md:hidden"
        style={{ maxHeight: `calc(${WELCOME_REST} - ${WELCOME_FLOOR})` }}
      />
    </div>
  )
}

const WelcomeFace: FC<{ shown: boolean; testId: string; children: ReactNode }> = ({ shown, testId, children }) => (
  <div
    data-testid={testId}
    aria-hidden={shown ? undefined : true}
    inert={!shown}
    className={cn(
      'col-start-1 row-start-1 flex w-full flex-col items-center transition-opacity duration-quick ease-out motion-reduce:transition-none',
      shown ? 'opacity-100' : 'pointer-events-none absolute bottom-0 opacity-0'
    )}
  >
    {children}
  </div>
)
