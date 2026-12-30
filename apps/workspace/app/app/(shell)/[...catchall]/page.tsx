import { notFound } from 'next/navigation'

/** An address nobody serves ends beside the menu, not outside of the app. */
export default function MissingPage(): never {
  notFound()
}
