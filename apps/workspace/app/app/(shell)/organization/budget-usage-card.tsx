'use client'

import { type FC, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pencil } from 'lucide-react'
import { toast } from 'sonner'

import { SaveButton } from '@/components/form/save-button'
import { Arrival } from '@/components/motion/height-arrival'
import { PresentRows } from '@/components/motion/presence-list'
import { TextSwap } from '@/components/motion/text-swap'
import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Item, ItemList } from '@/components/ui/item'
import { LoadError } from '@/components/ui/load-error'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useLocale, useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { LimitEditor, readLimit, type PolicyDto } from '@/features/budgets/components/limit-editor'
import { formatDecimalInput } from '@/lib/text/parse-decimal'
import {
  Stat,
  UsageOverviewView,
  UsageSkeleton,
  useSpendFormat,
  type UsageResponse,
} from '@/features/budgets/components/usage-overview'

const NO_LIMITS = { daily: '', monthly: '' }

interface MemberDto {
  id: string
  email: string
  name: string | null
}

interface ProjectDto {
  id: string
  name: string
}

const policyLimitLabel = (
  policy: PolicyDto,
  perDay: string,
  perMonth: string,
  formatAmount: (value: number) => string
): string => {
  const parts: string[] = []
  if (policy.dailyLimit !== null)
    parts.push(`${formatAmount(Number.parseFloat(policy.dailyLimit))}/${perDay}`)
  if (policy.monthlyLimit !== null)
    parts.push(`${formatAmount(Number.parseFloat(policy.monthlyLimit))}/${perMonth}`)
  return parts.join(' · ') || '—'
}

