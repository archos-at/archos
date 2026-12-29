'use client'

import { useCallback, useEffect, useState, type JSX } from 'react'
import { UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { invitationRefusalOf } from '@/adapters/api/invitation-refusal'
import { listInvitations, sendInvitation } from '@/adapters/api/invitations-client'
import { Arrival } from '@/components/motion/height-arrival'
import { PresentRows } from '@/components/motion/presence-list'
import { useAppForm } from '@/components/form'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { FieldError } from '@/components/ui/field'
import { Item, ItemContent, ItemDescription, ItemList, ItemTitle } from '@/components/ui/item'
import { LoadError } from '@/components/ui/load-error'
import { SectionLabel } from '@/components/ui/section-label'
import { useLocale, useTranslations } from '@/i18n'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { formatDate } from '@/lib/format'
import { officeRoleName } from '../lib/office-role-name'
import {
  DEFAULT_INVITATION_ROLE,
  type InvitationList,
} from '@/lib/organizations/invitation-wire'

export function InviteColleagues({ defaultEmail = '' }: { defaultEmail?: string }): JSX.Element {
  const t = useTranslations(organizationCopy)
  const { locale } = useLocale()
  const [list, setList] = useState<InvitationList | null>(null)
  const [failed, setFailed] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const schema = z.object({
    email: z.string().trim().pipe(z.email(t('invite.emailInvalid'))),
    roleSlug: z.string().min(1, t('invite.roleMissing')),
  })
  const form = useAppForm({
    defaultValues: { email: defaultEmail, roleSlug: DEFAULT_INVITATION_ROLE },
    validators: { onChange: schema },
    onSubmit: async ({ value, formApi }) => {
      setError(null)
      try {
        const { email } = await sendInvitation({ email: value.email.trim(), roleSlug: value.roleSlug })
        toast.success(t('invite.sent', { email }))
        formApi.reset({ email: '', roleSlug: DEFAULT_INVITATION_ROLE })
        await load()
      } catch (cause) {
        setError(t(`invite.errors.${invitationRefusalOf(cause)}`))
      }
    },
  })

  const load = useCallback(async (): Promise<void> => {
    setFailed(false)
    try {
      const loaded = await listInvitations()
      setList(loaded)
      if (!loaded.roles.some(({ slug }) => slug === form.getFieldValue('roleSlug'))) form.setFieldValue('roleSlug', '')
    } catch (cause) {
      console.error('[invitations] could not be loaded:', cause)
      setFailed(true)
    }
  }, [form])
  useEffect(() => {
    void load()
  }, [load])

  const roles = list?.roles ?? [{ slug: DEFAULT_INVITATION_ROLE, name: DEFAULT_INVITATION_ROLE }]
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
                  options={roles.map(({ slug, name }) => ({ value: slug, label: officeRoleName(slug, t, name) }))}
                  placeholder={t('invite.rolePlaceholder')}
                  containerClassName="sm:w-56"
                  triggerClassName="w-full"
                />
              )}
            </form.AppField>
          </div>
          <Arrival>
            {error && <FieldError>{error}</FieldError>}
          </Arrival>
          <div className="flex justify-end">
            <form.AppForm>
              <form.SubmitButton data-attr="invitation-send">{t('invite.submit')}</form.SubmitButton>
            </form.AppForm>
          </div>
        </form>

        <Arrival>
          {failed && <LoadError title={t('invite.errors.loadFailed')} onRetry={load} />}
        </Arrival>
        <Arrival>
          {invitations.length > 0 && (
            <section className="flex flex-col gap-2" aria-labelledby="open-invitations">
              <SectionLabel as="h3" id="open-invitations">
                {t('invite.open')}
              </SectionLabel>
              <ItemList as="ul">
                <PresentRows>
                  {invitations.map(({ id, email, roleSlug, expiresAt }) => (
                    <Item as="li" key={id} data-testid="open-invitation">
                      <ItemContent>
                        <ItemTitle className="truncate">{email}</ItemTitle>
                        <ItemDescription>
                          {t('invite.openLine', { role: officeRoleName(roleSlug, t, roles.find(({ slug }) => slug === roleSlug)?.name), date: formatDate(expiresAt, locale) })}
                        </ItemDescription>
                      </ItemContent>
                    </Item>
                  ))}
                </PresentRows>
              </ItemList>
            </section>
          )}
        </Arrival>
      </CardContent>
    </Card>
  )
}
