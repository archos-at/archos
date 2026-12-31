'use client'

import type { JSX, Ref } from 'react'
import { Bell, BellOff, Info, Monitor, Smartphone, Tablet, X } from 'lucide-react'

import { PresentRows } from '@/components/motion/presence-list'
import { Arrival } from '@/components/motion/height-arrival'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Item, ItemActions, ItemContent, ItemDescription, ItemList, ItemMedia, ItemTitle } from '@/components/ui/item'
import { LoadError } from '@/components/ui/load-error'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useLocale, useTranslations } from '@/i18n'
import { notificationsCopy } from '@/i18n/namespaces/notifications'
import { formatRelativeTime } from '@/lib/format'
import type { PushDeviceView } from '@/lib/push/types'
import { usePushNotifications, type UsePushNotificationsResult } from '../hooks/use-push-notifications'
import { InboxRuleRows } from './inbox-rule-rows'

export function NotificationSettings(): JSX.Element {
  return <NotificationSettingsView push={usePushNotifications()} />
}

function DeviceIcon({ label }: { label: string }): JSX.Element {
  const Icon = /iPhone|Android-Smartphone/.test(label) ? Smartphone : /iPad|Android-Tablet/.test(label) ? Tablet : Monitor
  return <Icon className="size-4 text-muted-foreground" aria-hidden />
}

export function NotificationSettingsView({ push }: { push: UsePushNotificationsResult }): JSX.Element {
  const t = useTranslations(notificationsCopy)
  const { locale } = useLocale()
  const { phase } = push

  const blocked = phase === 'unsupported' || phase === 'needs-install' || phase === 'denied'
  const blockedIcon = phase === 'denied' ? BellOff : phase === 'needs-install' ? Smartphone : Info
  const BlockedIcon = blockedIcon
  const hasDevices = push.devices.length > 0

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Bell className="size-4 text-muted-foreground" aria-hidden />
          {t('title')}
        </CardTitle>
        <CardDescription>{t(phase === 'off' ? 'rules.description' : 'description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {phase === 'loading' && (
          <div className="flex flex-col gap-2" aria-busy="true">
            <Skeleton className="h-5 w-56" />
            <Skeleton className="h-4 w-full max-w-md" />
          </div>
        )}

        <Arrival>
          {blocked && (
            <Alert variant="info">
              <BlockedIcon />
              <AlertTitle className="line-clamp-none">{t(`states.${stateKey(phase)}.title`)}</AlertTitle>
              <AlertDescription>{t(`states.${stateKey(phase)}.body`)}</AlertDescription>
            </Alert>
          )}
        </Arrival>

        {phase === 'ready' && push.deviceList !== 'failed' && (
          <Field orientation="horizontal">
            <div className="flex min-w-0 flex-col gap-1">
              <FieldLabel htmlFor="push-this-device">{t('device.label')}</FieldLabel>
              <FieldDescription>
                {push.busy ? t('device.working') : t('device.hint')}
              </FieldDescription>
            </div>
            <Switch
              id="push-this-device"
              checked={push.thisDeviceOn}
              disabled={push.busy || push.deviceList === 'loading'}
              onCheckedChange={(next) => void (next ? push.enable() : push.disable())}
              aria-label={t('device.label')}
              data-attr="push-device-toggle"
            />
          </Field>
        )}

        <Arrival>
          {push.error === 'enable' && <p role="alert" className="text-sm text-error">{t('device.failed')}</p>}
        </Arrival>
        <Arrival>
          {push.error === 'remove' && <p role="alert" className="text-sm text-error">{t('device.removeFailed')}</p>}
        </Arrival>

        {phase !== 'loading' && phase !== 'off' && (
          <section aria-labelledby="push-devices-title" className="flex flex-col gap-2">
            <h3 id="push-devices-title" className="text-sm font-medium">
              {t('devices.title')}
            </h3>
            {push.deviceList === 'failed' && <LoadError title={t('devices.loadFailed')} />}
            {push.deviceList === 'loading' && <Skeleton className="h-12 w-full" />}
            {push.deviceList === 'ready' && (hasDevices ? (
              <ItemList as="ul" className="bg-card">
                <PresentRows>
                  {push.devices.map((device) => (
                    <DeviceRow
                      key={device.id}
                      device={device}
                      isThis={device.id === push.thisDeviceId}
                      locale={locale}
                      busy={push.busy}
                      onRemove={() => void push.removeDevice(device.id)}
                    />
                  ))}
                </PresentRows>
              </ItemList>
            ) : (
              <p className="text-sm text-muted-foreground">{t('devices.empty')}</p>
            ))}
          </section>
        )}

        {phase !== 'loading' && (
          <section aria-labelledby="inbox-rules-title" className="flex flex-col gap-2">
            <h3 id="inbox-rules-title" className="text-sm font-medium">
              {t('rules.title')}
            </h3>
            <InboxRuleRows push={push} />
          </section>
        )}

        {hasDevices && (
            <Field orientation="horizontal">
              <div className="flex min-w-0 flex-col gap-1">
                <FieldLabel htmlFor="push-preview">{t('preview.label')}</FieldLabel>
                <FieldDescription>{t('preview.hint')}</FieldDescription>
              </div>
              <Switch
                id="push-preview"
                checked={push.preferences.showContent}
                disabled={push.busy}
                onCheckedChange={(showContent) => void push.updatePreferences({ showContent })}
                aria-label={t('preview.label')}
              />
            </Field>
        )}
      </CardContent>
    </Card>
  )
}

function stateKey(phase: 'unsupported' | 'needs-install' | 'denied'): string {
  return phase === 'needs-install' ? 'needsInstall' : phase
}

function DeviceRow({
  ref,
  device,
  isThis,
  locale,
  busy,
  onRemove,
}: {
  ref?: Ref<HTMLElement>
  device: PushDeviceView
  isThis: boolean
  locale: string
  busy: boolean
  onRemove: () => void
}): JSX.Element {
  const t = useTranslations(notificationsCopy)
  return (
    <Item ref={ref} as="li" className="hover:bg-transparent">
      <ItemMedia>
        <DeviceIcon label={device.label} />
      </ItemMedia>
      <ItemContent>
        <ItemTitle className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 break-words">{device.label}</span>
          {isThis && <Badge variant="secondary">{t('devices.thisDevice')}</Badge>}
        </ItemTitle>
        <ItemDescription>
          {device.lastSuccessAt
            ? t('devices.lastDelivered', { time: formatRelativeTime(device.lastSuccessAt, locale) })
            : t('devices.neverDelivered')}
        </ItemDescription>
      </ItemContent>
      <ItemActions>
        <Button
          variant="ghost"
          size="icon"
          disabled={busy}
          onClick={onRemove}
          data-attr="push-device-remove"
          aria-label={t('devices.removeLabel', { device: device.label })}
        >
          <X aria-hidden />
        </Button>
      </ItemActions>
    </Item>
  )
}
