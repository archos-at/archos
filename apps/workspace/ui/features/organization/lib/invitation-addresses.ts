import { z } from 'zod'

export const MAX_INVITATIONS_AT_ONCE = 50

const IN_BRACKETS = /<([^<>]*)>/

/** The addresses in a pasted line: apart by comma, semicolon or space, or as a mail program writes them, `Name <address>`. */
export function invitationAddresses(text: string): string[] {
  const written = text.split(/[,;\n]+/).flatMap((part) => {
    const inBrackets = IN_BRACKETS.exec(part)?.[1]
    return inBrackets === undefined ? part.split(/\s+/) : [inBrackets]
  })
  return [...new Set(written.map((address) => address.trim().toLowerCase()).filter(Boolean))]
}

export const isAddress = (text: string): boolean => z.email().safeParse(text).success
