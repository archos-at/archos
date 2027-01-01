'use client'

import * as React from 'react'
import { z } from 'zod'
import { useStore } from '@tanstack/react-form'
import { Compass, Lock, LogOut, UserPlus, type LucideIcon } from 'lucide-react'

import { HouseDrawing, type HouseStage } from '@/components/brand/house-drawing'
import { Arrival } from '@/components/motion/height-arrival'
import { useAppForm } from '@/components/form'
import { FadeIn } from '@/components/motion'
import { Logo } from '@/components/brand/logo'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { SectionLabel } from '@/components/ui/section-label'
import { Spinner } from '@/components/ui/spinner'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { onboardingCopy } from '@/i18n/namespaces/onboarding'
import type { JSX } from 'react'
import { cn } from '@/lib/utils'
import { HOME_COUNTRIES, homeCountryInTimeZone, type HomeCountry } from '@/lib/organizations/home-country'

const isHomeCountry = (value: string): value is HomeCountry => (HOME_COUNTRIES as readonly string[]).includes(value)

export interface OrganizationSetupProps {
  email?: string | null
  selfServeDisabled: boolean
  createdName: string | null
  error: string | null
  onCreate: (input: { name: string; homeCountry: HomeCountry }) => Promise<void>
  onSignOut: () => void
}

interface SetupDraft {
  name: string
  homeCountry: string
}

const EMPTY_DRAFT: SetupDraft = { name: '', homeCountry: '' }

/** From here a name is more than its first letters, so the two floors follow each other where the country already stands. */
const NAMED_LENGTH = 4

function stageOf({ name, homeCountry }: SetupDraft, created: boolean): HouseStage {
  if (created) return 'finished'
  const typed = name.trim().length
  if (typed === 0) return 'plot'
  return homeCountry && typed >= NAMED_LENGTH ? 'upperFloor' : 'groundFloor'
}

export function OrganizationSetup({
  email,
  selfServeDisabled,
  createdName,
  error,
  onCreate,
  onSignOut,
}: OrganizationSetupProps): JSX.Element {
  const t = useTranslations(onboardingCopy)
  const tc = useTranslations(commonCopy)
  const [draft, setDraft] = React.useState(EMPTY_DRAFT)
  const drawn = createdName ? { ...draft, name: createdName } : draft

  return (
    <main id="main-content" className="bg-background flex min-h-dvh">
      <div className="flex min-w-0 flex-1 flex-col">
        {/* `min-h-14`, not `h-14`: the top inset (59px under the Dynamic Island) is
            padding, and a fixed 56px border box has no room left for the logo
            once it is paid, so the row sat on the island instead of below it. The
            side insets are for a phone on its side. */}
        <header className="flex min-h-14 shrink-0 items-center justify-between gap-3 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[env(safe-area-inset-top)] md:px-6">
          <Logo size="small" />
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-muted-foreground hidden min-w-0 truncate text-xs sm:block">
              {email ? t('account.signedInAs', { email }) : t('account.signedIn')}
            </span>
            <Button type="button" variant="ghost" size="sm" onClick={onSignOut}>
              <LogOut className="size-3.5" aria-hidden />
              {tc('actions.signOut')}
            </Button>
          </div>
        </header>

        <div className="flex flex-1 justify-center px-4 pb-[max(4rem,env(safe-area-inset-bottom))] pt-[min(9svh,6rem)]">
          {createdName ? (
            <FadeIn className="w-full max-w-md" key="done">
              <SetupDone name={createdName} />
              <DrawingSheet draft={drawn} email={email} stage="finished" className="mt-10 lg:hidden" />
            </FadeIn>
          ) : (
            <FadeIn className="w-full max-w-md" key={selfServeDisabled ? 'invite-only' : 'form'}>
              {selfServeDisabled ? (
                <InviteOnly onSignOut={onSignOut} />
              ) : (
                <SetupForm error={error} onCreate={onCreate} onDraft={setDraft} />
              )}
            </FadeIn>
          )}
        </div>
      </div>

      {(createdName || !selfServeDisabled) && (
        <aside className="bg-desk hidden min-w-0 flex-[1.15] items-center justify-center p-10 lg:flex xl:p-16">
          <DrawingSheet draft={drawn} email={email} stage={stageOf(draft, createdName !== null)} className="max-w-3xl" />
        </aside>
      )}
    </main>
  )
}

/** The office's first drawing: what the form is told stands in its title block, and the house goes up with it. */
function DrawingSheet({
  draft: { name, homeCountry },
  email,
  stage,
  className,
}: {
  draft: SetupDraft
  email?: string | null
  stage: HouseStage
  className?: string
}): JSX.Element {
  const t = useTranslations(onboardingCopy)
  return (
    <div aria-hidden className={cn('bg-sheet w-full rounded-control p-3 shadow-sm', className)} data-testid="setup-drawing">
      <div className="border-foreground/60 border">
        <HouseDrawing stage={stage} className="px-4 pb-2 pt-6" />
        <div className="border-foreground/60 grid grid-cols-2 border-t">
          <TitleCell label={t('sheet.office')} className="col-span-2 border-b" valueClassName="text-xl">
            {name.trim()}
          </TitleCell>
          <TitleCell label={t('sheet.country')}>{isHomeCountry(homeCountry) && t(`form.homeCountries.${homeCountry}`)}</TitleCell>
          <TitleCell label={t('sheet.setUpBy')} className="border-l">
            {email}
          </TitleCell>
        </div>
      </div>
    </div>
  )
}

