import { useState, useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Sparkles, Loader2, ChevronDown, ChevronRight, Truck, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { leaseInvoicesApi } from '@/api/leaseInvoices'
import { clientsApi } from '@/api/clients'
import { tenantsApi } from '@/api/superadmin'
import type { LeaseInvoicePrefill, LeaseInvoice } from '@/types'
import { cn } from '@/lib/utils'

const GST_SLABS = [0, 9, 12, 18, 36]

function fmt(n: number) {
  return n.toLocaleString('en-IN', { maximumFractionDigits: 2 })
}

interface LineItem {
  assignmentId?: number
  leaseId?: number
  leaseNumber?: string
  registrationNumber: string
  vehicleType?: string
  description: string
  days: number
  rate: number
  amount: number
  alreadyInvoiced: boolean
  invoicedInvoiceNumber?: string
}

interface Props {
  open: boolean
  onClose: () => void
  editInvoice?: LeaseInvoice   // present = full add-style edit (DRAFT only)
}

// Live lease-invoice preview — mirrors the saved lease invoice print layout.
// Figures are computed from the form state (preview estimate).
function LeaseInvoicePreview({
  tenant, clientName, clientState, invoiceDate, dueDate, from, to, items,
  isIntraState, cgstPct, sgstPct, igstPct, subtotal, cgstAmt, sgstAmt, igstAmt, roundOff, total,
}: {
  tenant?: import('@/types').Tenant
  clientName?: string
  clientState?: string
  invoiceDate?: string
  dueDate?: string
  from?: string
  to?: string
  items: LineItem[]
  isIntraState: boolean
  cgstPct: number; sgstPct: number; igstPct: number
  subtotal: number; cgstAmt: number; sgstAmt: number; igstAmt: number
  roundOff: number; total: number
}) {
  const fmtDate = (d?: string) =>
    d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'
  return (
    <div className="w-full bg-white rounded-lg shadow-sm border text-[11px] text-gray-800 p-5 self-start">
      <div className="flex items-start justify-between gap-3 border-b pb-3">
        <div className="min-w-0">
          <div className="text-sm font-bold text-feros-navy truncate">{tenant?.companyName ?? 'Your Company'}</div>
          {tenant?.address && <div className="text-gray-500 leading-tight">{tenant.address}</div>}
          <div className="text-gray-500 leading-tight">{[tenant?.city, tenant?.state, tenant?.pincode].filter(Boolean).join(', ')}</div>
          {tenant?.gstin && <div className="text-gray-500">GSTIN: {tenant.gstin}</div>}
        </div>
        <div className="text-right shrink-0">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-amber-600">Preview</div>
          <div className="text-xs font-bold text-gray-700">LEASE INVOICE</div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 py-3 border-b">
        <div>
          <div className="text-[10px] uppercase tracking-wide text-gray-400">Bill To</div>
          <div className="font-semibold">{clientName ?? '—'}</div>
          {clientState && <div className="text-gray-500">{clientState}</div>}
        </div>
        <div className="text-right space-y-0.5">
          <div><span className="text-gray-400">Invoice Date: </span>{fmtDate(invoiceDate)}</div>
          <div><span className="text-gray-400">Due Date: </span>{fmtDate(dueDate)}</div>
          {(from || to) && <div><span className="text-gray-400">Period: </span>{fmtDate(from)} – {fmtDate(to)}</div>}
        </div>
      </div>

      <table className="w-full mt-3">
        <thead>
          <tr className="text-[10px] uppercase tracking-wide text-gray-400 border-b">
            <th className="text-left py-1.5 font-medium">Vehicle</th>
            <th className="text-right py-1.5 font-medium">Days</th>
            <th className="text-right py-1.5 font-medium">Rate</th>
            <th className="text-right py-1.5 font-medium">Amount</th>
          </tr>
        </thead>
        <tbody>
          {items.length === 0 ? (
            <tr><td colSpan={4} className="py-6 text-center text-gray-400">Select vehicles to build the invoice…</td></tr>
          ) : items.map(it => (
            <tr key={it.assignmentId ?? it.registrationNumber} className="border-b last:border-0">
              <td className="py-1.5 font-medium text-feros-navy">{it.registrationNumber}</td>
              <td className="py-1.5 text-right text-gray-600">{it.days}</td>
              <td className="py-1.5 text-right text-gray-600 tabular-nums">₹{fmt(it.rate)}</td>
              <td className="py-1.5 text-right tabular-nums">₹{fmt(it.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-3 ml-auto w-full max-w-[220px] space-y-1">
        <div className="flex justify-between"><span className="text-gray-500">Subtotal</span><span className="tabular-nums">₹{fmt(subtotal)}</span></div>
        {isIntraState ? (cgstPct > 0 || sgstPct > 0) && (
          <>
            <div className="flex justify-between"><span className="text-gray-500">CGST ({cgstPct}%)</span><span className="tabular-nums">₹{fmt(cgstAmt)}</span></div>
            <div className="flex justify-between"><span className="text-gray-500">SGST ({sgstPct}%)</span><span className="tabular-nums">₹{fmt(sgstAmt)}</span></div>
          </>
        ) : igstPct > 0 && (
          <div className="flex justify-between"><span className="text-gray-500">IGST ({igstPct}%)</span><span className="tabular-nums">₹{fmt(igstAmt)}</span></div>
        )}
        {roundOff !== 0 && (
          <div className="flex justify-between"><span className="text-gray-500">Round Off</span><span className="tabular-nums">{roundOff > 0 ? '+' : ''}₹{fmt(roundOff)}</span></div>
        )}
        <div className="flex justify-between pt-1.5 border-t text-sm font-bold text-feros-navy">
          <span>Grand Total</span><span className="tabular-nums">₹{fmt(total)}</span>
        </div>
      </div>
    </div>
  )
}

/**
 * Client-first lease invoice — one invoice across vehicles from ALL the client's leases.
 * Grouped by lease (Orders-style). A lease-vehicle already billed for the period shows a
 * green "Invoiced" lock and can't be selected again (frees up once that invoice is cancelled).
 */
export function CreateLeaseInvoiceDrawer({ open, onClose, editInvoice }: Props) {
  const qc = useQueryClient()
  const today = new Date().toISOString().slice(0, 10)
  const isEdit = !!editInvoice

  const [clientId, setClientId]       = useState<number | undefined>(undefined)
  const [from, setFrom]               = useState('')
  const [to, setTo]                   = useState(today)
  const [invoiceDate, setInvoiceDate] = useState(today)
  const [dueDate, setDueDate]         = useState('')
  const [gstSlab, setGstSlab]         = useState(18)
  const [roundOff, setRoundOff]       = useState(0)
  const [notes, setNotes]             = useState('')
  const [items, setItems]             = useState<LineItem[]>([])
  const [checked, setChecked]         = useState<Set<number>>(new Set()) // keyed by assignmentId
  const [expanded, setExpanded]       = useState<Set<number>>(new Set()) // keyed by leaseId
  const [subTab, setSubTab]           = useState<'available' | 'invoiced'>('available')
  const [prefillLoaded, setPrefillLoaded] = useState(false)

  const { data: clientsRes } = useQuery({
    queryKey: ['clients-all'],
    queryFn: () => clientsApi.getAll({ size: 1000 }),
    enabled: open,
  })
  const { data: tenantRes } = useQuery({
    queryKey: ['my-tenant'],
    queryFn: () => tenantsApi.getMy(),
    enabled: open,
  })

  const clients = clientsRes?.data?.content ?? []
  const clientOptions = clients.filter(c => c.isActive).map(c => ({ value: String(c.id), label: c.clientName }))
  const selectedClient = clients.find(c => c.id === clientId)
  const tenantState = tenantRes?.data?.state ?? ''
  const clientState = selectedClient?.stateName ?? ''
  const isIntraState = !!(tenantState && clientState && tenantState === clientState)

  useEffect(() => {
    if (!open) {
      setClientId(undefined); setFrom(''); setTo(today); setInvoiceDate(today); setDueDate('')
      setGstSlab(18); setRoundOff(0); setNotes(''); setItems([]); setChecked(new Set()); setExpanded(new Set()); setSubTab('available'); setPrefillLoaded(false)
      return
    }
    // Edit mode: prefill everything from the invoice's stored lines (no re-fetch).
    if (editInvoice) {
      setClientId(editInvoice.clientId)
      setFrom(editInvoice.billingPeriodStart?.slice(0, 10) ?? '')
      setTo(editInvoice.billingPeriodEnd?.slice(0, 10) ?? today)
      setInvoiceDate(editInvoice.invoiceDate?.slice(0, 10) ?? today)
      setDueDate(editInvoice.dueDate?.slice(0, 10) ?? '')
      setGstSlab(Number(editInvoice.igstPercentage) > 0
        ? Number(editInvoice.igstPercentage)
        : Number(editInvoice.cgstPercentage ?? 0) + Number(editInvoice.sgstPercentage ?? 0))
      setRoundOff(Number(editInvoice.roundOff ?? 0))
      setNotes(editInvoice.notes ?? '')
      const mapped: LineItem[] = (editInvoice.items ?? []).map(it => ({
        assignmentId: it.leaseVehicleAssignmentId,
        registrationNumber: it.registrationNumber ?? '',
        description: it.description ?? '',
        days: Number(it.days ?? 0),
        rate: Number(it.rate ?? 0),
        amount: Number(it.amount ?? 0),
        alreadyInvoiced: false,
      }))
      setItems(mapped)
      setChecked(new Set(mapped.map(m => m.assignmentId).filter((v): v is number => !!v)))
      setExpanded(new Set())
      setSubTab('available')
      setPrefillLoaded(true)
    }
  }, [open, editInvoice])

  async function loadPrefill() {
    if (!clientId) { toast.error('Select a client first'); return }
    if (!from || !to) { toast.error('Select billing period first'); return }
    if (to > today) { toast.error('End date cannot be in the future'); return }
    try {
      const res = await leaseInvoicesApi.prefillByClient(clientId, from, to)
      const prefills: LeaseInvoicePrefill[] = res.data ?? []
      if (prefills.length === 0) { toast.error('No lease vehicles for this client in this period'); return }
      const mapped: LineItem[] = prefills.map(p => ({
        assignmentId: p.assignmentId,
        leaseId: p.leaseId,
        leaseNumber: p.leaseNumber,
        registrationNumber: p.registrationNumber,
        vehicleType: p.vehicleType,
        description: `${p.registrationNumber}${p.vehicleType ? ' – ' + p.vehicleType : ''} (${p.daysInPeriod} days)`,
        days: p.daysInPeriod,
        rate: p.rate,
        amount: p.suggestedAmount,
        alreadyInvoiced: !!p.alreadyInvoiced,
        invoicedInvoiceNumber: p.invoicedInvoiceNumber,
      }))
      setItems(mapped)
      // default: nothing selected — user opts in via checkboxes or "Select all"; groups start collapsed
      setChecked(new Set())
      setExpanded(new Set())
      setSubTab('available')
      setPrefillLoaded(true)
    } catch {
      toast.error('Failed to load prefill')
    }
  }

  function updateItem(assignmentId: number, field: 'days' | 'rate' | 'description', value: string | number) {
    setItems(prev => prev.map(item => {
      if (item.assignmentId !== assignmentId) return item
      const updated = { ...item, [field]: value }
      if (field === 'days' || field === 'rate') updated.amount = Number(updated.days) * Number(updated.rate)
      return updated
    }))
  }

  function toggleVehicle(assignmentId: number) {
    setChecked(prev => {
      const next = new Set(prev)
      next.has(assignmentId) ? next.delete(assignmentId) : next.add(assignmentId)
      return next
    })
  }

  function toggleLease(leaseId: number) {
    setExpanded(prev => {
      const next = new Set(prev)
      next.has(leaseId) ? next.delete(leaseId) : next.add(leaseId)
      return next
    })
  }

  const availableCount = items.filter(i => !i.alreadyInvoiced).length
  const invoicedCount  = items.filter(i => i.alreadyInvoiced).length

  // Group the active sub-tab's rows by lease, preserving order
  const activeRows = items.filter(i => subTab === 'invoiced' ? i.alreadyInvoiced : !i.alreadyInvoiced)
  const leaseGroups: { leaseId: number; leaseNumber: string; rows: LineItem[] }[] = []
  for (const it of activeRows) {
    const lid = it.leaseId ?? -1
    let g = leaseGroups.find(x => x.leaseId === lid)
    if (!g) { g = { leaseId: lid, leaseNumber: it.leaseNumber ?? '—', rows: [] }; leaseGroups.push(g) }
    g.rows.push(it)
  }

  const selectedItems = items.filter(i => i.assignmentId && checked.has(i.assignmentId) && !i.alreadyInvoiced)
  const subtotal = selectedItems.reduce((s, i) => s + Number(i.amount), 0)
  const cgstPct = isIntraState ? gstSlab / 2 : 0
  const sgstPct = isIntraState ? gstSlab / 2 : 0
  const igstPct = isIntraState ? 0 : gstSlab
  const cgstAmt = subtotal * cgstPct / 100
  const sgstAmt = subtotal * sgstPct / 100
  const igstAmt = subtotal * igstPct / 100
  const total   = subtotal + cgstAmt + sgstAmt + igstAmt + (Number(roundOff) || 0)

  const mutation = useMutation({
    mutationFn: () => {
      const payload = {
        clientId: clientId!,
        invoiceDate,
        dueDate: dueDate || undefined,
        billingPeriodStart: from,
        billingPeriodEnd: to,
        cgstPercentage: cgstPct || undefined,
        sgstPercentage: sgstPct || undefined,
        igstPercentage: igstPct || undefined,
        roundOff: Number(roundOff) || 0,
        notes: notes || undefined,
        items: selectedItems.map((item, idx) => ({
          leaseVehicleAssignmentId: item.assignmentId,
          registrationNumber: item.registrationNumber,
          description: item.description,
          days: item.days,
          rate: item.rate,
          amount: item.amount,
          sortOrder: idx,
        })),
      }
      return isEdit ? leaseInvoicesApi.update(editInvoice!.id, payload) : leaseInvoicesApi.createForClient(payload)
    },
    onSuccess: () => {
      toast.success(isEdit ? 'Invoice updated' : 'Invoice created')
      qc.invalidateQueries({ queryKey: ['lease-invoices-all'] })
      qc.invalidateQueries({ queryKey: ['lease-invoice', editInvoice?.id] })
      onClose()
    },
    onError: (e: unknown) => {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(msg ?? (isEdit ? 'Failed to update invoice' : 'Failed to create invoice'))
    },
  })

  return (
    <Sheet open={open} onOpenChange={v => !v && onClose()}>
      <SheetContent className="w-full sm:max-w-5xl p-0 flex flex-col">
        <SheetHeader className="px-6 pt-6">
          <SheetTitle>{isEdit ? `Edit Lease Invoice ${editInvoice!.invoiceNumber}` : 'New Lease Invoice'}</SheetTitle>
        </SheetHeader>

        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* ── Live invoice preview (left) ── */}
          <aside className="hidden lg:flex lg:w-1/2 border-r bg-gray-100/70 overflow-y-auto p-6">
            <LeaseInvoicePreview
              tenant={tenantRes?.data}
              clientName={selectedClient?.clientName}
              clientState={clientState}
              invoiceDate={invoiceDate}
              dueDate={dueDate}
              from={from}
              to={to}
              items={selectedItems}
              isIntraState={isIntraState}
              cgstPct={cgstPct} sgstPct={sgstPct} igstPct={igstPct}
              subtotal={subtotal} cgstAmt={cgstAmt} sgstAmt={sgstAmt} igstAmt={igstAmt}
              roundOff={Number(roundOff) || 0} total={total}
            />
          </aside>

          <div className="flex-1 lg:w-1/2 overflow-y-auto px-6 py-5 space-y-5">
          {/* Client */}
          <div>
            <Label>Client *</Label>
            {isEdit ? (
              <Input value={editInvoice!.clientName} readOnly className="mt-1 bg-gray-100 text-gray-700 cursor-not-allowed" />
            ) : (
              <SearchableSelect
                className="mt-1"
                value={clientId ? String(clientId) : ''}
                onValueChange={v => { setClientId(v ? Number(v) : undefined); setPrefillLoaded(false); setItems([]) }}
                options={clientOptions}
                placeholder="Select client…"
              />
            )}
          </div>

          {/* Billing period */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Billing Period From *</Label>
              <Input type="date" value={from} max={today} readOnly={isEdit} disabled={isEdit}
                onChange={e => { setFrom(e.target.value); setPrefillLoaded(false) }}
                className={cn('mt-1', isEdit && 'bg-gray-100 text-gray-700 cursor-not-allowed')} />
            </div>
            <div>
              <Label>Billing Period To *</Label>
              <Input type="date" value={to} max={today} readOnly={isEdit} disabled={isEdit}
                onChange={e => { setTo(e.target.value); setPrefillLoaded(false) }}
                className={cn('mt-1', isEdit && 'bg-gray-100 text-gray-700 cursor-not-allowed')} />
            </div>
          </div>

          {!isEdit && (
            <Button variant="outline" size="sm" onClick={loadPrefill}
              disabled={!clientId || !from || !to} className="gap-1.5 w-full">
              <Sparkles size={14} /> Load Leases for Period
            </Button>
          )}

          {/* Leases → vehicles (grouped, split by invoiced status) */}
          {prefillLoaded && items.length > 0 && (
            <div className="space-y-2">
              {/* Sub-tabs: Not Invoiced | Already Invoiced */}
              <div className="flex gap-1 p-0.5 bg-gray-100 rounded-lg">
                <button type="button" onClick={() => setSubTab('available')}
                  className={cn('flex-1 px-3 py-1.5 rounded-md text-sm font-medium transition-colors',
                    subTab === 'available' ? 'bg-white text-feros-navy shadow-sm' : 'text-gray-500 hover:text-gray-800')}>
                  Not Invoiced ({availableCount})
                </button>
                <button type="button" onClick={() => setSubTab('invoiced')}
                  className={cn('flex-1 px-3 py-1.5 rounded-md text-sm font-medium transition-colors',
                    subTab === 'invoiced' ? 'bg-white text-green-700 shadow-sm' : 'text-gray-500 hover:text-gray-800')}>
                  Already Invoiced ({invoicedCount})
                </button>
              </div>

              {subTab === 'available' && (
                <div className="flex items-center justify-between">
                  {availableCount > 0 ? (
                    <button type="button"
                      onClick={() => setChecked(selectedItems.length === availableCount
                        ? new Set()
                        : new Set(items.filter(i => !i.alreadyInvoiced && i.assignmentId).map(i => i.assignmentId!)))}
                      className="text-xs font-medium text-feros-navy hover:underline">
                      {selectedItems.length === availableCount ? 'Deselect all' : 'Select all'}
                    </button>
                  ) : <span />}
                  <span className="text-xs text-gray-400">{selectedItems.length} selected</span>
                </div>
              )}

              {leaseGroups.length === 0 ? (
                <div className="border border-dashed border-gray-200 rounded-lg p-6 text-center text-sm text-gray-400">
                  {subTab === 'available' ? 'No un-invoiced vehicles in this period.' : 'Nothing invoiced yet for this period.'}
                </div>
              ) : (
              <div className="space-y-2">
                {leaseGroups.map(group => {
                  const isOpen = expanded.has(group.leaseId)
                  const selCount = group.rows.filter(r => r.assignmentId && checked.has(r.assignmentId) && !r.alreadyInvoiced).length
                  return (
                    <div key={group.leaseId} className="border border-gray-200 rounded-lg overflow-hidden">
                      {/* Lease header */}
                      <button type="button" onClick={() => toggleLease(group.leaseId)}
                        className="w-full flex items-center justify-between px-3 py-2.5 bg-gray-50 hover:bg-gray-100 transition-colors">
                        <div className="flex items-center gap-2">
                          {isOpen ? <ChevronDown size={15} className="text-gray-400" /> : <ChevronRight size={15} className="text-gray-400" />}
                          <span className="text-sm font-semibold text-feros-navy">{group.leaseNumber}</span>
                          <span className="text-xs text-gray-400">{group.rows.length} vehicle{group.rows.length !== 1 ? 's' : ''}</span>
                        </div>
                        {subTab === 'invoiced'
                          ? <span className="inline-flex items-center gap-1 text-xs font-medium text-green-700 bg-green-50 px-2 py-0.5 rounded"><CheckCircle2 size={12} /> Invoiced</span>
                          : <span className="text-xs text-gray-400">{selCount}/{group.rows.length} selected</span>}
                      </button>

                      {/* Vehicle rows */}
                      {isOpen && (
                        <div className="divide-y divide-gray-100">
                          {group.rows.map(row => {
                            const aid = row.assignmentId!
                            const locked = row.alreadyInvoiced
                            const isChecked = !locked && checked.has(aid)
                            return (
                              <div key={aid} className={cn('flex items-center gap-3 px-3 py-2.5', locked && 'bg-green-50/30')}>
                                <input type="checkbox" checked={isChecked} disabled={locked}
                                  onChange={() => toggleVehicle(aid)}
                                  className={cn('cursor-pointer', locked && 'cursor-not-allowed opacity-40')} />
                                <Truck size={15} className="text-gray-300 shrink-0" />
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-medium text-gray-800 truncate">{row.registrationNumber}
                                    {row.vehicleType && <span className="text-gray-400 font-normal"> · {row.vehicleType}</span>}
                                  </p>
                                  {locked ? (
                                    <span className="inline-flex items-center gap-1 text-xs font-medium text-green-700 mt-0.5">
                                      <CheckCircle2 size={11} /> Already invoiced{row.invoicedInvoiceNumber ? ` · ${row.invoicedInvoiceNumber}` : ''}
                                    </span>
                                  ) : (
                                    <div className="flex items-center gap-3 mt-1">
                                      <label className="flex items-center gap-1 text-xs text-gray-500">
                                        Days
                                        <input type="number" min={1} value={row.days} disabled={!isChecked}
                                          onChange={e => updateItem(aid, 'days', Number(e.target.value))}
                                          className="w-14 text-right border border-gray-200 rounded px-1 py-0.5 text-xs disabled:bg-gray-50 disabled:text-gray-400" />
                                      </label>
                                      <label className="flex items-center gap-1 text-xs text-gray-500">
                                        Rate
                                        <input type="number" min={0} value={row.rate} disabled={!isChecked}
                                          onChange={e => updateItem(aid, 'rate', Number(e.target.value))}
                                          className="w-20 text-right border border-gray-200 rounded px-1 py-0.5 text-xs disabled:bg-gray-50 disabled:text-gray-400" />
                                      </label>
                                    </div>
                                  )}
                                </div>
                                {!locked && <span className="text-sm font-semibold text-gray-800 shrink-0">₹{fmt(row.amount)}</span>}
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
              )}
            </div>
          )}

          {/* GST + totals */}
          {prefillLoaded && (
            <div className="space-y-3">
              <div>
                <Label>GST Rate</Label>
                <div className="flex gap-2 mt-1 flex-wrap">
                  {GST_SLABS.map(s => (
                    <button key={s} onClick={() => setGstSlab(s)}
                      className={cn('px-3 py-1.5 rounded text-sm font-medium border transition-colors',
                        gstSlab === s
                          ? 'bg-feros-navy text-white border-feros-navy'
                          : 'bg-white text-gray-600 border-gray-200 hover:border-feros-navy')}>
                      {s}%
                    </button>
                  ))}
                </div>
              </div>

              <div className={cn('text-xs px-3 py-2 rounded-md',
                isIntraState ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-700')}>
                {isIntraState
                  ? `Intra-state (${clientState}) → CGST ${cgstPct}% + SGST ${sgstPct}%`
                  : `Inter-state (${clientState || '?'} ↔ ${tenantState || '?'}) → IGST ${igstPct}%`}
              </div>

              <div className="bg-gray-50 rounded-lg p-3 space-y-1 text-sm">
                <div className="flex justify-between text-gray-600"><span>Subtotal</span><span>₹{fmt(subtotal)}</span></div>
                {isIntraState && gstSlab > 0 && <>
                  <div className="flex justify-between text-gray-600"><span>CGST {cgstPct}%</span><span>₹{fmt(cgstAmt)}</span></div>
                  <div className="flex justify-between text-gray-600"><span>SGST {sgstPct}%</span><span>₹{fmt(sgstAmt)}</span></div>
                </>}
                {!isIntraState && gstSlab > 0 && (
                  <div className="flex justify-between text-gray-600"><span>IGST {igstPct}%</span><span>₹{fmt(igstAmt)}</span></div>
                )}
                <div className="flex justify-between items-center gap-3 pt-1">
                  <span className="text-gray-600 whitespace-nowrap">Round Off (+/-)</span>
                  <Input
                    type="number"
                    step="any"
                    value={roundOff}
                    onChange={e => setRoundOff(e.target.value === '' ? 0 : Number(e.target.value))}
                    className="h-7 w-28 text-right bg-white tabular-nums"
                    placeholder="0.00"
                  />
                </div>
                <div className="flex justify-between font-bold text-gray-900 border-t border-gray-200 pt-1 mt-1">
                  <span>Total</span><span>₹{fmt(total)}</span>
                </div>
              </div>
            </div>
          )}

          {/* Invoice meta */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Invoice Date *</Label>
              <Input type="date" value={invoiceDate} max={today}
                onChange={e => setInvoiceDate(e.target.value)} className="mt-1" />
            </div>
            <div>
              <Label>Due Date</Label>
              <Input type="date" value={dueDate}
                onChange={e => setDueDate(e.target.value)} className="mt-1" />
            </div>
          </div>

          <div>
            <Label>Notes</Label>
            <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2}
              className="w-full mt-1 border border-gray-200 rounded-md px-3 py-2 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-feros-navy/30" />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
            <Button size="sm"
              disabled={!prefillLoaded || selectedItems.length === 0 || !clientId || !from || !to || !invoiceDate || mutation.isPending}
              onClick={() => mutation.mutate()}
              className="bg-feros-navy hover:bg-feros-navy/90 text-white">
              {mutation.isPending
                ? <><Loader2 size={14} className="animate-spin mr-1" />{isEdit ? 'Saving…' : 'Creating…'}</>
                : isEdit ? 'Save Changes' : 'Create Invoice'}
            </Button>
          </div>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
