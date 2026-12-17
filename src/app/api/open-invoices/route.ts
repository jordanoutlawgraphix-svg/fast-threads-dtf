import { NextResponse } from 'next/server'

// Read-only list of open Printavo invoices that have a DTF transfer on them.
// It comes from the Fast Threads dashboard, which reads every invoice. Nothing is written anywhere.
export const dynamic = 'force-dynamic'

export async function GET() {
  const url = process.env.DASHBOARD_SUPABASE_URL || ''
  const key = process.env.DASHBOARD_SUPABASE_KEY || ''
  const token = process.env.DASHBOARD_DTF_TOKEN || ''
  if (!url || !key || !token) return NextResponse.json({ ok: false, error: 'not configured' }, { status: 500 })
  try {
    const res = await fetch(`${url}/rest/v1/rpc/api_dtf_open`, {
      method: 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_token: token }),
      cache: 'no-store',
    })
    if (!res.ok) return NextResponse.json({ ok: false, error: `dashboard answered ${res.status}` }, { status: 502 })
    const data = await res.json()
    if (!data?.ok) return NextResponse.json({ ok: false, error: 'refused' }, { status: 502 })
    return NextResponse.json(data)
  } catch {
    return NextResponse.json({ ok: false, error: 'could not reach the dashboard' }, { status: 502 })
  }
}
