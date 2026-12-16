import { Spinner } from '@/components/ui/loader'
import { useState } from 'react'
import LeaseInvoicesPage from '@/pages/vehicles/LeaseInvoicesPage'
import { EquipmentInvoicesPage } from '@/pages/equipment/EquipmentInvoicesPage'
import { useAuthStore } from '@/store/authStore'
import { useSubscription } from '@/context/SubscriptionContext'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import type { Resolver } from 'react-hook-form'
import { invoicesApi } from '@/api/invoices'
import { clientsApi } from '@/api/clients'
import { lrsApi } from '@/api/lrs'
import { tenantsApi } from '@/api/superadmin'
import { toast } from 'sonner'
import {
  Plus, Search, Eye, FileText,
  Receipt, TrendingUp, AlertCircle, CheckCircle2,
  Percent, CalendarDays, StickyNote, Truck, ChevronDown, ChevronRight,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { SearchableSelect } from '@/components/ui/searchable-select'
import type { Invoice, InvoiceStatus, Lr } from '@/types'
import { cn } from '@/lib/utils'

// ── Status config ─────────────────────────────────────────────────────────
const STATUS_LABELS: Record<InvoiceStatus, string> = {
  DRAFT:          'Draft',
  SENT:           'Sent',
  PARTIALLY_PAID: 'Partially Paid',
  PAID:           'Paid',
  OVERDUE:        'Overdue',
  CANCELLED:      'Cancelled',
}
const STATUS_COLORS: Record<InvoiceStatus, string> = {
  DRAFT:          'bg-gray-200 text-gray-700 hover:bg-gray-200',
  SENT:           'bg-blue-100 text-blue-700 hover:bg-blue-100',
  PARTIALLY_PAID: 'bg-amber-100 text-amber-700 hover:bg-amber-100',
  PAID:           'bg-green-100 text-green-700 hover:bg-green-100',
  OVERDUE:        'bg-red-100 text-red-700 hover:bg-red-100',
  CANCELLED:      'bg-rose-100 text-rose-700 hover:bg-rose-100',
}
export function InvoiceStatusBadge({ status }: { status: InvoiceStatus }) {
  return (
    <Badge className={cn('text-xs font-medium', STATUS_COLORS[status])}>
      {STATUS_LABELS[status]}
    </Badge>
  )
}

// ── Create Invoice Dialog ─────────────────────────────────────────────────
const TAX_SLABS = [0, 5, 12, 18, 28] as const

const inr = (n: number) =>
  `₹${(Number.isFinite(n) ? n : 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

// Live invoice preview rendered from the form state — mirrors the saved invoice print layout.
// Figures are a preview estimate; the server recomputes freight at save time.
function InvoicePreview({
  tenant, clientName, clientState, invoiceDate, dueDate, lrs,
  isIntraState, taxSlab, subtotal, taxAmount, roundOff, total,
}: {
  tenant?: import('@/types').Tenant
  clientName?: string
  clientState?: string
  invoiceDate?: string
  dueDate?: string
  lrs: Lr[]
  isIntraState: boolean
  taxSlab: number
  subtotal: number
  taxAmount: number
  roundOff: number
  total: number
}) {
  const fmtDate = (d?: string) =>
    d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'
  return (
    <div className="w-full bg-white rounded-lg shadow-sm border text-[11px] text-gray-800 p-5 self-start">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b pb-3">
        <div className="min-w-0">
          <div className="text-sm font-bold text-feros-navy truncate">{tenant?.companyName ?? 'Your Company'}</div>
          {tenant?.address && <div className="text-gray-500 leading-tight">{tenant.address}</div>}
          <div className="text-gray-500 leading-tight">
            {[tenant?.city, tenant?.state, tenant?.pincode].filter(Boolean).join(', ')}
          </div>
          {tenant?.gstin && <div className="text-gray-500">GSTIN: {tenant.gstin}</div>}
        </div>
        <div className="text-right shrink-0">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-amber-600">Preview</div>
          <div className="text-xs font-bold text-gray-700">TAX INVOICE</div>
        </div>
      </div>

      {/* Meta */}
      <div className="grid grid-cols-2 gap-3 py-3 border-b">
        <div>
          <div className="text-[10px] uppercase tracking-wide text-gray-400">Bill To</div>
          <div className="font-semibold">{clientName ?? '—'}</div>
          {clientState && <div className="text-gray-500">{clientState}</div>}
        </div>
        <div className="text-right space-y-0.5">
          <div><span className="text-gray-400">Invoice Date: </span>{fmtDate(invoiceDate)}</div>
          <div><span className="text-gray-400">Due Date: </span>{fmtDate(dueDate)}</div>
        </div>
      </div>

      {/* Line items */}
      <table className="w-full mt-3">
        <thead>
          <tr className="text-[10px] uppercase tracking-wide text-gray-400 border-b">
            <th className="text-left py-1.5 font-medium">LR #</th>
            <th className="text-left py-1.5 font-medium">Vehicle</th>
            <th className="text-left py-1.5 font-medium">Route</th>
            <th className="text-right py-1.5 font-medium">Amount</th>
          </tr>
        </thead>
        <tbody>
          {lrs.length === 0 ? (
            <tr><td colSpan={4} className="py-6 text-center text-gray-400">Select LRs to build the invoice…</td></tr>
          ) : lrs.map(lr => (
            <tr key={lr.id} className="border-b last:border-0">
              <td className="py-1.5 font-medium text-feros-navy">{lr.lrNumber}</td>
              <td className="py-1.5 text-gray-600">{lr.vehicleRegistrationNumber ?? '—'}</td>
              <td className="py-1.5 text-gray-500">{[lr.fromCity, lr.toCity].filter(Boolean).join(' → ') || '—'}</td>
              <td className="py-1.5 text-right tabular-nums">{inr(lr.billableAmount ?? 0)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Totals */}
      <div className="mt-3 ml-auto w-full max-w-[220px] space-y-1">
        <div className="flex justify-between"><span className="text-gray-500">Subtotal</span><span className="tabular-nums">{inr(subtotal)}</span></div>
        {taxSlab > 0 && (isIntraState ? (
          <>
            <div className="flex justify-between"><span className="text-gray-500">CGST ({taxSlab / 2}%)</span><span className="tabular-nums">{inr(taxAmount / 2)}</span></div>
            <div className="flex justify-between"><span className="text-gray-500">SGST ({taxSlab / 2}%)</span><span className="tabular-nums">{inr(taxAmount / 2)}</span></div>
          </>
        ) : (
          <div className="flex justify-between"><span className="text-gray-500">IGST ({taxSlab}%)</span><span className="tabular-nums">{inr(taxAmount)}</span></div>
        ))}
        {roundOff !== 0 && (
          <div className="flex justify-between"><span className="text-gray-500">Round Off</span><span className="tabular-nums">{roundOff > 0 ? '+' : ''}{inr(roundOff)}</span></div>
        )}
        <div className="flex justify-between pt-1.5 border-t text-sm font-bold text-feros-navy">
          <span>Grand Total</span><span className="tabular-nums">{inr(total)}</span>
        </div>
      </div>
    </div>
  )
}

const createSchema = z.object({
  clientId:    z.coerce.number().min(1, 'Select a client'),
  invoiceDate: z.string().optional(),
  dueDate:     z.string().optional(),
  taxSlab:     z.coerce.number().min(0).max(28),
  roundOff:    z.coerce.number().optional(),
  remarks:     z.string().optional(),
})
type CreateForm = z.infer<typeof createSchema>

export function CreateInvoiceDialog({ onClose, editInvoice }: { onClose: () => void; editInvoice?: Invoice }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const isEdit = !!editInvoice
  // LRs already on the invoice being edited — kept selectable even though they read as "invoiced".
  const editLrIds = new Set(editInvoice?.lrItems?.map(li => li.lrId) ?? [])
  const [selectedLrIds, setSelectedLrIds] = useState<Set<number>>(() => new Set(editLrIds))
  const [expandedOrders, setExpandedOrders] = useState<Set<number>>(
    () => new Set(editInvoice?.lrItems?.map(li => li.orderId) ?? [])
  )

  const { data: clientsRes } = useQuery({ queryKey: ['clients-all'], queryFn: () => clientsApi.getAll({ size: 1000 }) })
  const { data: invoicedIdsRes } = useQuery({ queryKey: ['invoiced-lr-ids'], queryFn: invoicesApi.getInvoicedLrIds })
  const { data: tenantRes } = useQuery({ queryKey: ['my-tenant'], queryFn: () => tenantsApi.getMy() })
  const invoicedLrIds = new Set(invoicedIdsRes?.data ?? [])
  const tenantState   = tenantRes?.data?.state ?? ''

  const { register, handleSubmit, watch, setValue, formState: { errors } } = useForm<CreateForm>({
    resolver: zodResolver(createSchema) as Resolver<CreateForm>,
    defaultValues: editInvoice
      ? {
          clientId:    editInvoice.clientId,
          invoiceDate: editInvoice.invoiceDate?.split('T')[0],
          dueDate:     editInvoice.dueDate?.split('T')[0] ?? '',
          taxSlab:     Number(editInvoice.igstPercentage) > 0
            ? Number(editInvoice.igstPercentage)
            : Number(editInvoice.cgstPercentage ?? 0) + Number(editInvoice.sgstPercentage ?? 0),
          roundOff:    editInvoice.roundOff ?? 0,
          remarks:     editInvoice.remarks ?? '',
        }
      : { invoiceDate: new Date().toISOString().split('T')[0], taxSlab: 18, roundOff: 0 },
  })

  const watchedClientId = watch('clientId')
  const taxSlab = Number(watch('taxSlab') ?? 0)
  const roundOff = Number(watch('roundOff') ?? 0) || 0
  const clientId = Number(watchedClientId)

  // Fetch delivered LRs for the SELECTED client only — a blanket fetch is capped at 1000 newest
  // and silently drops older eligible LRs on high-volume tenants. ponytail: 1000/client is plenty;
  // paginate per client only if one client ever exceeds that.
  const { data: lrsRes, isLoading: lrsLoading } = useQuery({
    queryKey: ['lrs-delivered', clientId],
    queryFn: () => lrsApi.getAll({ status: 'DELIVERED', size: 1000, clientId }),
    enabled: !!clientId,
  })
  const allLrs = lrsRes?.data?.content ?? []

  const clientOptions = (clientsRes?.data?.content ?? [])
    .filter(c => c.isActive)
    .map(c => ({ value: String(c.id), label: c.clientName }))

  const selectedClient = (clientsRes?.data?.content ?? []).find(c => c.id === clientId)
  const clientState    = selectedClient?.stateName ?? ''
  // Intra-state: tenant and client are in the same state
  const isIntraState   = !!(clientId && tenantState && clientState && tenantState === clientState)

  // Group by the LR's billing client (order's billing party, else placing client) — not the
  // placing client — so a different-payer order (e.g. billed to Client2) invoices correctly.
  const eligibleLrs = allLrs.filter(
    lr => (lr.billingClientId ?? lr.clientId) === clientId && lr.lrStatus === 'DELIVERED'
      && (!invoicedLrIds.has(lr.id) || editLrIds.has(lr.id))
  )

  // Group eligible LRs by order
  const lrsByOrder = eligibleLrs.reduce<Record<number, { orderNumber: string; lrs: typeof eligibleLrs }>>((acc, lr) => {
    if (!acc[lr.orderId]) acc[lr.orderId] = { orderNumber: lr.orderNumber, lrs: [] }
    acc[lr.orderId].lrs.push(lr)
    return acc
  }, {})
  const orderGroups = Object.entries(lrsByOrder).map(([id, val]) => ({ orderId: Number(id), ...val }))

  // Live preview totals — summed client-side from each LR's billableAmount (same basis the
  // server uses). The server recomputes freight at save time, so this is a preview estimate.
  const selectedLrs    = eligibleLrs.filter(lr => selectedLrIds.has(lr.id))
  const previewSubtotal = selectedLrs.reduce((s, lr) => s + (lr.billableAmount ?? 0), 0)
  const previewTaxAmt   = previewSubtotal * taxSlab / 100
  const previewTotal    = previewSubtotal + previewTaxAmt + roundOff

  function toggleLr(id: number) {
    setSelectedLrIds(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  function toggleOrder(orderId: number) {
    setExpandedOrders(prev => {
      const next = new Set(prev)
      next.has(orderId) ? next.delete(orderId) : next.add(orderId)
      return next
    })
  }

  function toggleOrderLrs(_orderId: number, lrIds: number[]) {
    const allSelected = lrIds.every(id => selectedLrIds.has(id))
    setSelectedLrIds(prev => {
      const next = new Set(prev)
      if (allSelected) lrIds.forEach(id => next.delete(id))
      else lrIds.forEach(id => next.add(id))
      return next
    })
  }

  const mutation = useMutation({
    mutationFn: (data: CreateForm) => {
      const slab = data.taxSlab ?? 0
      const taxPayload = isIntraState
        ? { cgstPercentage: slab / 2, sgstPercentage: slab / 2 }
        : { igstPercentage: slab }
      const payload = {
        clientId,
        lrIds:       Array.from(selectedLrIds),
        invoiceDate: data.invoiceDate || undefined,
        dueDate:     data.dueDate || undefined,
        remarks:     data.remarks || undefined,
        roundOff:    Number(data.roundOff) || 0,
        ...taxPayload,
      }
      return isEdit ? invoicesApi.update(editInvoice!.id, payload) : invoicesApi.create(payload)
    },
    onSuccess: (res) => {
      toast.success(isEdit ? 'Invoice updated successfully' : 'Invoice created successfully')
      qc.invalidateQueries({ queryKey: ['invoices'] })
      qc.invalidateQueries({ queryKey: ['invoice', editInvoice?.id] })
      // Newly-invoiced LRs must drop off the available list immediately
      qc.invalidateQueries({ queryKey: ['invoiced-lr-ids'] })
      qc.invalidateQueries({ queryKey: ['lrs-delivered'] })
      onClose()
      navigate(`/invoices/${res.data.id}`)
    },
    onError: (e: unknown) => {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(msg ?? (isEdit ? 'Failed to update invoice' : 'Failed to create invoice'))
    },
  })

  return (
    <Sheet open onOpenChange={v => !v && onClose()}>
      <SheetContent className="w-full sm:max-w-5xl p-0 flex flex-col">
        <SheetHeader className="px-6 pt-6">
          <SheetTitle className="text-lg font-semibold">
            {isEdit ? `Edit Invoice ${editInvoice!.invoiceNumber}` : 'Create Invoice'}
          </SheetTitle>
        </SheetHeader>

        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* ── Live invoice preview (left) ── */}
          <aside className="hidden lg:flex lg:w-1/2 border-r bg-gray-100/70 overflow-y-auto p-6">
            <InvoicePreview
              tenant={tenantRes?.data}
              clientName={selectedClient?.clientName}
              clientState={clientState}
              invoiceDate={watch('invoiceDate')}
              dueDate={watch('dueDate')}
              lrs={selectedLrs}
              isIntraState={isIntraState}
              taxSlab={taxSlab}
              subtotal={previewSubtotal}
              taxAmount={previewTaxAmt}
              roundOff={roundOff}
              total={previewTotal}
            />
          </aside>

          {/* ── Form (right) ── */}
          <form
            onSubmit={handleSubmit(d => {
              if (selectedLrIds.size === 0) { toast.error('Select at least one LR'); return }
              mutation.mutate(d)
            })}
            className="flex-1 lg:w-1/2 overflow-y-auto px-6 py-5 space-y-4"
        >
          {/* ── Client ── */}
          <div className="space-y-1.5">
            <Label className="text-sm font-medium">Client *</Label>
            {isEdit ? (
              <Input value={editInvoice!.clientName} readOnly className="bg-gray-100 text-gray-700 cursor-not-allowed" />
            ) : (
              <SearchableSelect
                value={String(watchedClientId ?? '')}
                onValueChange={val => setValue('clientId', Number(val), { shouldValidate: true })}
                options={clientOptions}
                placeholder="Search and select client…"
              />
            )}
            {errors.clientId && <p className="text-red-500 text-xs mt-1">{errors.clientId.message}</p>}
          </div>

          {/* ── Dates ── */}
          <div className="bg-gray-50 rounded-lg p-3 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">
              <CalendarDays className="h-3.5 w-3.5" /> Dates
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs text-gray-600">Invoice Date</Label>
                <Input type="date" {...register('invoiceDate')} className="bg-white" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-gray-600">Due Date</Label>
                <Input type="date" {...register('dueDate')} className="bg-white" />
              </div>
            </div>
          </div>

          {/* ── GST ── */}
          <div className="bg-blue-50/60 rounded-lg p-3 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-blue-700 uppercase tracking-wide">
                <Percent className="h-3.5 w-3.5" /> GST
              </div>
              {clientId > 0 && (
                <span className={cn(
                  'text-xs font-medium px-2 py-0.5 rounded-full',
                  isIntraState ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'
                )}>
                  {isIntraState ? 'Intra-state (CGST + SGST)' : 'Inter-state (IGST)'}
                </span>
              )}
            </div>
            {/* Tax slab selector */}
            <div className="space-y-1.5">
              <Label className="text-xs text-gray-600">Tax Slab</Label>
              <div className="flex gap-2 flex-wrap">
                {TAX_SLABS.map(slab => (
                  <button
                    key={slab}
                    type="button"
                    onClick={() => setValue('taxSlab', slab)}
                    className={cn(
                      'px-3 py-1.5 rounded-md text-sm font-medium border transition-colors',
                      taxSlab === slab
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white text-gray-700 border-gray-200 hover:border-blue-400'
                    )}
                  >
                    {slab === 0 ? 'Nil (0%)' : `${slab}%`}
                  </button>
                ))}
              </div>
            </div>
            {/* Breakdown display — read-only fields */}
            {taxSlab > 0 && (
              isIntraState ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs text-gray-600">CGST %</Label>
                    <Input value={`${taxSlab / 2}%`} readOnly className="bg-gray-100 text-gray-700 cursor-not-allowed" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-gray-600">SGST %</Label>
                    <Input value={`${taxSlab / 2}%`} readOnly className="bg-gray-100 text-gray-700 cursor-not-allowed" />
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <Label className="text-xs text-gray-600">IGST %</Label>
                  <Input value={`${taxSlab}%`} readOnly className="bg-gray-100 text-gray-700 cursor-not-allowed" />
                </div>
              )
            )}
            <p className="text-xs text-blue-600/70">
              {!clientId
                ? 'Select a client — tax type will be auto-detected based on client state vs your company state.'
                : isIntraState
                  ? `Client is in ${clientState} (same as your company) → CGST + SGST applies.`
                  : `Client is in ${clientState || '?'}, your company is in ${tenantState || '?'} → IGST applies.`}
            </p>
          </div>

          {/* ── Remarks ── */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">
              <StickyNote className="h-3.5 w-3.5" /> Remarks
            </div>
            <Input placeholder="Optional note…" {...register('remarks')} />
          </div>

          {/* ── LR Selection ── */}
          <div className="border-t pt-3">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">
                <Truck className="h-3.5 w-3.5" /> Select LRs by Order
                {selectedLrIds.size > 0 && (
                  <span className="ml-1 bg-feros-navy text-white text-xs rounded-full px-2 py-0.5 font-medium normal-case">
                    {selectedLrIds.size} selected
                  </span>
                )}
              </div>
              {eligibleLrs.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedLrIds(
                    selectedLrIds.size === eligibleLrs.length
                      ? new Set()
                      : new Set(eligibleLrs.map(lr => lr.id))
                  )}
                  className="text-xs text-feros-navy hover:underline font-medium"
                >
                  {selectedLrIds.size === eligibleLrs.length ? 'Deselect all' : 'Select all'}
                </button>
              )}
            </div>

            {!clientId ? (
              <div className="flex flex-col items-center justify-center py-8 text-gray-400 bg-gray-50 rounded-lg border border-dashed">
                <Truck className="h-8 w-8 mb-2 opacity-30" />
                <p className="text-sm">Select a client to see available LRs</p>
              </div>
            ) : lrsLoading ? (
              <div className="space-y-2">
                {[0, 1, 2].map(i => (
                  <div key={i} className="h-16 rounded-lg bg-gray-100 animate-pulse" />
                ))}
              </div>
            ) : eligibleLrs.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-gray-400 bg-gray-50 rounded-lg border border-dashed">
                <CheckCircle2 className="h-8 w-8 mb-2 opacity-30" />
                <p className="text-sm">No uninvoiced delivered LRs for this client</p>
              </div>
            ) : (
              <div className="space-y-2">
                {orderGroups.map(({ orderId, orderNumber, lrs }) => {
                  const orderLrIds = lrs.map(lr => lr.id)
                  const selectedCount = orderLrIds.filter(id => selectedLrIds.has(id)).length
                  const allSelected = selectedCount === orderLrIds.length
                  const isExpanded = expandedOrders.has(orderId)

                  return (
                    <div key={orderId} className="border rounded-lg overflow-hidden">
                      {/* Order header row */}
                      <div
                        className={cn(
                          'flex items-center justify-between px-3 py-2.5 cursor-pointer select-none transition-colors',
                          selectedCount > 0 ? 'bg-blue-50' : 'bg-gray-50 hover:bg-gray-100'
                        )}
                        onClick={() => toggleOrder(orderId)}
                      >
                        <div className="flex items-center gap-2">
                          {isExpanded
                            ? <ChevronDown className="h-3.5 w-3.5 text-gray-400" />
                            : <ChevronRight className="h-3.5 w-3.5 text-gray-400" />
                          }
                          <span className="text-sm font-semibold text-feros-navy">{orderNumber}</span>
                          <span className="text-xs text-gray-400">{lrs.length} LR{lrs.length !== 1 ? 's' : ''}</span>
                          {selectedCount > 0 && (
                            <span className="bg-feros-navy text-white text-xs rounded-full px-1.5 py-0.5 font-medium">
                              {selectedCount} selected
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={e => { e.stopPropagation(); toggleOrderLrs(orderId, orderLrIds) }}
                          className="text-xs text-feros-navy hover:underline font-medium"
                        >
                          {allSelected ? 'Deselect all' : 'Select all'}
                        </button>
                      </div>

                      {/* LR rows — shown when expanded */}
                      {isExpanded && (
                        <table className="w-full text-sm border-t">
                          <thead className="bg-white border-b">
                            <tr>
                              <th className="w-10 py-2 px-3" />
                              <th className="text-left py-2 px-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">LR #</th>
                              <th className="text-left py-2 px-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Vehicle</th>
                              <th className="text-left py-2 px-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Date</th>
                            </tr>
                          </thead>
                          <tbody>
                            {lrs.map(lr => (
                              <tr
                                key={lr.id}
                                onClick={() => toggleLr(lr.id)}
                                className={cn(
                                  'border-b last:border-0 cursor-pointer transition-colors',
                                  selectedLrIds.has(lr.id)
                                    ? 'bg-blue-50 hover:bg-blue-100'
                                    : 'hover:bg-gray-50'
                                )}
                              >
                                <td className="py-2.5 px-3">
                                  <div className={cn(
                                    'w-4 h-4 rounded border-2 flex items-center justify-center transition-colors',
                                    selectedLrIds.has(lr.id)
                                      ? 'bg-feros-navy border-feros-navy'
                                      : 'border-gray-300'
                                  )}>
                                    {selectedLrIds.has(lr.id) && (
                                      <svg className="w-2.5 h-2.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                      </svg>
                                    )}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 font-semibold text-feros-navy text-xs">{lr.lrNumber}</td>
                                <td className="py-2.5 px-3 text-gray-600 text-xs">{lr.vehicleRegistrationNumber}</td>
                                <td className="py-2.5 px-3 text-gray-500 text-xs">
                                  {lr.lrDate
                                    ? new Date(lr.lrDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
                                    : '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* ── Round Off & Totals ── */}
          <div className="bg-gray-50 rounded-lg p-3 space-y-2.5 border-t">
            <div className="flex items-center justify-between text-sm">
              <span className="text-gray-500">Subtotal</span>
              <span className="font-medium tabular-nums">{inr(previewSubtotal)}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-gray-500">GST ({taxSlab}%)</span>
              <span className="font-medium tabular-nums">{inr(previewTaxAmt)}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <Label className="text-sm text-gray-600 whitespace-nowrap">Round Off (+/-)</Label>
              <Input
                type="number"
                step="any"
                {...register('roundOff')}
                className="h-8 w-32 text-right bg-white tabular-nums"
                placeholder="0.00"
              />
            </div>
            <div className="flex items-center justify-between pt-2 border-t text-base font-semibold text-feros-navy">
              <span>Grand Total</span>
              <span className="tabular-nums">{inr(previewTotal)}</span>
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-2 border-t">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button
              type="submit"
              disabled={mutation.isPending || selectedLrIds.size === 0}
              className="bg-feros-navy hover:bg-feros-navy/90 text-white min-w-[140px]"
            >
              {mutation.isPending
                ? (isEdit ? 'Saving…' : 'Creating…')
                : isEdit
                  ? `Save Changes (${selectedLrIds.size} LR${selectedLrIds.size !== 1 ? 's' : ''})`
                  : `Create Invoice (${selectedLrIds.size} LR${selectedLrIds.size !== 1 ? 's' : ''})`}
            </Button>
          </div>
          </form>
        </div>
      </SheetContent>
    </Sheet>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────
const ALL_STATUSES: InvoiceStatus[] = ['DRAFT','SENT','PARTIALLY_PAID','PAID','OVERDUE','CANCELLED']

function OrdersInvoicesTab() {
  const { locked } = useSubscription()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [search, setSearch]         = useState('')
  const [statusFilter, setStatus]   = useState<InvoiceStatus | 'ALL'>(
    (searchParams.get('status') as InvoiceStatus) || 'ALL'
  )
  const [page, setPage]             = useState(0)
  const [createOpen, setCreateOpen] = useState(false)
  const PAGE_SIZE = 20

  const { data: invoicesRes, isLoading } = useQuery({
    queryKey: ['invoices', page, search, statusFilter],
    queryFn: () => invoicesApi.getAll({
      page,
      size: PAGE_SIZE,
      search: search || undefined,
      status: statusFilter === 'ALL' ? undefined : statusFilter,
    }),
  })

  const pageData    = invoicesRes?.data
  const invoices    = pageData?.content ?? []
  const totalPages  = pageData?.totalPages ?? 0
  const totalCount  = pageData?.totalElements ?? 0

  const outstanding      = invoices.filter(i => ['SENT','PARTIALLY_PAID','OVERDUE'].includes(i.invoiceStatus))
  const overdue          = invoices.filter(i => i.invoiceStatus === 'OVERDUE')
  const totalOutstanding = outstanding.reduce((s, i) => s + Number(i.balanceDue), 0)
  const totalCollected   = invoices.reduce((s, i) => s + Number(i.amountPaid), 0)

  const handleStatusChange = (s: InvoiceStatus | 'ALL') => { setStatus(s); setPage(0) }
  const handleSearch = (v: string) => { setSearch(v); setPage(0) }

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex items-center justify-between">
        <p className="text-gray-500 text-sm">{totalCount} total order invoices</p>
        {!locked && (
          <Button onClick={() => setCreateOpen(true)} className="bg-feros-navy hover:bg-feros-navy/90 text-white gap-2">
            <Plus size={16} /> New Invoice
          </Button>
        )}
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {[
          { icon: <Receipt size={16} className="text-gray-400" />,   label: 'Total Invoices', value: totalCount, sub: undefined },
          { icon: <TrendingUp size={16} className="text-amber-400" />,label: 'Outstanding',   value: `₹${totalOutstanding.toLocaleString('en-IN')}`, sub: `${outstanding.length} invoices` },
          { icon: <AlertCircle size={16} className="text-red-400" />, label: 'Overdue',        value: overdue.length, sub: 'past due date', accent: true },
          { icon: <CheckCircle2 size={16} className="text-green-400" />, label: 'Collected',  value: `₹${totalCollected.toLocaleString('en-IN')}`, sub: undefined },
        ].map(card => (
          <div key={card.label} className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
            <div className="flex items-center gap-2 mb-2">
              {card.icon}
              <span className="text-xs font-medium text-gray-500 uppercase tracking-wide">{card.label}</span>
            </div>
            <p className={cn('text-2xl font-bold', card.accent && Number(card.value) > 0 ? 'text-red-600' : 'text-gray-900')}>
              {card.value}
            </p>
            {card.sub && <p className="text-xs text-gray-400 mt-0.5">{card.sub}</p>}
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <Input
            placeholder="Search by invoice # or client…"
            value={search}
            onChange={e => handleSearch(e.target.value)}
            className="pl-9 w-72"
          />
        </div>
        <select
          value={statusFilter}
          onChange={e => handleStatusChange(e.target.value as InvoiceStatus | 'ALL')}
          className="h-10 px-3 rounded-md border border-input bg-background text-sm"
        >
          <option value="ALL">All Statuses</option>
          {ALL_STATUSES.map(s => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
        </select>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
        {/* Pagination — top */}
        <div className="px-4 py-3 border-b flex items-center justify-between text-sm text-gray-500">
          <span>{totalCount} total invoices</span>
          <div className="flex items-center gap-2">
            <button onClick={() => setPage(p => p - 1)} disabled={page === 0}
              className="px-2 py-1 rounded border text-xs disabled:opacity-40 hover:bg-gray-50">Prev</button>
            <span className="text-xs">{page + 1} / {Math.max(1, totalPages)}</span>
            <button onClick={() => setPage(p => p + 1)} disabled={page >= totalPages - 1}
              className="px-2 py-1 rounded border text-xs disabled:opacity-40 hover:bg-gray-50">Next</button>
          </div>
        </div>
        {isLoading ? (
          <div className="p-12 text-center text-gray-400"><Spinner /></div>
        ) : invoices.length === 0 ? (
          <div className="p-12 text-center text-gray-400 flex flex-col items-center gap-3">
            <FileText size={36} className="text-gray-200" />
            <p className="text-sm">
              {search || statusFilter !== 'ALL' ? 'No invoices match your filters' : 'No invoices yet. Create your first invoice.'}
            </p>
          </div>
        ) : (
          <div className="overflow-auto max-h-[calc(100vh-22rem)]">
            <table className="w-full">
              <thead className="bg-gray-50 border-b border-gray-100 sticky top-0 z-10">
                <tr>
                  <th className="text-left py-3 px-4 text-xs font-medium text-gray-500 uppercase tracking-wide">Invoice #</th>
                  <th className="text-left py-3 px-4 text-xs font-medium text-gray-500 uppercase tracking-wide">Client</th>
                  <th className="text-left py-3 px-4 text-xs font-medium text-gray-500 uppercase tracking-wide">Date</th>
                  <th className="text-left py-3 px-4 text-xs font-medium text-gray-500 uppercase tracking-wide">Due Date</th>
                  <th className="text-right py-3 px-4 text-xs font-medium text-gray-500 uppercase tracking-wide">Total</th>
                  <th className="text-right py-3 px-4 text-xs font-medium text-gray-500 uppercase tracking-wide">Paid</th>
                  <th className="text-right py-3 px-4 text-xs font-medium text-gray-500 uppercase tracking-wide">Balance</th>
                  <th className="text-left py-3 px-4 text-xs font-medium text-gray-500 uppercase tracking-wide">Status</th>
                  <th className="py-3 px-4" />
                </tr>
              </thead>
              <tbody>
                {invoices.map(inv => (
                  <tr
                    key={inv.id}
                    className="border-b border-gray-50 last:border-0 hover:bg-gray-50 transition-colors cursor-pointer"
                    onClick={() => navigate(`/invoices/${inv.id}`)}
                  >
                    <td className="py-3 px-4">
                      <p className="text-sm font-semibold text-feros-navy">{inv.invoiceNumber}</p>
                    </td>
                    <td className="py-3 px-4 text-sm text-gray-800">{inv.clientName}</td>
                    <td className="py-3 px-4 text-sm text-gray-500">
                      {inv.invoiceDate ? new Date(inv.invoiceDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}
                    </td>
                    <td className="py-3 px-4 text-sm">
                      {inv.dueDate
                        ? <span className={inv.invoiceStatus === 'OVERDUE' ? 'text-red-600 font-medium' : 'text-gray-500'}>
                            {new Date(inv.dueDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                          </span>
                        : <span className="text-gray-400">—</span>}
                    </td>
                    <td className="py-3 px-4 text-sm text-gray-800 text-right font-medium">
                      ₹{Number(inv.totalAmount).toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-4 text-sm text-green-600 text-right">
                      ₹{Number(inv.amountPaid).toLocaleString('en-IN')}
                    </td>
                    <td className={cn('py-3 px-4 text-sm text-right font-medium', Number(inv.balanceDue) > 0 ? 'text-red-600' : 'text-gray-400')}>
                      ₹{Number(inv.balanceDue).toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-4">
                      <InvoiceStatusBadge status={inv.invoiceStatus} />
                    </td>
                    <td className="py-3 px-4">
                      {inv.invoiceStatus !== 'CANCELLED' && (
                        <button
                          onClick={e => { e.stopPropagation(); navigate(`/invoices/${inv.id}`) }}
                          className="p-1.5 rounded-lg text-gray-400 hover:text-feros-navy hover:bg-blue-50 transition-colors"
                          title="View invoice"
                        >
                          <Eye size={15} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {createOpen && <CreateInvoiceDialog onClose={() => setCreateOpen(false)} />}
    </div>
  )
}

// ── Unified Invoice module shell: Orders · Vehicle Leases · Equipment ────────
type InvoiceTab = 'orders' | 'leases' | 'equipment'
const TABS: { key: InvoiceTab; label: string }[] = [
  { key: 'orders',    label: 'Orders' },
  { key: 'leases',    label: 'Vehicle Leases' },
  { key: 'equipment', label: 'Equipment WOs' },
]

export function InvoicesPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const moduleType         = useAuthStore(s => s.moduleType)
  const canAccessEquipment = useAuthStore(s => s.canAccessEquipment)
  const canAccessLeases    = useAuthStore(s => s.canAccessLeases)

  // Only show a tab if the tenant owns that module (and the staff isn't denied it).
  const hasEquipment = (moduleType === 'EQUIPMENT_ONLY' || moduleType === 'BOTH') && canAccessEquipment !== false
  const hasLeases    = (moduleType === 'VEHICLES_ONLY' || moduleType === 'BOTH') && canAccessLeases !== false
  const availableTabs = TABS.filter(t =>
    t.key === 'leases' ? hasLeases : t.key === 'equipment' ? hasEquipment : true
  )

  const requested = searchParams.get('tab') as InvoiceTab | null
  const tab: InvoiceTab = availableTabs.some(t => t.key === requested) ? requested! : availableTabs[0].key

  const setTab = (next: InvoiceTab) => {
    const sp = new URLSearchParams(searchParams)
    sp.set('tab', next)
    setSearchParams(sp, { replace: true })
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Invoices</h1>
        <p className="text-gray-500 text-sm mt-0.5">
          {availableTabs.map(t => t.label).join(' · ')}
        </p>
      </div>

      {/* Tab bar — hidden when only one surface is available */}
      {availableTabs.length > 1 && (
        <div className="flex gap-1 border-b border-gray-200">
          {availableTabs.map(t => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={cn(
                'px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors',
                tab === t.key
                  ? 'border-feros-navy text-feros-navy'
                  : 'border-transparent text-gray-500 hover:text-gray-800'
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {tab === 'orders'    && <OrdersInvoicesTab />}
      {tab === 'leases'    && hasLeases    && <LeaseInvoicesPage embedded />}
      {tab === 'equipment' && hasEquipment && <EquipmentInvoicesPage embedded />}
    </div>
  )
}
