import { clientAddress } from '@/lib/limits/client-address'

export const clientOf = (request: Request): string =>
  clientAddress(request.headers.get('x-forwarded-for')) || request.headers.get('x-real-ip')?.trim() || 'unknown'
