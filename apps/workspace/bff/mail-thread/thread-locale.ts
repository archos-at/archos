import 'server-only'

import type { AuthorizedSession } from '@/lib/auth/types'
import { personLocale } from '@/lib/user-preferences/person-locale'
import type { MailThreadLocale } from './mail-thread-vocabulary'

export const newThreadLocaleFor = (session: AuthorizedSession): Promise<MailThreadLocale> => personLocale(session)
