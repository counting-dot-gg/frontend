import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { legacySearch } from './app/stats/legacy'
import { CLIENT_IP_HEADER, CLIENT_IP_KEY_HEADER, clientIdentityHeaders } from './lib/clientIdentity'

export function proxy(request: NextRequest) {
  if (request.nextUrl.pathname === '/stats') {
    const legacy = legacySearch(Object.fromEntries(request.nextUrl.searchParams))
    if (legacy !== null) {
      const url = request.nextUrl.clone()
      url.search = legacy
      return NextResponse.redirect(url, 308)
    }
    return NextResponse.next()
  }

  const headers = new Headers(request.headers)

  if (request.nextUrl.pathname.startsWith('/api/')) {
    headers.delete(CLIENT_IP_HEADER)
    headers.delete(CLIENT_IP_KEY_HEADER)
    for (const [name, value] of Object.entries(clientIdentityHeaders(request.headers))) {
      headers.set(name, value)
    }
    return NextResponse.next({ request: { headers } })
  }

  headers.set('x-pathname', request.nextUrl.pathname)
  return NextResponse.next({ request: { headers } })
}

export const config = {
  matcher: ['/thread/:path*', '/api/:path*', '/stats'],
}
