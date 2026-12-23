import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { REF_COOKIE, attach } from '@/lib/ambassador/attach'

export async function middleware(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const { data: { user } } = await supabase.auth.getUser()

  // Ambassador program: a signed-in visit carrying an ambassador's code (lib/ambassador/attach.ts) makes a new account
  // that ambassador's client; the cookie goes either way. Only requests with the cookie do any work.
  const ref = request.cookies.get(REF_COOKIE)?.value
  if (user && ref) {
    await attach(user.id, ref, request.nextUrl.searchParams.get('app')).catch(() => false)
    supabaseResponse.cookies.delete(REF_COOKIE)
  }

  // Protected routes — redirect to login if not authenticated
  if (!user && (request.nextUrl.pathname.startsWith('/account') || request.nextUrl.pathname.startsWith('/admin'))) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    return NextResponse.redirect(url)
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
