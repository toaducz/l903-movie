import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { verifySupabaseJwt } from '@/lib/verify-supabase-jwt'
import { safeNextPath } from '@/lib/safe-next-path'

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|riv|favicon.ico).*)']
}

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
  auth: {
    persistSession: false
  }
})

// Legacy JWT secret (Supabase Dashboard → Project Settings → API → JWT Secret).
// Có secret → verify token tại chỗ, không tốn round-trip tới Supabase mỗi lần chuyển trang.
const JWT_SECRET = process.env.SUPABASE_JWT_SECRET

// Fallback khi chưa có secret: nhớ token đã được Supabase xác nhận trong ít phút
const VERIFIED_TTL_MS = 5 * 60 * 1000
const MAX_CACHE_ENTRIES = 500
const verifiedTokens = new Map<string, number>()

async function isValidAccessToken(token: string): Promise<boolean> {
  if (JWT_SECRET) {
    return (await verifySupabaseJwt(token, JWT_SECRET)) !== null
  }

  const cachedUntil = verifiedTokens.get(token)
  if (cachedUntil && cachedUntil > Date.now()) return true

  const { data, error } = await supabase.auth.getUser(token)
  if (!data?.user || error) {
    verifiedTokens.delete(token)
    return false
  }

  if (verifiedTokens.size >= MAX_CACHE_ENTRIES) verifiedTokens.clear()
  verifiedTokens.set(token, Date.now() + VERIFIED_TTL_MS)
  return true
}

export async function middleware(req: NextRequest) {
  const token = req.cookies.get('sb-access-token')?.value
  const refreshToken = req.cookies.get('sb-refresh-token')?.value
  const isLoginPage = req.nextUrl.pathname === '/login'
  const isHomePage = req.nextUrl.pathname === '/home'

  let isAuthenticated = false
  let newSession = null

  // Verify chữ ký + hạn của token thay vì chỉ check cookie tồn tại
  if (token) {
    isAuthenticated = await isValidAccessToken(token)
  }

  // Nếu access token hết hạn / fake nhưng lại có refresh token -> thử refresh
  if (!isAuthenticated && refreshToken) {
    const { data, error } = await supabase.auth.refreshSession({ refresh_token: refreshToken })
    if (data?.session && !error) {
      isAuthenticated = true
      newSession = data.session
    }
  }

  let res = NextResponse.next()

  // Trường hợp 1: Chưa đăng nhập hợp lệ (fake token hoặc không có) mà cố vào các trang nội dung
  if (!isAuthenticated && !isLoginPage && !isHomePage) {
    // Link mời "Xem chung" → đăng nhập xong quay lại đúng link; trang khác giữ hành vi cũ
    const isInvite = req.nextUrl.pathname.startsWith('/invite/')
    const target = new URL(isInvite ? '/login' : '/home', req.url)
    if (isInvite) target.searchParams.set('next', req.nextUrl.pathname)
    res = NextResponse.redirect(target)
  }
  // Trường hợp 2: Đã đăng nhập mà cố vào lại trang login
  else if (isAuthenticated && isLoginPage) {
    res = NextResponse.redirect(new URL(safeNextPath(req.nextUrl.searchParams.get('next')) ?? '/', req.url))
  }

  // Ghi lại token mới nếu vừa refresh thành công trong middleware
  if (newSession) {
    res.cookies.set('sb-access-token', newSession.access_token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: newSession.expires_in
    })
    res.cookies.set('sb-refresh-token', newSession.refresh_token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24 * 7 // 7 ngày
    })
  }

  return res
}
