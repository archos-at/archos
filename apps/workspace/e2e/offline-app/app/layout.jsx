import Link from 'next/link'
import { AuthKitProvider } from '@workos-inc/authkit-nextjs/components'

export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>
        <AuthKitProvider initialAuth={{ user: null }}>
          <nav>
            <Link href="/">Chat</Link> <Link href="/files">Documents</Link>
          </nav>
          {children}
        </AuthKitProvider>
      </body>
    </html>
  )
}
