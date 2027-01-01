'use client'

import { type ContextType, type JSX, type ReactNode, useMemo } from 'react'
import { internal_IntlContext as WidgetIntlContext, UsersManagement } from '@workos-inc/widgets'

import { useLocale } from '@/i18n'
import { membersWidgetCopy } from '@/i18n/namespaces/members-widget'
import { interpolate } from '@/i18n/translate'

type WidgetIntl = NonNullable<ContextType<typeof WidgetIntlContext>>

const PLACEHOLDER = /\{(\w+)\}/

const PHONE_TABLE = [
  'max-sm:[&_table]:table-fixed',
  'max-sm:[&_thead_th:first-child]:!w-auto',
  'max-sm:[&_thead_th:nth-child(2)]:!w-24',
  'max-sm:[&_thead_th:last-child]:!w-11',
  'max-sm:[&_tr>:nth-child(3)]:hidden',
  'max-sm:[&_.rt-Badge]:shrink-0',
  'max-sm:[&_tbody_.rt-Flex>*]:max-w-full',
  'max-sm:[&_tbody_.rt-Flex>*]:min-w-0',
].join(' ')

function formatMessage(
  template: string,
  values: Record<string, unknown>
): string | ReactNode[] {
  const plain: Record<string, string | number> = {}
  const nodes: Record<string, ReactNode> = {}
  for (const [name, value] of Object.entries(values)) {
    if (typeof value === 'string' || typeof value === 'number') plain[name] = value
    else nodes[name] = value as ReactNode
  }
  const text = interpolate(template, plain)
  if (Object.keys(nodes).length === 0) return text
  return text.split(PLACEHOLDER).map((part, index) => (index % 2 ? nodes[part] : part))
}

export function MembersWidget({
  authToken,
}: {
  authToken: Parameters<typeof UsersManagement>[0]['authToken']
}): JSX.Element {
  const { locale } = useLocale()
  const intl = useMemo<WidgetIntl>(() => {
    const messages: Record<string, string> = membersWidgetCopy.messages[locale].messages
    return {
      locale,
      formatMessage: ((descriptor, values) =>
        formatMessage(
          messages[descriptor.id] ?? descriptor.defaultMessage,
          values ?? {}
        )) as WidgetIntl['formatMessage'],
    }
  }, [locale])

  return (
    <div className={PHONE_TABLE}>
      <WidgetIntlContext.Provider value={intl}>
        <UsersManagement authToken={authToken} />
      </WidgetIntlContext.Provider>
    </div>
  )
}