export const BudgetUsageCard: FC<{ isAdmin: boolean }> = ({ isAdmin }) => {
  const t = useTranslations(organizationCopy)
  const tCommon = useTranslations(commonCopy)
  const { locale } = useLocale()
  const [usage, setUsage] = useState<UsageResponse | null>(null)
  const [policies, setPolicies] = useState<PolicyDto[]>([])
  const [members, setMembers] = useState<MemberDto[]>([])
  const [membersFailed, setMembersFailed] = useState(false)
  const [projects, setProjects] = useState<ProjectDto[]>([])
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const loaded = useRef(false)

  const [limits, setLimits] = useState({ typed: NO_LIMITS, stored: NO_LIMITS })
  const { daily: dailyLimit, monthly: monthlyLimit } = limits.typed
  const limitsDirty = dailyLimit !== limits.stored.daily || monthlyLimit !== limits.stored.monthly
  const [savingLimits, setSavingLimits] = useState(false)
  const [savedHere, setSavedHere] = useState(false)
  const [selectedProject, setSelectedProject] = useState('')

  const load = useCallback(async () => {
    try {
      const [usageRes, budgetsRes] = await Promise.all([
        fetch('/api/organization/usage'),
        fetch('/api/organization/budgets'),
      ])
      if (!usageRes.ok || !budgetsRes.ok) throw new Error('load failed')
      const usageBody = (await usageRes.json()) as UsageResponse
      const budgetsBody = (await budgetsRes.json()) as {
        organization: { dailyLimit: number | null; monthlyLimit: number | null }
        policies?: PolicyDto[]
        projects?: ProjectDto[]
      }
      setUsage(usageBody)
      setPolicies((budgetsBody.policies ?? []).filter((policy) => policy.scope !== 'organization'))
      setProjects(budgetsBody.projects ?? [])
      const stored = {
        daily: formatDecimalInput(budgetsBody.organization.dailyLimit, locale),
        monthly: formatDecimalInput(budgetsBody.organization.monthlyLimit, locale),
      }
      setLimits(({ typed, stored: before }) => ({
        stored,
        typed: {
          daily: typed.daily === before.daily ? stored.daily : typed.daily,
          monthly: typed.monthly === before.monthly ? stored.monthly : typed.monthly,
        },
      }))
      setLoadFailed(false)
      loaded.current = true
    } catch {
      if (!loaded.current) setLoadFailed(true)
      else toast.error(t('budgets.loadError'))
    } finally {
      setLoading(false)
    }
  }, [t, locale])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (!isAdmin) return
    fetch('/api/organization/members')
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status))
        setMembers(((await res.json()) as { members: MemberDto[] }).members)
      })
      .catch(() => setMembersFailed(true))
  }, [isAdmin])

  const shown = usage !== null
  useEffect(() => {
    if (membersFailed && shown) toast.error(t('budgets.membersLoadError'))
  }, [membersFailed, shown, t])

  const memberRows = useMemo(() => {
    const spendByUser = new Map((usage?.perMember ?? []).map((entry) => [entry.userId, entry]))
    const known = new Set(members.map((member) => member.id))
    const rows = members.map((member) => ({ member, spend: spendByUser.get(member.id) ?? null }))
    for (const entry of usage?.perMember ?? []) {
      if (!known.has(entry.userId)) {
        rows.push({ member: { id: entry.userId, email: entry.userId, name: null }, spend: entry })
      }
    }
    return rows.sort((a, b) => (b.spend?.month.amount ?? 0) - (a.spend?.month.amount ?? 0))
  }, [members, usage])

  const memberPolicies = useMemo(
    () => new Map(policies.filter((p) => p.scope === 'member').map((p) => [p.subjectId, p])),
    [policies]
  )
  const projectPolicies = useMemo(() => policies.filter((p) => p.scope === 'project'), [policies])

  const orgDailyInput = readLimit(dailyLimit, locale)
  const orgMonthlyInput = readLimit(monthlyLimit, locale)
  const typeLimit = (typed: Partial<typeof NO_LIMITS>) =>
    setLimits((current) => ({ ...current, typed: { ...current.typed, ...typed } }))

  const saveOrgLimits = useCallback(async () => {
    const daily = readLimit(dailyLimit, locale)
    const monthly = readLimit(monthlyLimit, locale)
    if (!daily.ok || !monthly.ok) return
    setSavingLimits(true)
    try {
      const res = await fetch('/api/organization/budgets', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scope: 'organization',
          dailyLimit: daily.value,
          monthlyLimit: monthly.value,
        }),
      })
      if (res.status === 422) {
        toast.error(t('budgets.limitsRejected'))
        return
      }
      if (!res.ok) throw new Error(String(res.status))
      setLimits((current) => ({ ...current, stored: { daily: dailyLimit, monthly: monthlyLimit } }))
      setSavedHere(true)
      await load()
    } catch {
      toast.error(t('budgets.limitsSaveError'))
    } finally {
      setSavingLimits(false)
    }
  }, [dailyLimit, monthlyLimit, locale, t, load])

  const { onOwnKey, formatBare, requestsLabel, unitWord } = useSpendFormat(usage?.unit ?? 'credit')

  if (loadFailed && !usage) {
    return (
      <LoadError
        title={t('budgets.loadError')}
        onRetry={() => {
          setLoadFailed(false)
          setLoading(true)
          return load()
        }}
      />
    )
  }

  if (loading || !usage) {
    return <UsageSkeleton />
  }

  const projectName = (id: string | null): string =>
    projects.find((p) => p.id === id)?.name ?? id ?? `(${t('budgets.subjectGone')})`

  return (
    <TooltipProvider delayDuration={100}>
      {/* `spend-viz` scopes the validated chart tokens (end of globals.css). */}
      <div className="spend-viz animate-in fade-in-0 duration-base flex min-h-[16rem] flex-col gap-5 ease-out motion-reduce:animate-none">
        <UsageOverviewView usage={usage} />

        {isAdmin && (
          <>
            <Separator />
            <div>
              <p className="text-sm font-medium">{t('budgets.limitsTitle')}</p>
              <p className="text-muted-foreground mt-0.5 max-w-2xl text-pretty text-xs">
                {t(onOwnKey ? 'budgets.limitsDescriptionTokens' : 'budgets.limitsDescription')}
              </p>
              <form
                className="mt-3 flex flex-col gap-3 sm:grid sm:grid-cols-[repeat(2,minmax(0,10rem))_auto] sm:grid-rows-[repeat(3,auto)] sm:justify-start sm:gap-y-1.5"
                noValidate
                onSubmit={(event) => {
                  event.preventDefault()
                  if (limitsDirty && !savingLimits) void saveOrgLimits()
                }}
              >
                <Field className="sm:row-span-3 sm:grid sm:grid-rows-subgrid">
                  <FieldLabel htmlFor="budget-daily">
                    {t('budgets.dailyLimit', { unit: unitWord })}
                  </FieldLabel>
                  <Input
                    id="budget-daily"
                    inputMode="decimal"
                    value={dailyLimit}
                    onChange={(e) => typeLimit({ daily: e.target.value })}
                    placeholder={t('budgets.noLimitPlaceholder')}
                    aria-invalid={!orgDailyInput.ok || undefined}
                  />
                  <Arrival>
                    {!orgDailyInput.ok && <FieldError>{t('budgets.limitInvalid')}</FieldError>}
                  </Arrival>
                </Field>
                <Field className="sm:row-span-3 sm:grid sm:grid-rows-subgrid">
                  <FieldLabel htmlFor="budget-monthly">
                    {t('budgets.monthlyLimit', { unit: unitWord })}
                  </FieldLabel>
                  <Input
                    id="budget-monthly"
                    inputMode="decimal"
                    value={monthlyLimit}
                    onChange={(e) => typeLimit({ monthly: e.target.value })}
                    placeholder={t('budgets.noLimitPlaceholder')}
                    aria-invalid={!orgMonthlyInput.ok || undefined}
                  />
                  <Arrival>
                    {!orgMonthlyInput.ok && <FieldError>{t('budgets.limitInvalid')}</FieldError>}
                  </Arrival>
                </Field>
                <SaveButton
                  type="submit"
                  size="field"
                  className="w-full sm:col-start-3 sm:row-start-2 sm:w-auto"
                  busy={savingLimits}
                  saved={savedHere && !limitsDirty}
                  disabled={!limitsDirty || !orgDailyInput.ok || !orgMonthlyInput.ok}
                  busyLabel={tCommon('states.saving')}
                  savedLabel={tCommon('states.saved')}
                >
                  {t('budgets.saveLimits')}
                </SaveButton>
              </form>
            </div>

            <Separator />
            <div>
              <p className="text-sm font-medium">{t('budgets.membersTitle')}</p>
              <p className="text-muted-foreground mt-0.5 max-w-2xl text-pretty text-xs">
                {t('budgets.membersDescription')}
              </p>
              <ItemList as="ul" className="mt-3">
                {memberRows.map(({ member, spend }) => {
                  const policy = memberPolicies.get(member.id)
                  return (
                    <Item
                      as="li"
                      key={member.id}
                      className="flex-wrap gap-x-4 gap-y-2 px-3 py-2.5 sm:flex-nowrap"
                    >
                      <div className="min-w-0 flex-1 basis-full sm:basis-0">
                        <p className="truncate text-sm">{member.name ?? member.email}</p>
                        {member.name && (
                          <p className="text-muted-foreground truncate text-xs">{member.email}</p>
                        )}
                      </div>
                      <div className="flex flex-1 items-center justify-between gap-4 sm:flex-none sm:justify-end">
                        <Stat label={t('budgets.today')}>
                          {spend ? formatBare(spend.day.amount) : '—'}
                        </Stat>
                        <Stat label={t('budgets.thisMonth')}>
                          {spend ? (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span className="cursor-default">
                                  {formatBare(spend.month.amount)}
                                </span>
                              </TooltipTrigger>
                              <TooltipContent>{requestsLabel(spend.month.events)}</TooltipContent>
                            </Tooltip>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </Stat>
                        <Stat label={t('budgets.limitLabel')}>
                          <TextSwap className={policy ? undefined : 'text-muted-foreground'}>
                            {policy ? policyLimitLabel(policy, t('budgets.perDay'), t('budgets.perMonth'), formatBare) : '—'}
                          </TextSwap>
                        </Stat>
                        <LimitEditor
                          scope="member"
                          subjectId={member.id}
                          subjectLabel={member.name ?? member.email}
                          current={policy}
                          unitWord={unitWord}
                          onSaved={load}
                          trigger={
                            <Button
                              variant="ghost"
                              size="sm"
                              title={t('budgets.setLimit')}
                              aria-label={`${t('budgets.setLimit')}: ${member.email}`}
                            >
                              <Pencil className="text-muted-foreground size-3.5" aria-hidden />
                            </Button>
                          }
                        />
                      </div>
                    </Item>
                  )
                })}
              </ItemList>
            </div>

            <Separator />
            <div>
              <p className="text-sm font-medium">{t('budgets.scopedTitle')}</p>
              <p className="text-muted-foreground mt-0.5 max-w-2xl text-pretty text-xs">
                {t('budgets.scopedDescription')}
              </p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                <Select value={selectedProject || undefined} onValueChange={setSelectedProject}>
                  <SelectTrigger className="w-full sm:w-72">
                    <SelectValue placeholder={t('budgets.selectProject')} />
                  </SelectTrigger>
                  <SelectContent>
                    {projects.map((project) => (
                      <SelectItem key={project.id} value={project.id}>
                        {project.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {selectedProject && (
                  <LimitEditor
                    scope="project"
                    subjectId={selectedProject}
                    subjectLabel={projectName(selectedProject)}
                    current={projectPolicies.find((p) => p.subjectId === selectedProject)}
                    unitWord={unitWord}
                    onSaved={load}
                    trigger={
                      <Button variant="secondary" size="field" className="w-full sm:w-auto">
                        {t('budgets.setLimit')}
                      </Button>
                    }
                  />
                )}
              </div>
              <Arrival>
                {projectPolicies.length > 0 && (
                  <ItemList as="ul" className="mt-3">
                    <PresentRows>
                      {projectPolicies.map((policy) => (
                        <Item as="li" key={policy.id} className="flex-wrap gap-x-4 gap-y-1 px-3 py-2.5">
                          <span className="min-w-0 flex-1 truncate text-sm">
                            {projectName(policy.subjectId)}
                          </span>
                          <span className="text-muted-foreground text-xs tabular-nums">
                            <TextSwap>{policyLimitLabel(policy, t('budgets.perDay'), t('budgets.perMonth'), formatBare)}</TextSwap>
                          </span>
                          <LimitEditor
                            scope="project"
                            subjectId={policy.subjectId as string}
                            subjectLabel={projectName(policy.subjectId)}
                            current={policy}
                            unitWord={unitWord}
                            onSaved={load}
                            trigger={
                              <Button
                                variant="ghost"
                                size="sm"
                                title={t('budgets.setLimit')}
                                aria-label={`${t('budgets.setLimit')}: ${projectName(policy.subjectId)}`}
                              >
                                <Pencil className="text-muted-foreground size-3.5" aria-hidden />
                              </Button>
                            }
                          />
                        </Item>
                      ))}
                    </PresentRows>
                  </ItemList>
                )}
              </Arrival>
            </div>
          </>
        )}
      </div>
    </TooltipProvider>
  )
}
