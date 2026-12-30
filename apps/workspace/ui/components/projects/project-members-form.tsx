'use client'

import type { JSX } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { z } from 'zod'
import { Lock, Search, UserPlus, Users } from 'lucide-react'
import { collectPages } from '@/lib/api/offset-page'
import { cn } from '@/lib/utils'
import { Arrival } from '@/components/motion/height-arrival'
import { PersonAvatar } from '@/components/ui/avatar-stack'
import { useAppForm } from '@/components/form'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Chip } from '@/components/ui/chip'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { FieldError } from '@/components/ui/field'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemList,
  ItemMedia,
  ItemTitle,
} from '@/components/ui/item'
import { LoadError } from '@/components/ui/load-error'
import { SearchField } from '@/components/ui/search-field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { membersCopy } from '@/i18n/namespaces/members'
import { InviteToOffice } from './project-members-form/invite-to-office'
import { capturePosthog } from '@/lib/analytics/posthog'
import { DEFAULT_PROJECT_MEMBER_ROLE, PROJECT_MEMBER_ROLES } from '@/lib/projects/participants-client'
import type { Member, ProjectRole } from './project-members-form/member-types'
import { MemberSuggestField } from './project-members-form/member-suggest-field'
import { RoleSelectField } from './project-members-form/role-select-field'

interface ProjectMembersFormProps {
  projectId: string
  canManage: boolean
  canInvite?: boolean
  currentMembershipId?: string | null
}

interface PendingRoleConfirm {
  title: string
  description: string
  confirmLabel: string
  tone: 'warning' | 'destructive'
  run: () => Promise<void>
}

const NO_ACCESS = 'none'
const REFUSAL_MS = 8000

