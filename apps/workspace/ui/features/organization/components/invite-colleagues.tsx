'use client'

import { useCallback, useEffect, useState, type JSX } from 'react'
import { UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { ApiRequestError } from '@/adapters/api/api-error'
import { listInvitations, sendInvitation } from '@/adapters/api/invitations-client'
import { useAppForm } from '@/components/form'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { FieldError } from '@/components/ui/field'
import { Item, ItemContent, ItemDescription, ItemList, ItemTitle } from '@/components/ui/item'
import { LoadError } from '@/components/ui/load-error'
import { SectionLabel } from '@/components/ui/section-label'
import { useLocale, useTranslations, type Translator } from '@/i18n'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { formatDate } from '@/lib/format'
import {
  DEFAULT_INVITATION_ROLE,
  INVITATION_REFUSALS,
  type InvitationList,
  type InvitationRefusal,
} from '@/lib/organizations/invitation-wire'

const NAMED_ROLES = [
  'member',
  'admin',
  'org-auditor',
  'org-billing-admin',
  'org-compliance-officer',
  'org-knowledge-manager',
  'org-user-admin',
] as const

export function invitationError(error: unknown, t: Translator): string {
  const reason = error instanceof ApiRequestError ? error.reason : null
  return INVITATION_REFUSALS.includes(reason as InvitationRefusal) ? t(`invite.errors.${reason}`) : t('invite.errors.failed')
}

function roleName(slug: string | null, roles: InvitationList['roles'], t: Translator): string {
  if (slug && (NAMED_ROLES as readonly string[]).includes(slug)) return t(`invite.roles.${slug}`)
  return roles.find((role) => role.slug === slug)?.name ?? slug ?? ''
}

export function InviteColleagues({ defaultEmail = '' }: { defaultEmail?: string }): JSX.Element {
  const t = useTranslations(organizationCopy)
  const { locale } = useLocale()
  const [list, setList] = useState<InvitationList | null>(null)
  const [failed, setFailed] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async (): Promise<void> => {
    setFailed(false)
    try {
      setList(await listInvitations())
    } catch (cause) {
      console.error('[invitations] could not be loaded:', cause)
      setFailed(true)
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const schema = z.object({
    email: z.string().trim().pipe(z.email(t('invite.emailInvalid'))),
    roleSlug: z.string().min(1),
  })
  const form = useAppForm({
    defaultValues: { email: defaultEmail, roleSlug: DEFAULT_INVITATION_ROLE },
    validators: { onChange: schema },
    onSubmit: async ({ value, formApi }) => {
      setError(null)
      try {
        const { email } = await sendInvitation({ email: value.email.trim(), roleSlug: value.roleSlug, locale })
        toast.success(t('invite.sent', { email }))
        formApi.reset({ email: '', roleSlug: DEFAULT_INVITATION_ROLE })
        await load()
      } catch (cause) {
        setError(invitationError(cause, t))
      }
    },
  })

  const roles = list?.roles.length ? list.roles : [{ slug: DEFAULT_INVITATION_ROLE, name: DEFAULT_INVITATION_ROLE }]
  const invitations = list?.invitations ?? []

  return (
    <Card data-testid="invite-colleagues">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <UserPlus className="text-muted-foreground size-4" aria-hidden />
          {t('invite.title')}
        </CardTitle>
        <CardDescription>{t('invite.description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <form
          onSubmit={(event) => {
            event.preventDefault()
            event.stopPropagation()
            void form.handleSubmit()
          }}
          className="flex flex-col gap-4"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <form.AppField name="email">
              {(field) => (
                <field.TextField
                  label={t('invite.email')}
                  placeholder={t('invite.emailPlaceholder')}
                  type="email"
                  autoComplete="off"
                  containerClassName="flex-1"
                />
              )}
            </form.AppField>
            <form.AppField name="roleSlug">
              {(field) => (
                <field.SelectField
                  label={t('invite.role')}
                  options={roles.map(({ slug }) => ({ value: slug, label: roleName(slug, roles, t) }))}
                  containerClassName="sm:w-56"
                />
              )}
            </form.AppField>
          </div>
          {error && <FieldError>{error}</FieldError>}
          <div className="flex justify-end">
            <form.AppForm>
              <form.SubmitButton data-attr="invitation-send">{t('invite.submit')}</form.SubmitButton>
            </form.AppForm>
          </div>
        </form>

        {failed && <LoadError title={t('invite.errors.loadFailed')} onRetry={load} />}
        {invitations.length > 0 && (
          <section className="flex flex-col gap-2" aria-labelledby="open-invitations">
            <SectionLabel as="h3" id="open-invitations">
              {t('invite.open')}
            </SectionLabel>
            <ItemList as="ul">
              {invitations.map(({ id, email, roleSlug, expiresAt }) => (
                <Item as="li" key={id} data-testid="open-invitation">
                  <ItemContent>
                    <ItemTitle className="truncate">{email}</ItemTitle>
                    <ItemDescription>
                      {t('invite.openLine', { role: roleName(roleSlug, roles, t), date: formatDate(expiresAt, locale) })}
                    </ItemDescription>
                  </ItemContent>
                </Item>
              ))}
            </ItemList>
          </section>
        )}
      </CardContent>
    </Card>
  )
}
