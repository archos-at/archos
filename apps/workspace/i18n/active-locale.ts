import { LOCALE_COOKIE, defaultLocale, isLocale, resolveLocale, type Locale } from './config'

export function getActiveLocale(): Locale {
  if (typeof document === 'undefined') return defaultLocale
  const pageLang = document.documentElement.lang
  if (isLocale(pageLang)) return pageLang
  const cookies = document.cookie.split(';').map((pair) => pair.trim())
  const read = (name: string) => cookies.find((pair) => pair.startsWith(`${name}=`))?.slice(name.length + 1)
  const value = read(LOCALE_COOKIE)
  return resolveLocale(value ? decodeURIComponent(value) : undefined)
}