export function ProjectMembersForm({
  projectId,
  canManage,
  canInvite = false,
  currentMembershipId = null,
}: ProjectMembersFormProps): JSX.Element {
  const t = useTranslations(membersCopy)
  const tCommon = useTranslations(commonCopy)
  const roleLabel = (role: ProjectRole): string => t(`roles.${role}`)
  const withoutRole = (member: Member): string =>
    t(member.officeAccess ? 'roster.officeAccess' : 'roster.noAccessOption')
  const roleDescription = (role: ProjectRole): string => t(`roleDescriptions.${role}`)
  const roleOptions = PROJECT_MEMBER_ROLES.map((value) => ({
    value,
    label: roleLabel(value),
    description: roleDescription(value),
  }))

  const inviteSchema = z.object({
    email: z.string().min(1, t('validation.emailRequired')).email(t('validation.emailInvalid')),
    roleSlug: z.enum(PROJECT_MEMBER_ROLES),
  })

  const [members, setMembers] = useState<Member[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [updatingId, setUpdatingId] = useState<string | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [inviteError, setInviteError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [inviting, setInviting] = useState(false)
  const [stranger, setStranger] = useState<string | null>(null)
  const [pendingConfirm, setPendingConfirm] = useState<PendingRoleConfirm | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [isConfirming, setIsConfirming] = useState(false)

  const membersRef = useRef<Member[]>([])
  membersRef.current = members

  const [query, setQuery] = useState('')

  const load = useCallback(async () => {
    setIsLoading(true)
    setLoadFailed(false)
    try {
      const all = await collectPages<Member>(async (cursor) => {
        const params = new URLSearchParams({ scope: 'organization', limit: '200' })
        if (cursor) params.set('cursor', cursor)
        const response = await fetch(`/api/projects/${projectId}/members?${params}`)
        if (!response.ok) throw new Error(String(response.status))
        const data = (await response.json()) as { members?: Member[]; nextCursor?: string | null }
        return { items: data.members ?? [], nextCursor: data.nextCursor }
      })
      setMembers(all)
    } catch {
      setLoadFailed(true)
    } finally {
      setIsLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    void load()
  }, [load])

  const assignRole = useCallback(
    async (organizationMembershipId: string, roleSlug: ProjectRole | ''): Promise<boolean> => {
      setUpdatingId(organizationMembershipId)
      let refusal = t('errors.updateFailed')
      try {
        const response = await fetch(`/api/projects/${projectId}/members`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ organizationMembershipId, roleSlug }),
        })

        if (!response.ok) {
          const data = await response.json().catch(() => ({}))
          if (data?.details?.reason === 'last-admin') refusal = t('errors.lastAdmin')
          throw new Error(String(response.status))
        }

        setMembers((prev) =>
          prev.map((member) =>
            member.organizationMembershipId === organizationMembershipId
              ? { ...member, role: roleSlug || null }
              : member
          )
        )
        capturePosthog('project_member_access_changed', {
          change: roleSlug ? 'granted_or_updated' : 'removed',
          role: roleSlug || undefined,
        })
        return true
      } catch {
        toast.error(refusal, { duration: REFUSAL_MS })
        return false
      } finally {
        setUpdatingId(null)
      }
    },
    [projectId, t]
  )

  const askToConfirm = useCallback((confirm: PendingRoleConfirm): void => {
    setPendingConfirm(confirm)
    setConfirmOpen(true)
  }, [])

  const handleRosterRoleChange = (member: Member, nextRole: ProjectRole | ''): void => {
    const isSelf =
      currentMembershipId != null && member.organizationMembershipId === currentMembershipId
    if (!isSelf || member.officeAccess) {
      void assignRole(member.organizationMembershipId, nextRole)
      return
    }

    if (nextRole) {
      askToConfirm({
        title: t('confirm.selfChangeTitle'),
        description: t('confirm.selfChangeDescription', { role: roleLabel(nextRole) }),
        confirmLabel: t('confirm.selfChangeConfirm'),
        tone: 'warning',
        run: async () => {
          await assignRole(member.organizationMembershipId, nextRole)
        },
      })
    } else {
      askToConfirm({
        title: t('confirm.selfRemoveTitle'),
        description: t('confirm.selfRemoveDescription'),
        confirmLabel: t('confirm.selfRemoveConfirm'),
        tone: 'destructive',
        run: async () => {
          await assignRole(member.organizationMembershipId, nextRole)
        },
      })
    }
  }

  const inviteForm = useAppForm({
    defaultValues: { email: '', roleSlug: DEFAULT_PROJECT_MEMBER_ROLE as ProjectRole },
    validators: { onChange: inviteSchema },
    onSubmit: async ({ value }) => {
      setInviteError(null)
      setStranger(null)
      const email = value.email.trim().toLowerCase()
      const match = membersRef.current.find(
        (member) => (member.email ?? '').toLowerCase() === email
      )

      if (!match) {
        if (canInvite) setStranger(email)
        else setInviteError(t('invite.notFound'))
        return
      }

      const grantAndAnnounce = async (): Promise<void> => {
        const ok = await assignRole(match.organizationMembershipId, value.roleSlug)
        if (ok) {
          toast.success(t('invite.success', { name: match.name, role: roleLabel(value.roleSlug) }))
          setAdding(false)
        }
      }

      if (!match.role) {
        await grantAndAnnounce()
        return
      }

      if (match.role === value.roleSlug) {
        setInviteError(
          t('invite.alreadyHasRole', { name: match.name, role: roleLabel(match.role) })
        )
        return
      }

      askToConfirm({
        title: t('confirm.roleChangeTitle'),
        description: t('confirm.roleChangeDescription', {
          name: match.name,
          from: roleLabel(match.role),
          to: roleLabel(value.roleSlug),
        }),
        confirmLabel: t('confirm.roleChangeConfirm', { role: roleLabel(value.roleSlug) }),
        tone: 'warning',
        run: grantAndAnnounce,
      })
    },
  })

  const openAdding = (open: boolean): void => {
    if (!open && inviteForm.state.isSubmitting) return
    setAdding(open)
    if (!open) return
    inviteForm.reset()
    setInviteError(null)
    setStranger(null)
  }

  const filteredMembers = members.filter((member) => {
    const haystack = `${member.name} ${member.email ?? ''}`.toLowerCase()
    return haystack.includes(query.toLowerCase())
  })

  const activeCount = members.filter((member) => member.role || member.officeAccess).length

  if (isLoading) return <RosterSkeleton canManage={canManage} />

  if (loadFailed) return <LoadError title={t('errors.loadTitle')} onRetry={load} />

  return (
    <>
      <div className="flex flex-col gap-8">
        <Arrival>
          {!canManage && (
            <Alert>
              <Lock className="size-4" />
              <AlertTitle>{t('readOnly.title')}</AlertTitle>
              <AlertDescription>{t('readOnly.description')}</AlertDescription>
            </Alert>
          )}
        </Arrival>

        <Card className="gap-0 overflow-hidden py-0">
          <CardHeader className="[.border-b]:pb-4 gap-3 border-b py-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 flex-col gap-1.5">
                <CardTitle className="flex items-center gap-2">
                  <Users className="text-muted-foreground size-4" aria-hidden />
                  {t('roster.title')}
                </CardTitle>
                <CardDescription className="tabular-nums">
                  {t('roster.counts', { active: activeCount, total: members.length })}
                </CardDescription>
              </div>

              {canManage && (
                <Button
                  size="sm"
                  className="shrink-0 self-start sm:order-last sm:self-auto"
                  onClick={() => openAdding(true)}
                  data-attr="project-member-add-open"
                >
                  <UserPlus className="size-4" aria-hidden />
                  {t('invite.title')}
                </Button>
              )}
              <SearchField
                size="sm"
                type="text"
                className="w-full sm:ml-auto sm:max-w-xs"
                value={query}
                onChange={setQuery}
                placeholder={t('roster.searchPlaceholder')}
                label={t('roster.searchAria')}
                clearLabel={t('roster.clearSearch')}
                onClear={() => setQuery('')}
              />
            </div>
          </CardHeader>

          <CardContent className="p-0">
            {members.length === 0 ? (
              <EmptyState
                variant="bare"
                icon={Users}
                title={t('roster.emptyTitle')}
                description={t('roster.emptyDescription')}
              />
            ) : filteredMembers.length === 0 ? (
              <EmptyState
                variant="bare"
                icon={Search}
                title={t('roster.noMatchTitle')}
                description={t('roster.noMatchDescription')}
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setQuery('')}
                  >
                    {t('roster.clearSearch')}
                  </Button>
                }
              />
            ) : (
              <ItemList className="rounded-none border-0">
                {filteredMembers.map((member) => {
                  const isUpdating = updatingId === member.organizationMembershipId
                  const isSelf =
                    currentMembershipId != null &&
                    member.organizationMembershipId === currentMembershipId
                  return (
                    <Item
                      key={member.organizationMembershipId}
                      className="flex-wrap sm:flex-nowrap"
                    >
                      <ItemMedia>
                        <PersonAvatar person={member} tone="neutral" className="size-9" />
                      </ItemMedia>
                      <ItemContent className="max-sm:basis-[calc(100%-3rem)]">
                        <ItemTitle className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate">{member.name}</span>
                          {isSelf && (
                            <Badge variant="outline" className="shrink-0">
                              {t('roster.youBadge')}
                            </Badge>
                          )}
                        </ItemTitle>
                        <ItemDescription>{member.email ?? member.userId}</ItemDescription>
                        {member.officeAccess && (
                          <ItemDescription data-testid="office-access">{t('roster.officeAccessNote')}</ItemDescription>
                        )}
                      </ItemContent>
                      <ItemActions className="ml-0 w-full pl-11 sm:ml-auto sm:w-auto sm:min-w-[220px] sm:justify-end sm:pl-0">
                        {canManage ? (
                          <>
                            <span
                              className={cn(
                                'card-eyebrow text-muted-foreground duration-snap transition-opacity ease-out motion-reduce:transition-none',
                                !isUpdating && 'invisible'
                              )}
                              aria-hidden={!isUpdating}
                            >
                              {t('roster.saving')}
                            </span>
                            <Select
                              value={member.role || NO_ACCESS}
                              onValueChange={(value) =>
                                handleRosterRoleChange(
                                  member,
                                  value === NO_ACCESS ? '' : (value as ProjectRole)
                                )
                              }
                              disabled={isUpdating}
                            >
                              <SelectTrigger
                                className="w-full sm:w-[180px]"
                                aria-label={t('roster.roleForMember', { name: member.name })}
                              >
                                <SelectValue>
                                  {member.role
                                    ? roleLabel(member.role)
                                    : withoutRole(member)}
                                </SelectValue>
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value={NO_ACCESS}>
                                  {withoutRole(member)}
                                </SelectItem>
                                {roleOptions.map((option) => (
                                  <SelectItem key={option.value} value={option.value}>
                                    <div className="flex flex-col gap-0.5 py-0.5 text-left">
                                      <span>{option.label}</span>
                                      <span className="text-muted-foreground text-xs font-normal">
                                        {option.description}
                                      </span>
                                    </div>
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </>
                        ) : member.role ? (
                          <Chip variant="muted" className="shrink-0">
                            {roleLabel(member.role)}
                          </Chip>
                        ) : (
                          <span className="text-muted-foreground shrink-0 text-xs">
                            {member.officeAccess ? t('roster.officeAccess') : t('roster.noAccess')}
                          </span>
                        )}
                      </ItemActions>
                    </Item>
                  )
                })}
              </ItemList>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={adding} onOpenChange={openAdding}>
        <DialogContent className="sm:max-w-xl" data-testid="project-member-add-dialog">
          <DialogHeader>
            <DialogTitle>{t('invite.title')}</DialogTitle>
            <DialogDescription>{t('invite.description')}</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              event.stopPropagation()
              void inviteForm.handleSubmit()
            }}
            className="flex flex-col gap-4"
          >
            <fieldset disabled={inviting} className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start">
              <inviteForm.AppField name="email">
                {() => (
                  <MemberSuggestField
                    label={t('invite.memberLabel')}
                    placeholder={t('invite.searchPlaceholder')}
                    members={members}
                    roleLabel={roleLabel}
                    canInvite={canInvite}
                    containerClassName="flex-1"
                  />
                )}
              </inviteForm.AppField>
              <inviteForm.AppField name="roleSlug">
                {() => (
                  <RoleSelectField
                    label={t('invite.roleLabel')}
                    options={roleOptions}
                    containerClassName="sm:w-56"
                  />
                )}
              </inviteForm.AppField>
            </fieldset>

            <Arrival>
              {inviteError && <FieldError>{inviteError}</FieldError>}
            </Arrival>
            <Arrival>
              {stranger && (
                <inviteForm.Subscribe selector={(state) => state.values.roleSlug}>
                  {(roleSlug) => (
                    <InviteToOffice key={`${stranger} ${roleSlug}`} email={stranger} projectId={projectId} roleSlug={roleSlug} onSending={setInviting} />
                  )}
                </inviteForm.Subscribe>
              )}
            </Arrival>

            <div className="flex justify-end">
              <inviteForm.AppForm>
                <inviteForm.SubmitButton disabled={inviting}>{t('invite.submit')}</inviteForm.SubmitButton>
              </inviteForm.AppForm>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={pendingConfirm?.title ?? ''}
        description={pendingConfirm?.description}
        confirmLabel={pendingConfirm?.confirmLabel ?? ''}
        cancelLabel={tCommon('actions.cancel')}
        tone={pendingConfirm?.tone ?? 'warning'}
        pending={isConfirming}
        onConfirm={async () => {
          const confirm = pendingConfirm
          if (!confirm) return
          setIsConfirming(true)
          try {
            await confirm.run()
          } finally {
            setIsConfirming(false)
            setConfirmOpen(false)
          }
        }}
      />
    </>
  )
}

function RosterSkeleton({ canManage }: { canManage: boolean }) {
  const t = useTranslations(membersCopy)
  return (
    <Card className="gap-0 overflow-hidden py-0" data-testid="project-members-loading" aria-busy>
      <CardHeader className="[.border-b]:pb-4 gap-3 border-b py-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-col gap-1.5">
            <CardTitle className="flex items-center gap-2">
              <Users className="text-muted-foreground size-4" aria-hidden />
              {t('roster.title')}
            </CardTitle>
            <Skeleton className="h-5 w-48" />
          </div>
          {canManage && <Skeleton className="h-8 w-36 shrink-0 self-start sm:order-last sm:self-auto pointer-coarse:h-11" />}
          <Skeleton className="h-10 w-full sm:ml-auto sm:max-w-xs pointer-coarse:h-11" />
        </div>
      </CardHeader>
      <CardContent className="p-0">
        <ItemList className="rounded-none border-0">
          {[0, 1, 2].map((row) => (
            <Item key={row} className="flex-wrap sm:flex-nowrap">
              <ItemMedia>
                <Skeleton className="size-9 rounded-full" />
              </ItemMedia>
              <ItemContent className="flex flex-col gap-1 max-sm:basis-[calc(100%-3rem)]">
                <Skeleton className="h-4 w-40 max-w-full" />
                <Skeleton className="h-4 w-52 max-w-full" />
              </ItemContent>
              <ItemActions className="ml-0 w-full pl-11 sm:ml-auto sm:w-auto sm:min-w-[220px] sm:justify-end sm:pl-0">
                <Skeleton className="h-10 w-full sm:w-[180px] pointer-coarse:h-11" />
              </ItemActions>
            </Item>
          ))}
        </ItemList>
      </CardContent>
    </Card>
  )
}
