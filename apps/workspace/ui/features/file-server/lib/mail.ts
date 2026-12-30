export interface Mail {
  subject: string
  body: string
}

/** A page may open the mail program only from a press. */
export function openMail({ subject, body }: Mail): void {
  const mail = document.createElement('a')
  mail.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
  mail.click()
}
