'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabase'

// Every open Printavo invoice that has DTF on it, checked against what has been submitted here.
// The point: see what has NOT been submitted before the job is standing at the heat press.

type Open = { number: string; customer: string | null; job: string | null; owner: string | null; status: string | null; due: string | null; pieces: number | null; transfers: number; details: string[]; url: string | null }
type Sub = { jobs: number; files: number; qty: number; batched: number; last: string; by: string }

const digits = (s: string) => (s || '').replace(/[^0-9]/g, '')
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' })
const nice = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' })
const daysUntil = (iso: string) => Math.round((new Date(`${iso}T12:00:00Z`).getTime() - new Date(`${today()}T12:00:00Z`).getTime()) / 86400000)

export default function NotSubmittedPage() {
  const [open, setOpen] = useState<Open[]>([])
  const [subs, setSubs] = useState<Record<string, Sub>>({})
  const [asOf, setAsOf] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [problem, setProblem] = useState('')
  const [search, setSearch] = useState('')
  const [rep, setRep] = useState('')
  const [showDone, setShowDone] = useState(false)

  const load = async () => {
    setLoading(true); setProblem('')
    try {
      const res = await fetch('/api/open-invoices', { cache: 'no-store' })
      const data = await res.json()
      if (!res.ok || !data.ok) throw new Error(data?.error || 'failed')
      const invoices: Open[] = data.invoices || []
      setAsOf(data.as_of || null)

      // What has been submitted here, by invoice number. Read in pages so nothing is cut off.
      const since = new Date(Date.now() - 200 * 86400000).toISOString()
      const jobs: { id: string; invoice_number: string; status: string; created_at: string; submitter_name: string }[] = []
      for (let from = 0; ; from += 1000) {
        const { data: page, error } = await supabase.from('jobs').select('id, invoice_number, status, created_at, submitter_name').gte('created_at', since).order('created_at', { ascending: true }).range(from, from + 999)
        if (error) throw error
        jobs.push(...(page || []))
        if (!page || page.length < 1000) break
      }
      const wanted = new Set(invoices.map(i => digits(i.number)))
      const mine = jobs.filter(j => wanted.has(digits(j.invoice_number)))
      const items: { id: string; job_id: string; quantity: number; archived: boolean }[] = []
      for (let i = 0; i < mine.length; i += 150) {
        const { data: page, error } = await supabase.from('job_items').select('id, job_id, quantity, archived').in('job_id', mine.slice(i, i + 150).map(j => j.id))
        if (error) throw error
        items.push(...(page || []))
      }
      const live = items.filter(i => !i.archived)
      const batched = new Set<string>()
      for (let i = 0; i < live.length; i += 150) {
        const { data: page, error } = await supabase.from('batch_items').select('job_item_id').in('job_item_id', live.slice(i, i + 150).map(x => x.id))
        if (error) throw error
        for (const b of page || []) batched.add(b.job_item_id)
      }
      const out: Record<string, Sub> = {}
      for (const j of mine) {
        const n = digits(j.invoice_number)
        const its = live.filter(i => i.job_id === j.id)
        const s = out[n] || { jobs: 0, files: 0, qty: 0, batched: 0, last: j.created_at, by: j.submitter_name }
        s.jobs += 1; s.files += its.length; s.qty += its.reduce((a, i) => a + (i.quantity || 0), 0); s.batched += its.filter(i => batched.has(i.id)).length
        if (j.created_at >= s.last) { s.last = j.created_at; s.by = j.submitter_name }
        out[n] = s
      }
      setOpen(invoices); setSubs(out)
    } catch (err) {
      console.error('Not submitted list error:', err)
      setProblem('The list could not be loaded. Try Refresh. If it keeps happening, tell Jordan.')
    }
    setLoading(false)
  }
  useEffect(() => { load() }, [])

  const reps = useMemo(() => [...new Set(open.map(o => o.owner || '').filter(Boolean))].sort(), [open])
  const match = (o: Open) => {
    const q = search.trim().toLowerCase()
    if (rep && o.owner !== rep) return false
    if (!q) return true
    return `${o.number} ${o.customer || ''} ${o.job || ''} ${o.owner || ''}`.toLowerCase().includes(q)
  }
  // "Submitted" means at least one file with a quantity is in the DTF Manager for that invoice.
  const isIn = (o: Open) => (subs[digits(o.number)]?.files || 0) > 0
  const missing = open.filter(o => !isIn(o)).filter(match)
  const done = open.filter(isIn).filter(match)
  const late = missing.filter(o => o.due && daysUntil(o.due) < 0).length
  const soon = missing.filter(o => o.due && daysUntil(o.due) >= 0 && daysUntil(o.due) <= 3).length

  const dueCell = (o: Open) => {
    if (!o.due) return <span className="text-gray-500">No date</span>
    const d = daysUntil(o.due)
    return (
      <span>
        {nice(o.due)}{' '}
        {d < 0 ? <span className="ml-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-red-900/50 text-red-300 border border-red-700/50">{-d} day{d === -1 ? '' : 's'} late</span>
          : d <= 3 ? <span className="ml-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-yellow-900/40 text-yellow-300 border border-yellow-700/50">{d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : `In ${d} days`}</span> : null}
      </span>
    )
  }

  const row = (o: Open, submitted: boolean) => {
    const s = subs[digits(o.number)]
    return (
      <div key={o.number} className="bg-gray-900 border border-gray-800 rounded-xl p-4 flex flex-col md:flex-row md:items-center gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            {o.url ? <a href={o.url} target="_blank" rel="noreferrer" className="text-lg font-bold text-orange-400 hover:underline">#{o.number}</a> : <span className="text-lg font-bold">#{o.number}</span>}
            <span className="font-medium truncate">{o.customer}</span>
            {o.job && <span className="text-sm text-gray-400 truncate">{o.job}</span>}
          </div>
          <div className="mt-1 text-sm text-gray-400 flex flex-wrap gap-x-4 gap-y-1">
            <span>Rep: <span className="text-gray-200">{o.owner || 'Nobody'}</span></span>
            <span>Due: <span className="text-gray-200">{dueCell(o)}</span></span>
            <span>{o.pieces ?? 0} pieces on the invoice</span>
            <span>{o.transfers} DTF location{o.transfers === 1 ? '' : 's'}</span>
          </div>
          <div className="mt-1 text-xs text-gray-500 truncate">{o.status}{o.details?.length ? ` · ${o.details.join(' | ')}` : ''}</div>
          {submitted && s && <div className="mt-1 text-xs text-green-400">In the DTF Manager: {s.files} file{s.files === 1 ? '' : 's'}, {s.qty} transfer{s.qty === 1 ? '' : 's'}, {s.batched} of {s.files} in a batch. Last sent by {s.by}.</div>}
        </div>
        {!submitted && <Link href={`/submit?invoice=${encodeURIComponent(o.number)}`} className="shrink-0 px-4 py-2 bg-orange-500 text-white rounded-lg text-sm font-semibold hover:bg-orange-600 text-center">Submit this one</Link>}
      </div>
    )
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="flex items-center justify-between mb-2">
        <h1 className="text-2xl font-bold">Not Submitted</h1>
        <button onClick={load} className="px-3 py-1.5 bg-gray-800 border border-gray-700 rounded-lg text-sm text-gray-300 hover:bg-gray-700">Refresh</button>
      </div>
      <p className="text-gray-400 text-sm mb-6">Every open invoice in Printavo with a DTF transfer on it that has nothing in the DTF Manager yet. Soonest due first. An invoice drops off this list by itself once its DTF is submitted.{asOf ? ` Printavo last read ${new Date(asOf).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.` : ''}</p>

      {problem && <div className="mb-6 p-4 bg-red-900/30 border border-red-700/50 rounded-xl text-red-200 text-sm">{problem}</div>}

      {!loading && !problem && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-4"><div className="text-3xl font-bold text-orange-400">{missing.length}</div><div className="text-sm text-gray-400">not submitted</div></div>
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-4"><div className="text-3xl font-bold text-red-400">{late}</div><div className="text-sm text-gray-400">of those already late</div></div>
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-4"><div className="text-3xl font-bold text-yellow-300">{soon}</div><div className="text-sm text-gray-400">due in 3 days or less</div></div>
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-4"><div className="text-3xl font-bold text-green-400">{done.length}</div><div className="text-sm text-gray-400">open and submitted</div></div>
        </div>
      )}

      <div className="flex flex-col md:flex-row gap-3 mb-6">
        <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Find an invoice number, customer or job"
          className="flex-1 px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-sm text-white placeholder-gray-500 focus:outline-none focus:border-orange-500" />
        <select value={rep} onChange={e => setRep(e.target.value)} className="px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-sm text-white focus:outline-none focus:border-orange-500">
          <option value="">Every rep</option>
          {reps.map(r => <option key={r} value={r}>{r}</option>)}
        </select>
      </div>

      {loading ? <div className="text-center py-12 text-gray-500">Loading...</div> : !problem && (
        <>
          {missing.length === 0
            ? <div className="text-center py-12 text-gray-400 bg-gray-900 border border-gray-800 rounded-xl">Nothing is waiting. Every open DTF invoice{search || rep ? ' that matches' : ''} has been submitted.</div>
            : <div className="space-y-3">{missing.map(o => row(o, false))}</div>}

          <button onClick={() => setShowDone(!showDone)} className="mt-8 text-sm text-gray-400 hover:text-white">{showDone ? 'Hide' : 'Show'} the {done.length} open invoice{done.length === 1 ? '' : 's'} already submitted</button>
          {showDone && <div className="space-y-3 mt-3">{done.map(o => row(o, true))}</div>}
        </>
      )}
    </div>
  )
}
