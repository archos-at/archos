export const isRequestId = (id: string | null | undefined): id is string => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)

export const lawMapHref = (countryId: string, requestId?: string | null): string => `/app/platform/countries/${countryId.toLowerCase()}/map${requestId ? `?request=${encodeURIComponent(requestId)}` : ''}`
