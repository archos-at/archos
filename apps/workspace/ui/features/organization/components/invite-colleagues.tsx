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
import { membersCopy } from '@/i18n/namespaces/members'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { formatDate } from '@/lib/format'
import { PROJECT_MEMBER_ROLES } from '@/lib/projects/participants-client'
import { officeRoleName } from '../lib/office-role-name'
import {
  DEFAULT_INVITATION_ROLE,
  type InvitationList,
} from '@/lib/organizations/invitation-wire'

const NO_PROJECT = 'none'
const LEAST_ROLE_THAT_CAN_ASK = 'project-contributor'
const NEW_INVITATION = { email: '', roleSlug: DEFAULT_INVITATION_ROLE, projectId: NO_PROJECT, projectRole: LEAST_ROLE_THAT_CAN_ASK }

export function InviteColleagues({ defaultEmail = '' }: { defaultEmail?: string }): JSX.Element {
  const t = useTranslations(organizationCopy)
  const tMembers = useTranslations(membersCopy)
  const { locale } = useLocale()
  const [list, setList] = useState<InvitationList | null>(null)
  const [failed, setFailed] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const schema = z.object({
    email: z.string().trim().pipe(z.email(t('invite.emailInvalid'))),
    roleSlug: z.string().min(1, t('invite.roleMissing')),
    projectId: z.string(),
    projectRole: z.enum(PROJECT_MEMBER_ROLES),
  })
  const form = useAppForm({
    defaultValues: { ...NEW_INVITATION, email: defaultEmail } as z.input<typeof schema>,
    validators: { onChange: schema },
    onSubmit: async ({ value, formApi }) => {
      setError(null)
      try {
        const { projectId, projectRole } = value
        const project = projectId === NO_PROJECT ? undefined : { id: projectId, roleSlug: projectRole }
        const { email, projects } = await sendInvitation({ email: value.email.trim(), roleSlug: value.roleSlug, project })
        if (project && projects.length === 0) toast.warning(t('invite.sentWithoutProject', { email }))
        else toast.success(t('invite.sent', { email }))
        formApi.reset(NEW_INVITATION as z.input<typeof schema>)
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
  const projects = list?.projects ?? []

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
          {projects.length > 0 && (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              <form.AppField name="projectId">
                {(field) => (
                  <field.SelectField
                    label={t('invite.project')}
                    description={field.state.value === NO_PROJECT ? undefined : t('invite.projectOpens')}
                    options={[{ value: NO_PROJECT, label: t('invite.noProject') }, ...projects.map(({ id, name }) => ({ value: id, label: name }))]}
                    containerClassName="min-w-0 flex-1"
                    triggerClassName="w-full"
                  />
                )}
              </form.AppField>
              <form.Subscribe selector={(state) => state.values.projectId !== NO_PROJECT}>
                {(chosen) =>
                  chosen && (
                    <form.AppField name="projectRole">
                      {(field) => (
                        <field.SelectField
                          label={t('invite.projectRole')}
                          description={tMembers(`roleDescriptions.${field.state.value}`)}
                          options={PROJECT_MEMBER_ROLES.map((role) => ({ value: role, label: tMembers(`roles.${role}`) }))}
                          containerClassName="sm:w-56"
                          triggerClassName="w-full"
                        />
                      )}
                    </form.AppField>
                  )
                }
              </form.Subscribe>
            </div>
          )}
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
                  {invitations.map(({ id, email, roleSlug, expiresAt, projects: opening }) => (
                    <Item as="li" key={id} data-testid="open-invitation">
                      <ItemContent>
                        <ItemTitle className="truncate">{email}</ItemTitle>
                        <ItemDescription>
                          {t('invite.openLine', { role: officeRoleName(roleSlug, t, roles.find(({ slug }) => slug === roleSlug)?.name), date: formatDate(expiresAt, locale) })}
                        </ItemDescription>
                        {opening.length > 0 && (
                          <ItemDescription className="break-words whitespace-normal">
                            {t('invite.openProjects', {
                              projects: opening.map((project) => `${project.name} (${tMembers(`roles.${project.roleSlug}`)})`).join(', '),
                            })}
                          </ItemDescription>
                        )}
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
