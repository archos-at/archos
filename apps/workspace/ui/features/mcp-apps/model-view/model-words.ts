import { useMemo } from 'react'
import { useLocale, useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import { mcpApps } from '@/i18n/dictionaries/en/mcp-apps'
import { plainType, type Fact } from './model-of-result'

type TypeName = keyof typeof mcpApps.modelView.type
type FactName = keyof typeof mcpApps.modelView.fact

const isType = (name: string): name is TypeName => name in mcpApps.modelView.type
const isFact = (name: string): name is FactName => name in mcpApps.modelView.fact

/** An IFC name in the person's words, and a figure in the way their language writes it. An unknown name stays as the model has it. */
export function useModelWords(areaUnit = 'm²') {
  const t = useTranslations(mcpAppsCopy)
  const { locale } = useLocale()
  return useMemo(() => {
    const figures = new Intl.NumberFormat(locale === 'de' ? 'de-AT' : 'en-GB', { maximumFractionDigits: 2, useGrouping: false })
    const areas = new Intl.NumberFormat(locale === 'de' ? 'de-AT' : 'en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    return {
      type: (ifcType: string): string => {
        const plain = plainType(ifcType)
        return isType(plain) ? t(`modelView.type.${plain}`) : plain.replace(/([a-z])([A-Z])/g, '$1 $2')
      },
      area: (value: number): string => `${areas.format(value)} ${areaUnit}`,
      fact: ({ name, value, unit }: Fact) => ({
        name: isFact(name) ? t(`modelView.fact.${name}`) : name,
        value: typeof value === 'boolean' ? t(value ? 'modelView.yes' : 'modelView.no') : [typeof value === 'number' ? figures.format(value) : value, unit].filter(Boolean).join(' '),
      }),
    }
  }, [t, locale, areaUnit])
}
