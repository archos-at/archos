import type { Exposure } from './exposure.config'
import { HELD_MAIL, OFFERED, SENSITIVE, withheldAs } from './exposure-presets'

export const MAIL_EXPOSURE = {
  'inbound-mail-change#address-create': OFFERED,
  'inbound-mail-change#address-delete': OFFERED,
  'inbound-mail-change#address-forwards': OFFERED,
  'mail-get#address': OFFERED,
  'inbound-mail-change#address-rotate': OFFERED,
  'inbound-mail-change#dismiss': OFFERED,
  'inbound-mail-change#file': OFFERED,
  'mail-get#held-one': OFFERED,
  'mail-get#held': OFFERED,
  'mail-get#held-original': withheldAs(
    'evidence',
    'the original message as received, kept as proof of what was sent; no model reads it, a person downloads it in the app',
  ),
  'mail-get#held-part': HELD_MAIL,
  'inbound-mail-change#report': {
    office: false,
    reason:
      'warns colleagues in their inbox that a mail is fraud; only a person who read the mail makes that call, never an agent or an outside one a mail could steer',
  },
  'inbound-mail-change#restore': OFFERED,
  'mail-get#held-text': HELD_MAIL,
  'mail-thread-change#import-cancel': OFFERED,
  'mail-thread-change#import-complete': OFFERED,
  'mail-get#import': OFFERED,
  'mail-get#imports': OFFERED,
  'mail-thread-change#import-part': OFFERED,
  'mail-thread-change#import-start': OFFERED,
  'mail-thread-change#detach': OFFERED,
  'mail-get#thread-original': withheldAs(
    'evidence',
    'a filed message as received, kept as proof of what was sent; no model reads it, a person downloads it in the app',
  ),
  'control-change#thread-follow': SENSITIVE,
  'mail-get#thread': OFFERED,
  'mail-get#threads': OFFERED,
  'mail-thread-change#unfollow': OFFERED,
  'mail-get#parties': OFFERED,
  'inbound-mail-change#party-address-create': OFFERED,
  'inbound-mail-change#party-address-delete': OFFERED,
  'inbound-mail-change#party-create': OFFERED,
  'inbound-mail-change#party-delete': OFFERED,
  'inbound-mail-change#party-update': OFFERED,
} as const satisfies Record<string, Exposure>