/** Its height holds while it is empty, so the sheet never moves under what is typed. */
function TitleCell({
  label,
  className,
  valueClassName = 'text-sm',
  children,
}: {
  label: string
  className?: string
  valueClassName?: string
  children: React.ReactNode
}): JSX.Element {
  return (
    <div className={cn('border-foreground/60 min-w-0 px-3.5 py-2.5', className)}>
      <p className="text-muted-foreground text-xs">{label}</p>
      <p className={cn('mt-0.5 truncate font-medium', valueClassName)}>{children || '\u00a0'}</p>
    </div>
  )
}

const SETUP_TITLE_CLASS = 'mt-3 text-balance text-[28px] font-medium leading-[1.2] md:text-[32px] [overflow-wrap:anywhere]'

function SetupHeading({ eyebrow, title, children }: { eyebrow: string; title: string; children: React.ReactNode }): JSX.Element {
  return (
    <div>
      <SectionLabel as="p">{eyebrow}</SectionLabel>
      <h1 className={SETUP_TITLE_CLASS}>{title}</h1>
      <p className="text-muted-foreground mt-3 text-pretty text-sm leading-relaxed">{children}</p>
    </div>
  )
}

function SetupForm({
  error,
  onCreate,
  onDraft,
}: {
  error: string | null
  onCreate: (input: { name: string; homeCountry: HomeCountry }) => Promise<void>
  onDraft: (draft: SetupDraft) => void
}): JSX.Element {
  const t = useTranslations(onboardingCopy)

  const schema = z.object({
    name: z.string().trim().min(1, t('validation.nameRequired')).max(100, t('validation.nameTooLong')),
    homeCountry: z.string().refine(isHomeCountry, t('validation.homeCountryRequired')),
  })

  const form = useAppForm({
    defaultValues: EMPTY_DRAFT,
    validators: { onSubmit: schema },
    onSubmit: async ({ value }) => {
      if (!isHomeCountry(value.homeCountry)) return
      await onCreate({ name: value.name.trim(), homeCountry: value.homeCountry })
    },
  })
  const draft = useStore(form.store, (state) => state.values)
  React.useEffect(() => onDraft(draft), [draft, onDraft])
  React.useEffect(() => {
    const suggested = homeCountryInTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone)
    if (suggested && !form.getFieldValue('homeCountry')) form.setFieldValue('homeCountry', suggested, { dontUpdateMeta: true })
  }, [form])
  const countryOptions = HOME_COUNTRIES.map((code) => ({ value: code, label: t(`form.homeCountries.${code}`) }))

  const next: { icon: LucideIcon; label: string }[] = [
    { icon: Lock, label: t('next.private') },
    { icon: UserPlus, label: t('next.admin') },
    { icon: Compass, label: t('next.tour') },
  ]

  return (
    <div>
      <SetupHeading eyebrow={t('form.eyebrow')} title={t('form.title')}>
        {t('form.description')}
      </SetupHeading>

      <Arrival>
        {error && (
          <Alert variant="destructive" className="mt-6">
            <AlertTitle>{t('errors.title')}</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </Arrival>

      <Card className="mt-6 px-5">
        <form
          onSubmit={(event) => {
            event.preventDefault()
            event.stopPropagation()
            void form.handleSubmit()
          }}
          className="flex flex-col gap-4"
        >
          <form.AppField name="name">
            {(field) => (
              <field.TextField
                label={t('form.nameLabel')}
                placeholder={t('form.namePlaceholder')}
                description={t('form.nameHint')}
                autoComplete="organization"
                enterKeyHint="go"
                autoFocus
              />
            )}
          </form.AppField>
          <form.AppField name="homeCountry">
            {(field) => (
              <field.SelectField
                label={t('form.homeCountryLabel')}
                placeholder={t('form.homeCountryPlaceholder')}
                description={t('form.homeCountryHint')}
                options={countryOptions}
                required
              />
            )}
          </form.AppField>
          <form.AppForm>
            <form.SubmitButton className="w-full">{t('form.submit')}</form.SubmitButton>
          </form.AppForm>
        </form>
      </Card>

      <section className="mt-8" aria-labelledby="setup-next">
        <SectionLabel as="h2" id="setup-next">
          {t('next.heading')}
        </SectionLabel>
        <ul className="mt-3 space-y-2.5">
          {next.map(({ icon: Icon, label }) => (
            <li key={label} className="text-muted-foreground flex items-start gap-2.5 text-sm">
              <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>{label}</span>
            </li>
          ))}
        </ul>
      </section>

      <p className="text-muted-foreground border-border mt-8 border-t pt-4 text-xs leading-relaxed">
        {t('form.invitedHint')}
      </p>
    </div>
  )
}

function InviteOnly({ onSignOut }: { onSignOut: () => void }): JSX.Element {
  const t = useTranslations(onboardingCopy)
  const tc = useTranslations(commonCopy)
  return (
    <div>
      <SetupHeading eyebrow={t('inviteOnly.eyebrow')} title={t('inviteOnly.title')}>
        {t('inviteOnly.description')}
      </SetupHeading>
      <p className="text-muted-foreground mt-4 text-sm leading-relaxed">{t('inviteOnly.wrongAccount')}</p>
      <Button type="button" variant="secondary" className="mt-6" onClick={onSignOut}>
        <LogOut className="size-4" aria-hidden />
        {tc('actions.signOut')}
      </Button>
    </div>
  )
}

function SetupDone({ name }: { name: string }): JSX.Element {
  const t = useTranslations(onboardingCopy)
  return (
    <div role="status" aria-live="polite">
      <SectionLabel as="p">{t('success.title')}</SectionLabel>
      <h1 className={SETUP_TITLE_CLASS}>{name}</h1>
      <p className="text-muted-foreground mt-3 text-sm leading-relaxed">{t('success.description')}</p>
      <p className="text-muted-foreground mt-6 flex items-center gap-2 text-sm">
        <Spinner size="sm" />
        {t('success.redirecting')}
      </p>
    </div>
  )
}
