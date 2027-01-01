import identity from '@/shared/brand/identity.json'

export const PRODUCT_NAME: string = identity.name

export const CONTACT_EMAIL: string = identity.email

export const OPERATOR = `${identity.legalEntity}, ${identity.street}, ${identity.postalCode} ${identity.city}`

/** The party an office asks for what only the provider of its workspace decides, with how to reach them. */
export const WORKSPACE_PROVIDER = `the provider of this office’s ${PRODUCT_NAME} workspace (${CONTACT_EMAIL})`

const PRODUCT_NAME_TOKEN = /\{productName\}/g

export function withProductName<T>(dictionary: T): T {
  if (typeof dictionary === 'string') return dictionary.replace(PRODUCT_NAME_TOKEN, PRODUCT_NAME) as T
  if (Array.isArray(dictionary)) return dictionary.map(withProductName) as T
  if (dictionary && typeof dictionary === 'object') {
    return Object.fromEntries(
      Object.entries(dictionary).map(([key, value]) => [key, withProductName(value)]),
    ) as T
  }
  return dictionary
}

export const BRAND_MARK = {
  viewBox: '12 13.36 72 69.28',
  aspect: 72 / 69.28,
  path: 'M44 13.36L60 22.6L60 45.69L44 36.45L12 54.93L12 31.83ZM52 82.64L36 73.4L36 50.31L52 59.55L84 41.07L84 64.17Z',
} as const
