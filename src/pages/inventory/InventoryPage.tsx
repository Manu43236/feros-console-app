import { Spinner } from '@/components/ui/loader'
import { getApiError } from '@/lib/apiError'
import { useState, useRef } from 'react'
import { useSubscription } from '@/context/SubscriptionContext'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { stockApi, sparePartsApi, servicePartsApi, inventoryTransactionsApi } from '@/api/inventory'
import { equipmentApi } from '@/api/equipment'
import { globalMastersApi } from '@/api/masters'
import type { BulkInvoiceStockInResponse } from '@/api/inventory'
import type { EquipmentServicePart } from '@/api/equipment'
import type { ServicePart, StockTransactionType, BulkUploadResult, SparePart, SparePartsTransaction } from '@/types'
import { useAuthStore } from '@/store/authStore'
import { realPartNumber } from '@/lib/utils'
import { toast } from 'sonner'
import {
  AlertTriangle, Boxes, ArrowDownCircle, ArrowUpCircle,
  AlertOctagon, CheckCircle2, ClipboardList, Plus, Search,
  Upload, Download, XCircle, Pencil, Trash2, Trash,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Label } from '@/components/ui/label'
import { SearchableSelect } from '@/components/ui/searchable-select'

type Tab = 'stock' | 'requests' | 'transactions' | 'catalog'

// ─── Stock Invoice Dialog ─────────────────────────────────────────────────────
type LineItem = { sparePartId: number; quantity: string; unitCost: string; itemNotes: string }

function StockInvoiceDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const todayStr = new Date().toISOString().split('T')[0]
  const [header, setHeader] = useState({ supplierName: '', invoiceNo: '', invoiceDate: '', receivedDate: todayStr, notes: '' })
  const [items, setItems] = useState<LineItem[]>([{ sparePartId: 0, quantity: '1', unitCost: '', itemNotes: '' }])
  const [result, setResult] = useState<BulkInvoiceStockInResponse | null>(null)
  const [reviewing, setReviewing] = useState(false)

  const { data: partsData } = useQuery({ queryKey: ['spare-parts'], queryFn: sparePartsApi.getAll })
  const parts = partsData?.data ?? []
  const partOptions = parts.map(p => ({ value: String(p.id), label: p.name }))
  const partNameOf = (id: number) => parts.find(p => p.id === id)?.name ?? '—'
  const unitOf = (id: number) => parts.find(p => p.id === id)?.unit ?? ''

  const { data: unitData } = useQuery({ queryKey: ['units'], queryFn: globalMastersApi.getUnits })
  const units = (unitData?.data ?? []).map((u: { name: string }) => u.name)
  // Unit lives on the part (stock is summed in one unit). Picking it on a line writes back to the part.
  const unitMut = useMutation({
    mutationFn: ({ part, unit }: { part: SparePart; unit: string }) =>
      sparePartsApi.update(part.id, { name: part.name, partNumber: part.partNumber, category: part.category, unit, minStockLevel: part.minStockLevel }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['spare-parts'] }),
    onError: (e: unknown) => toast.error(getApiError(e, 'Failed to update unit') ?? 'Failed to update unit'),
  })

  function addRow() {
    setItems(prev => [...prev, { sparePartId: 0, quantity: '1', unitCost: '', itemNotes: '' }])
  }

  function removeRow(idx: number) {
    setItems(prev => prev.filter((_, i) => i !== idx))
  }

  function updateItem(idx: number, patch: Partial<LineItem>) {
    setItems(prev => prev.map((item, i) => i === idx ? { ...item, ...patch } : item))
  }

  const mutation = useMutation({
    mutationFn: () => stockApi.bulkInvoiceStockIn({
      supplierName: header.supplierName || undefined,
      invoiceNo: header.invoiceNo || undefined,
      invoiceDate: header.invoiceDate || undefined,
      receivedDate: header.receivedDate || undefined,
      notes: header.notes || undefined,
      items: items.map(it => ({
        sparePartId: it.sparePartId,
        quantity: Number(it.quantity),
        unitCost: it.unitCost ? Number(it.unitCost) : undefined,
        itemNotes: it.itemNotes || undefined,
      })),
    }),
    onSuccess: (res) => {
      setResult(res.data)
      qc.invalidateQueries({ queryKey: ['stock'] })
      qc.invalidateQueries({ queryKey: ['inventory-transactions'] })
      if (res.data.failedCount === 0) {
        toast.success(`${res.data.savedCount} item${res.data.savedCount !== 1 ? 's' : ''} added to stock`)
      } else {
        toast.warning(`${res.data.savedCount} saved, ${res.data.failedCount} failed`)
      }
    },
    onError: (e: unknown) => {
      toast.error(getApiError(e, 'Failed to add stock') ?? 'Failed to add stock')
    },
  })

  const canSubmit = items.length > 0 && items.every(it => it.sparePartId > 0 && Number(it.quantity) > 0)
  const grandTotal = items.reduce((sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.unitCost) || 0), 0)

  if (result) {
    return (
      <Dialog open onOpenChange={v => !v && onClose()}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Stock Added</DialogTitle></DialogHeader>
          <div className="space-y-3 text-sm">
            <div className="flex gap-4 text-sm">
              <span className="text-gray-500">Total: <strong>{result.totalItems}</strong></span>
              <span className="text-green-600 flex items-center gap-1"><CheckCircle2 size={13} />{result.savedCount} saved</span>
              {result.failedCount > 0 && <span className="text-red-600 flex items-center gap-1"><XCircle size={13} />{result.failedCount} failed</span>}
            </div>
            {result.saved.length > 0 && (
              <div className="border rounded-lg divide-y">
                {result.saved.map((s, i) => (
                  <div key={i} className="flex items-center justify-between px-3 py-2">
                    <span className="font-medium text-gray-800">{s.partName}</span>
                    <span className="text-green-600 text-xs font-medium flex items-center gap-1"><CheckCircle2 size={12} />+{s.quantity}</span>
                  </div>
                ))}
              </div>
            )}
            {result.failed.length > 0 && (
              <div className="border border-red-200 rounded-lg divide-y bg-red-50">
                {result.failed.map((f, i) => (
                  <div key={i} className="px-3 py-2">
                    <p className="text-red-700 text-xs font-medium">Row {f.lineIndex}: {f.reason}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="flex justify-end pt-2">
            <Button onClick={onClose}>Done</Button>
          </div>
        </DialogContent>
      </Dialog>
    )
  }

  if (reviewing) {
    return (
      <Dialog open onOpenChange={v => !v && onClose()}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Review Before Saving</DialogTitle></DialogHeader>
          <p className="text-xs text-gray-500 -mt-1">Check the details below. Nothing is saved until you confirm.</p>

          <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm bg-gray-50 rounded-lg p-3">
            <span className="text-gray-500">Supplier</span><span className="font-medium text-right">{header.supplierName || '—'}</span>
            <span className="text-gray-500">Invoice No.</span><span className="font-medium text-right">{header.invoiceNo || '—'}</span>
            <span className="text-gray-500">Received Date</span><span className="font-medium text-right">{header.receivedDate || '—'}</span>
            <span className="text-gray-500">Invoice Date</span><span className="font-medium text-right">{header.invoiceDate || '—'}</span>
            {header.notes && (<><span className="text-gray-500">Notes</span><span className="font-medium text-right">{header.notes}</span></>)}
          </div>

          <div className="border rounded-lg overflow-hidden mt-2">
            <table className="w-full text-sm">
              <thead className="bg-gray-100 text-xs text-gray-500 uppercase tracking-wide">
                <tr>
                  <th className="px-3 py-2 text-left">Part</th>
                  <th className="px-3 py-2 text-right">Qty</th>
                  <th className="px-3 py-2 text-right">Unit Cost</th>
                  <th className="px-3 py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {items.map((it, idx) => {
                  const amt = (Number(it.quantity) || 0) * (Number(it.unitCost) || 0)
                  return (
                    <tr key={idx}>
                      <td className="px-3 py-2">
                        {partNameOf(it.sparePartId)}
                        {it.itemNotes && <span className="block text-xs text-gray-400">{it.itemNotes}</span>}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{Number(it.quantity).toLocaleString('en-IN', { maximumFractionDigits: 3 })}{unitOf(it.sparePartId) ? ` ${unitOf(it.sparePartId)}` : ''}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{it.unitCost ? `₹${Number(it.unitCost).toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '—'}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{amt > 0 ? `₹${amt.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot className="bg-gray-50 font-semibold">
                <tr>
                  <td className="px-3 py-2" colSpan={3}>Total</td>
                  <td className="px-3 py-2 text-right tabular-nums">₹{grandTotal.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t mt-2">
            <Button variant="outline" onClick={() => setReviewing(false)} disabled={mutation.isPending}>← Back to Edit</Button>
            <Button disabled={mutation.isPending || !canSubmit} onClick={() => mutation.mutate()}>
              {mutation.isPending ? 'Saving…' : 'Confirm & Save'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <Sheet open onOpenChange={v => !v && onClose()}>
      <SheetContent className="w-full sm:max-w-3xl overflow-y-auto">
        <SheetHeader><SheetTitle>Add Stock — Supplier Invoice</SheetTitle></SheetHeader>

        {/* Invoice header */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 px-6 mt-4">
          <div>
            <Label>Supplier Name</Label>
            <Input className="mt-1" placeholder="e.g. Ram Auto Parts" value={header.supplierName} onChange={e => setHeader(h => ({ ...h, supplierName: e.target.value }))} />
          </div>
          <div>
            <Label>Invoice No.</Label>
            <Input className="mt-1" placeholder="Optional" value={header.invoiceNo} onChange={e => setHeader(h => ({ ...h, invoiceNo: e.target.value }))} />
          </div>
          <div>
            <Label>Received Date <span className="text-red-500">*</span></Label>
            <Input className="mt-1" type="date" value={header.receivedDate} onChange={e => setHeader(h => ({ ...h, receivedDate: e.target.value }))} />
          </div>
          <div>
            <Label>Invoice Date</Label>
            <Input className="mt-1" type="date" value={header.invoiceDate} onChange={e => setHeader(h => ({ ...h, invoiceDate: e.target.value }))} />
          </div>
          <div className="col-span-2">
            <Label>Notes</Label>
            <Input className="mt-1" placeholder="Optional" value={header.notes} onChange={e => setHeader(h => ({ ...h, notes: e.target.value }))} />
          </div>
        </div>

        {/* Line items */}
        <div className="mt-4 px-6 space-y-3">
          {items.map((item, idx) => {
            const lineAmount = (Number(item.quantity) || 0) * (Number(item.unitCost) || 0)
            const curUnit = unitOf(item.sparePartId)
            const unitOptions = [
              ...(curUnit && !units.includes(curUnit) ? [{ value: curUnit, label: curUnit }] : []),
              ...units.map(u => ({ value: u, label: u })),
            ]
            return (
            <div key={idx} className="rounded-lg border bg-gray-50/50 p-3 space-y-3">
              {/* Part — full row */}
              <div className="flex items-end gap-2">
                <div className="flex-1 min-w-0">
                  <Label>Part <span className="text-red-500">*</span></Label>
                  <SearchableSelect
                    className="mt-1"
                    placeholder="Select part…"
                    value={item.sparePartId ? String(item.sparePartId) : ''}
                    onValueChange={v => updateItem(idx, { sparePartId: Number(v) })}
                    options={partOptions}
                  />
                </div>
                <button
                  onClick={() => removeRow(idx)}
                  disabled={items.length === 1}
                  className="flex items-center justify-center h-10 w-9 rounded text-gray-400 hover:text-red-500 disabled:opacity-30 disabled:cursor-not-allowed"
                >
                  <Trash size={15} />
                </button>
              </div>

              {/* Qty · Unit · Unit Cost · Amount — one row */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <Label>Qty <span className="text-red-500">*</span></Label>
                  <Input
                    className="mt-1"
                    type="number" min={0} step="any" placeholder="0" value={item.quantity}
                    onChange={e => updateItem(idx, { quantity: e.target.value })}
                  />
                </div>
                <div>
                  <Label>Unit <span className="text-red-500">*</span></Label>
                  <SearchableSelect
                    className="mt-1"
                    placeholder={item.sparePartId ? 'Select unit…' : '—'}
                    value={curUnit}
                    disabled={!item.sparePartId || unitMut.isPending}
                    options={unitOptions}
                    onValueChange={v => { const p = parts.find(pp => pp.id === item.sparePartId); if (p) unitMut.mutate({ part: p, unit: v }) }}
                  />
                </div>
                <div>
                  <Label>Unit Cost (₹)</Label>
                  <Input
                    className="mt-1"
                    type="number" min={0} step="any" placeholder="0.00" value={item.unitCost}
                    onChange={e => updateItem(idx, { unitCost: e.target.value })}
                  />
                </div>
                <div>
                  <Label>Amount</Label>
                  <div className="mt-1 h-10 flex items-center text-sm tabular-nums text-gray-700">
                    {lineAmount > 0 ? `₹${lineAmount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '—'}
                  </div>
                </div>
              </div>

              {/* Notes — new row */}
              <div>
                <Label>Notes</Label>
                <Input
                  className="mt-1"
                  placeholder="Optional" value={item.itemNotes}
                  onChange={e => updateItem(idx, { itemNotes: e.target.value })}
                />
              </div>
            </div>
          )})}
        </div>

        <button
          onClick={addRow}
          className="mt-3 ml-6 flex items-center gap-1.5 text-sm text-blue-600 hover:text-blue-700 font-medium"
        >
          <Plus size={15} /> Add Row
        </button>

        <div className="flex items-center justify-between gap-2 pt-3 border-t mt-3 px-6 pb-6">
          <span className="text-sm text-gray-600">
            Total: <strong className="text-gray-900 tabular-nums">₹{grandTotal.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</strong>
          </span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button disabled={!canSubmit} onClick={() => setReviewing(true)}>
              Review {items.length} Item{items.length !== 1 ? 's' : ''} →
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}

// ─── Approval Dialog ──────────────────────────────────────────────────────────
function ApprovalDialog({ part, onClose }: { part: ServicePart; onClose: () => void }) {
  const qc = useQueryClient()
  const [action, setAction] = useState<'APPROVED' | 'REJECTED'>('APPROVED')
  const [qtyApproved, setQtyApproved] = useState(part.quantityRequested)
  const [rejectionReason, setRejectionReason] = useState('')

  const mutation = useMutation({
    mutationFn: () => servicePartsApi.approve(part.id, {
      status: action,
      quantityApproved: action === 'APPROVED' ? qtyApproved : undefined,
      rejectionReason: action === 'REJECTED' ? rejectionReason : undefined,
    }),
    onSuccess: () => {
      toast.success(action === 'APPROVED' ? 'Part approved, stock deducted' : 'Part request rejected')
      qc.invalidateQueries({ queryKey: ['part-requests'] })
      qc.invalidateQueries({ queryKey: ['stock'] })
      onClose()
    },
    onError: (e: unknown) => {
      toast.error(getApiError(e, 'Failed to process') ?? 'Failed to process')
    },
  })

  return (
    <Dialog open onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Process Part Request</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="bg-gray-50 rounded-lg p-3 space-y-1">
            <p><span className="text-gray-500">Part:</span> <strong>{part.partName}</strong>{part.partNumber ? ` (${part.partNumber})` : ''}</p>
            <p><span className="text-gray-500">Service:</span> {part.serviceNumber}</p>
            <p><span className="text-gray-500">Vehicle:</span> {part.vehicleRegistrationNumber}</p>
            <p><span className="text-gray-500">Requested by:</span> {part.requestedByName}</p>
            <p><span className="text-gray-500">Qty Requested:</span> <strong>{part.quantityRequested} {part.unit}</strong></p>
          </div>
          <div className="flex gap-3">
            {(['APPROVED', 'REJECTED'] as const).map(a => (
              <button key={a} onClick={() => setAction(a)}
                className={`flex-1 py-2 rounded-lg border text-sm font-medium transition-colors ${action === a
                  ? a === 'APPROVED' ? 'bg-green-600 text-white border-green-600' : 'bg-red-600 text-white border-red-600'
                  : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
                {a === 'APPROVED' ? '✓ Approve' : '✗ Reject'}
              </button>
            ))}
          </div>
          {action === 'APPROVED' && (
            <div>
              <Label>Quantity to Approve *</Label>
              <Input className="mt-1" type="number" min={0} step="any" max={part.quantityRequested} value={qtyApproved} onChange={e => setQtyApproved(Number(e.target.value))} />
            </div>
          )}
          {action === 'REJECTED' && (
            <div>
              <Label>Rejection Reason *</Label>
              <Input className="mt-1" value={rejectionReason} onChange={e => setRejectionReason(e.target.value)} placeholder="Reason for rejection…" />
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            disabled={mutation.isPending || (action === 'REJECTED' && !rejectionReason.trim())}
            className={action === 'APPROVED' ? 'bg-green-600 hover:bg-green-700' : 'bg-red-600 hover:bg-red-700'}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending ? 'Processing…' : action === 'APPROVED' ? 'Approve & Deduct Stock' : 'Reject Request'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// ─── Bulk Stock In Dialog ─────────────────────────────────────────────────────
const STOCK_IN_TEMPLATE = [
  'partName,quantity,unitCost,supplierName,notes',
  'Engine Oil Filter,10,150,Ram Auto Parts,Monthly purchase',
  'Air Filter,5,200,Ram Auto Parts,',
].join('\n')

function BulkStockInDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const fileRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [result, setResult] = useState<BulkUploadResult | null>(null)

  function handleClose() { setFile(null); setResult(null); onClose() }

  const mutation = useMutation({
    mutationFn: (f: File) => stockApi.bulkStockIn(f),
    onSuccess: (res) => {
      setResult(res.data)
      qc.invalidateQueries({ queryKey: ['stock'] })
      qc.invalidateQueries({ queryKey: ['inventory-transactions'] })
      if (res.data.failureCount === 0) toast.success(`${res.data.successCount} rows uploaded`)
      else toast.warning(`${res.data.successCount} uploaded, ${res.data.failureCount} failed`)
    },
    onError: (e: unknown) => {
      toast.error(getApiError(e, 'Upload failed') ?? 'Upload failed')
    },
  })

  function downloadTemplate() {
    const blob = new Blob([STOCK_IN_TEMPLATE], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.href = url; a.download = 'stock_in_template.csv'; a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <Dialog open onOpenChange={v => !v && handleClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Bulk Stock In</DialogTitle></DialogHeader>
        <div className="space-y-4 pt-1">
          <div className="bg-blue-50 rounded-lg p-3 text-sm text-blue-800 space-y-1">
            <p className="font-medium">CSV Format</p>
            <p>Required: <code className="bg-blue-100 px-1 rounded">partName</code>, <code className="bg-blue-100 px-1 rounded">quantity</code></p>
            <p>Optional: unitCost, supplierName, notes</p>
            <p className="text-blue-600 text-xs mt-1">Part name must exactly match a spare part in your masters.</p>
          </div>
          <Button variant="outline" size="sm" onClick={downloadTemplate} className="gap-2 w-full"><Download size={14} /> Download Template</Button>
          <div>
            <input ref={fileRef} type="file" accept=".csv" className="hidden" onChange={e => setFile(e.target.files?.[0] ?? null)} />
            <div onClick={() => fileRef.current?.click()}
              className={`border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition-colors ${file ? 'border-green-400 bg-green-50' : 'border-gray-200 hover:border-gray-300'}`}>
              <Upload size={20} className={`mx-auto mb-2 ${file ? 'text-green-500' : 'text-gray-400'}`} />
              {file ? <p className="text-sm font-medium text-green-700">{file.name}</p> : <p className="text-sm text-gray-500">Click to select a CSV file</p>}
            </div>
          </div>
          {result && (
            <div className="border rounded-lg p-4 space-y-2 text-sm">
              <div className="flex gap-4">
                <span className="text-gray-500">Total: <strong>{result.totalRows}</strong></span>
                <span className="text-green-600 flex items-center gap-1"><CheckCircle2 size={13} />{result.successCount} success</span>
                {result.failureCount > 0 && <span className="text-red-600 flex items-center gap-1"><XCircle size={13} />{result.failureCount} failed</span>}
              </div>
              {result.errors.length > 0 && (
                <div className="bg-red-50 rounded p-2 max-h-32 overflow-y-auto space-y-1">
                  {result.errors.map((e, i) => <p key={i} className="text-xs text-red-700">{e}</p>)}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="outline" onClick={handleClose}>Close</Button>
          {!result && <Button disabled={!file || mutation.isPending} onClick={() => file && mutation.mutate(file)} className="gap-2">
            <Upload size={14} />{mutation.isPending ? 'Uploading…' : 'Upload'}
          </Button>}
        </div>
      </DialogContent>
    </Dialog>
  )
}

// ─── Stock Tab ────────────────────────────────────────────────────────────────
function StockTab() {
  const { locked } = useSubscription()
  const [search, setSearch] = useState('')
  const [showStockIn, setShowStockIn] = useState(false)
  const [showBulkIn, setShowBulkIn] = useState(false)
  const [filterLow, setFilterLow] = useState(false)

  const { data, isLoading } = useQuery({ queryKey: ['stock'], queryFn: stockApi.getStock })
  const items = data?.data ?? []
  const lowStockCount = items.filter(i => i.isLowStock).length
  const filtered = items.filter(i => {
    const matchSearch = i.partName.toLowerCase().includes(search.toLowerCase()) || (i.category ?? '').toLowerCase().includes(search.toLowerCase())
    return matchSearch && (filterLow ? i.isLowStock : true)
  })

  return (
    <div className="space-y-4">
      {/* Stats + Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
          <div className="bg-gray-50 rounded-lg p-3">
            <p className="text-xs text-gray-500">Total Items</p>
            <p className="text-xl font-bold text-gray-900">{items.length}</p>
          </div>
          <div className="bg-gray-50 rounded-lg p-3">
            <p className="text-xs text-gray-500">In Stock</p>
            <p className="text-xl font-bold text-green-600">{items.filter(i => i.quantity > 0).length}</p>
          </div>
          <div className="bg-gray-50 rounded-lg p-3 cursor-pointer hover:bg-red-50" onClick={() => setFilterLow(f => !f)}>
            <p className="text-xs text-gray-500">Low Stock</p>
            <p className="text-xl font-bold text-red-600">{lowStockCount}</p>
          </div>
        </div>
        {!locked && (
          <div className="flex gap-2 shrink-0">
            <Button variant="outline" onClick={() => setShowBulkIn(true)} className="gap-2 flex-1 sm:flex-none"><Upload size={15} /> Bulk</Button>
            <Button onClick={() => setShowStockIn(true)} className="gap-2 flex-1 sm:flex-none"><Plus size={15} /> Add Stock</Button>
          </div>
        )}
      </div>

      {filterLow && (
        <div className="flex items-center gap-2 bg-red-50 border border-red-200 rounded-lg px-4 py-2 text-sm text-red-700">
          <AlertTriangle size={14} /> Showing low stock only
          <button className="ml-auto underline text-xs" onClick={() => setFilterLow(false)}>Clear</button>
        </div>
      )}

      <div className="relative">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <Input className="pl-9" placeholder="Search stock…" value={search} onChange={e => setSearch(e.target.value)} />
      </div>

      <div className="border rounded-lg overflow-hidden">
        {isLoading ? (
          <div className="p-6 text-center text-gray-400 text-sm"><Spinner /></div>
        ) : filtered.length === 0 ? (
          <div className="p-8 flex flex-col items-center gap-2 text-gray-400"><Boxes size={32} /><p className="text-sm">No stock records</p></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[480px]">
              <thead className="bg-gray-50 border-b">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium text-gray-600">Part</th>
                  <th className="text-left px-4 py-2.5 font-medium text-gray-600">Category</th>
                  <th className="text-left px-4 py-2.5 font-medium text-gray-600">Unit</th>
                  <th className="text-right px-4 py-2.5 font-medium text-gray-600">Qty</th>
                  <th className="text-right px-4 py-2.5 font-medium text-gray-600">Min</th>
                  <th className="text-left px-4 py-2.5 font-medium text-gray-600">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filtered.map(item => (
                  <tr key={item.inventoryId} className={`hover:bg-gray-50 ${item.isLowStock ? 'bg-red-50/30' : ''}`}>
                    <td className="px-4 py-3">
                      <p className="font-medium text-gray-900">{item.partName}</p>
                      {item.partNumber && <p className="text-xs text-gray-400">{item.partNumber}</p>}
                    </td>
                    <td className="px-4 py-3 text-gray-600">{item.category ?? '—'}</td>
                    <td className="px-4 py-3 text-gray-600">{item.unit}</td>
                    <td className="px-4 py-3 text-right font-semibold">{item.quantity}</td>
                    <td className="px-4 py-3 text-right text-gray-500">{item.minStockLevel}</td>
                    <td className="px-4 py-3">
                      {item.isLowStock
                        ? <span className="flex items-center gap-1 text-xs font-medium text-red-600"><AlertTriangle size={12} />Low</span>
                        : <span className="text-xs font-medium text-green-600">OK</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showStockIn && <StockInvoiceDialog onClose={() => setShowStockIn(false)} />}
      {showBulkIn  && <BulkStockInDialog onClose={() => setShowBulkIn(false)} />}
    </div>
  )
}

// ─── Equipment Approve/Reject Dialog ────────────────────────────────────────────
function EquipmentApprovalDialog({ part, onClose }: { part: EquipmentServicePart; onClose: () => void }) {
  const qc = useQueryClient()
  const [action, setAction] = useState<'APPROVED' | 'REJECTED'>('APPROVED')
  const available = part.availableStock ?? 0
  const unit = part.unit ?? ''
  const [qtyApproved, setQtyApproved] = useState(Math.min(part.quantityRequested, available))
  const [rejectionReason, setRejectionReason] = useState('')
  const isShortfall = part.quantityRequested > available

  const mutation = useMutation({
    mutationFn: () => equipmentApi.approvePart(part.id, {
      status: action,
      quantityApproved: action === 'APPROVED' ? qtyApproved : undefined,
      rejectionReason: action === 'REJECTED' ? rejectionReason : undefined,
    }),
    onSuccess: () => {
      toast.success(action === 'APPROVED' ? 'Part approved, stock deducted' : 'Part request rejected')
      qc.invalidateQueries({ queryKey: ['equipment-part-requests'] })
      qc.invalidateQueries({ queryKey: ['stock'] })
      qc.invalidateQueries({ queryKey: ['eq-services'] })
      onClose()
    },
    onError: (e: unknown) => toast.error(getApiError(e) ?? 'Failed to process'),
  })

  return (
    <Dialog open onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Process Part Request</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="bg-gray-50 rounded-lg p-3 space-y-1">
            <p><span className="text-gray-500">Part:</span> <strong>{part.sparePartName}</strong>{realPartNumber(part.partNumber) ? ` (${realPartNumber(part.partNumber)})` : ''}</p>
            <p><span className="text-gray-500">Service:</span> {part.serviceNumber}</p>
            <p><span className="text-gray-500">Machine:</span> {part.equipmentName}</p>
            <p><span className="text-gray-500">Requested by:</span> {part.requestedByName}</p>
            <p><span className="text-gray-500">Qty Requested:</span> <strong>{part.quantityRequested} {unit}</strong></p>
            <p><span className="text-gray-500">In Stock:</span>{' '}
              <strong className={isShortfall ? 'text-red-600' : 'text-green-700'}>{available} {unit}</strong></p>
          </div>
          {isShortfall && (
            <div className="bg-orange-50 border border-orange-200 rounded-lg px-3 py-2 text-xs text-orange-700">
              ⚠️ Requested ({part.quantityRequested}) exceeds stock ({available}). Approve up to {available} or reject.
            </div>
          )}
          <div className="flex gap-3">
            {(['APPROVED', 'REJECTED'] as const).map(a => (
              <button key={a} onClick={() => setAction(a)}
                className={`flex-1 py-2 rounded-lg border text-sm font-medium transition-colors ${
                  action === a
                    ? a === 'APPROVED' ? 'bg-green-600 text-white border-green-600' : 'bg-red-600 text-white border-red-600'
                    : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
                {a === 'APPROVED' ? '✓ Approve' : '✗ Reject'}
              </button>
            ))}
          </div>
          {action === 'APPROVED' && (
            <div>
              <Label>Quantity to Approve *</Label>
              <Input type="number" min={0} step="any" max={available} value={qtyApproved}
                onChange={e => setQtyApproved(Math.min(Number(e.target.value), available))} />
              <p className="text-xs text-gray-500 mt-1">Max: {available} {unit} in stock</p>
            </div>
          )}
          {action === 'REJECTED' && (
            <div>
              <Label>Rejection Reason *</Label>
              <Input value={rejectionReason} onChange={e => setRejectionReason(e.target.value)} placeholder="Reason…" />
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={mutation.isPending || (action === 'REJECTED' && !rejectionReason.trim())}
            className={action === 'APPROVED' ? 'bg-green-600 hover:bg-green-700' : 'bg-red-600 hover:bg-red-700'}
            onClick={() => mutation.mutate()}>
            {mutation.isPending ? 'Processing…' : action === 'APPROVED' ? 'Approve & Deduct Stock' : 'Reject Request'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// ─── Part Requests Tab ────────────────────────────────────────────────────────
function PartRequestsTab() {
  const [selected, setSelected] = useState<ServicePart | null>(null)
  const [eqSelected, setEqSelected] = useState<EquipmentServicePart | null>(null)

  const { data, isLoading } = useQuery({
    queryKey: ['part-requests'],
    queryFn: servicePartsApi.getPending,
    refetchInterval: 30_000,
  })
  const requests = data?.data ?? []

  const { data: eqData } = useQuery({
    queryKey: ['equipment-part-requests'],
    queryFn: equipmentApi.getPendingParts,
    refetchInterval: 30_000,
  })
  const eqRequests = eqData?.data ?? []

  return (
    <div className="space-y-4">
      <div className="bg-gray-50 rounded-lg p-3 inline-block">
        <p className="text-xs text-gray-500">Pending Requests</p>
        <p className="text-xl font-bold text-orange-600">{requests.length + eqRequests.length}</p>
      </div>

      <div className="border rounded-lg overflow-hidden">
        {isLoading ? (
          <div className="p-6 text-center text-gray-400 text-sm"><Spinner /></div>
        ) : requests.length === 0 ? (
          <div className="p-8 flex flex-col items-center gap-2 text-gray-400"><ClipboardList size={32} /><p className="text-sm">No pending requests</p></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[560px]">
              <thead className="bg-gray-50 border-b">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium text-gray-600">Part</th>
                  <th className="text-left px-4 py-2.5 font-medium text-gray-600">Service</th>
                  <th className="text-left px-4 py-2.5 font-medium text-gray-600">Vehicle</th>
                  <th className="text-left px-4 py-2.5 font-medium text-gray-600">Requested By</th>
                  <th className="text-left px-4 py-2.5 font-medium text-gray-600">Requested On</th>
                  <th className="text-right px-4 py-2.5 font-medium text-gray-600">Qty</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y">
                {requests.map(r => (
                  <tr key={r.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <p className="font-medium text-gray-900">{r.partName}</p>
                      {r.partNumber && <p className="text-xs text-gray-400">{r.partNumber}</p>}
                    </td>
                    <td className="px-4 py-3 text-gray-700">{r.serviceNumber}</td>
                    <td className="px-4 py-3 text-gray-700">{r.vehicleRegistrationNumber}</td>
                    <td className="px-4 py-3 text-gray-700">{r.requestedByName}</td>
                    <td className="px-4 py-3 text-gray-600 whitespace-nowrap">{fmtDateTime(r.createdAt)}</td>
                    <td className="px-4 py-3 text-right font-semibold">{r.quantityRequested} {r.unit}</td>
                    <td className="px-4 py-3">
                      <button onClick={() => setSelected(r)}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 text-xs font-medium hover:bg-blue-100 whitespace-nowrap">
                        <CheckCircle2 size={13} /> Process
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div>
        <h3 className="text-sm font-semibold text-gray-900 mb-2">Equipment Part Requests</h3>
        <div className="border rounded-lg overflow-hidden">
          {eqRequests.length === 0 ? (
            <div className="p-8 flex flex-col items-center gap-2 text-gray-400"><ClipboardList size={32} /><p className="text-sm">No pending equipment part requests</p></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[560px]">
                <thead className="bg-gray-50 border-b">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-medium text-gray-600">Part</th>
                    <th className="text-left px-4 py-2.5 font-medium text-gray-600">Service</th>
                    <th className="text-left px-4 py-2.5 font-medium text-gray-600">Machine</th>
                    <th className="text-left px-4 py-2.5 font-medium text-gray-600">Requested By</th>
                    <th className="text-left px-4 py-2.5 font-medium text-gray-600">Requested On</th>
                    <th className="text-right px-4 py-2.5 font-medium text-gray-600">Qty</th>
                    <th className="px-4 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {eqRequests.map(r => (
                    <tr key={r.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3">
                        <p className="font-medium text-gray-900">{r.sparePartName}</p>
                        {realPartNumber(r.partNumber) && <p className="text-xs text-gray-400">{realPartNumber(r.partNumber)}</p>}
                      </td>
                      <td className="px-4 py-3 text-gray-700">{r.serviceNumber}</td>
                      <td className="px-4 py-3 text-gray-700">{r.equipmentName}</td>
                      <td className="px-4 py-3 text-gray-700">{r.requestedByName}</td>
                      <td className="px-4 py-3 text-gray-600 whitespace-nowrap">{fmtDateTime(r.createdAt)}</td>
                      <td className="px-4 py-3 text-right font-semibold">{r.quantityRequested} {r.unit}</td>
                      <td className="px-4 py-3">
                        <button onClick={() => setEqSelected(r)}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 text-xs font-medium hover:bg-blue-100 whitespace-nowrap">
                          <CheckCircle2 size={13} /> Process
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {selected && <ApprovalDialog part={selected} onClose={() => setSelected(null)} />}
      {eqSelected && <EquipmentApprovalDialog part={eqSelected} onClose={() => setEqSelected(null)} />}
    </div>
  )
}

// ─── Transactions Tab ─────────────────────────────────────────────────────────
function txChip(type: StockTransactionType) {
  if (type === 'IN')  return <span className="flex items-center gap-1 text-xs font-medium text-green-700 bg-green-50 px-2 py-0.5 rounded"><ArrowDownCircle size={11} />IN</span>
  if (type === 'OUT') return <span className="flex items-center gap-1 text-xs font-medium text-orange-700 bg-orange-50 px-2 py-0.5 rounded"><ArrowUpCircle size={11} />OUT</span>
  return <span className="flex items-center gap-1 text-xs font-medium text-red-700 bg-red-50 px-2 py-0.5 rounded"><AlertOctagon size={11} />DMG</span>
}
const fmtDate = (d: string) => new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
const fmtDateTime = (d?: string | null) => d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'

// Only purchase stock-in entries can be edited (reconciling the running balance is safe for these only).
const isEditableTx = (t: SparePartsTransaction) => t.transactionType === 'IN' && t.referenceType === 'PURCHASE'

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-2 border-b border-gray-100 last:border-0">
      <span className="text-sm text-gray-500 shrink-0">{label}</span>
      <span className="text-sm text-gray-900 text-right break-words">{children}</span>
    </div>
  )
}

function TransactionDetailDrawer({ tx, canEdit, onClose }: { tx: SparePartsTransaction; canEdit: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const editable = canEdit && isEditableTx(tx)
  const [mode, setMode] = useState<'view' | 'edit'>('view')
  const [form, setForm] = useState({
    quantity: tx.quantity,
    unitCost: tx.unitCost != null ? String(tx.unitCost) : '',
    supplierName: tx.supplierName ?? '',
    invoiceNo: tx.invoiceNo ?? '',
    receivedDate: tx.createdAt ? tx.createdAt.slice(0, 10) : '',
    invoiceDate: tx.invoiceDate ?? '',
    notes: tx.notes ?? '',
  })

  const mutation = useMutation({
    mutationFn: () => stockApi.editStockIn(tx.id, {
      quantity: form.quantity,
      unitCost: form.unitCost ? Number(form.unitCost) : undefined,
      supplierName: form.supplierName || undefined,
      invoiceNo: form.invoiceNo || undefined,
      receivedDate: form.receivedDate || undefined,
      invoiceDate: form.invoiceDate || undefined,
      notes: form.notes || undefined,
    }),
    onSuccess: () => {
      toast.success('Stock entry updated successfully')
      qc.invalidateQueries({ queryKey: ['stock'] })
      qc.invalidateQueries({ queryKey: ['inventory-transactions'] })
      onClose()
    },
    onError: (e: unknown) => toast.error(getApiError(e, 'Failed to update stock entry') ?? 'Failed to update stock entry'),
  })

  return (
    <Sheet open onOpenChange={v => !v && onClose()}>
      <SheetContent className="w-full sm:max-w-md flex flex-col p-0">
        <SheetHeader className="px-6 py-4 border-b">
          <SheetTitle className="flex items-center gap-2">{txChip(tx.transactionType)} {tx.partName}</SheetTitle>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4">
          {mode === 'view' ? (
            <div>
              <DetailRow label="Date">{fmtDate(tx.createdAt)}</DetailRow>
              <DetailRow label="Part">{tx.partName} <span className="text-gray-400">({tx.unit})</span></DetailRow>
              <DetailRow label="Quantity">{tx.quantity} {tx.unit}</DetailRow>
              {tx.serviceNumber && <DetailRow label="Service">{tx.serviceNumber}{(tx.vehicleRegistrationNumber || tx.equipmentName) ? ` · ${tx.vehicleRegistrationNumber ?? tx.equipmentName}` : ''}</DetailRow>}
              {tx.requestedByName && <DetailRow label="Requested by">{tx.requestedByName}</DetailRow>}
              {tx.supplierName && <DetailRow label="Supplier">{tx.supplierName}</DetailRow>}
              {tx.invoiceNo && <DetailRow label="Invoice No">{tx.invoiceNo}</DetailRow>}
              {tx.invoiceDate && <DetailRow label="Invoice Date">{fmtDate(tx.invoiceDate)}</DetailRow>}
              <DetailRow label="Unit Price">{tx.unitCost ? `₹${tx.unitCost.toLocaleString('en-IN')}` : '—'}</DetailRow>
              <DetailRow label="Total">{tx.totalCost ? `₹${tx.totalCost.toLocaleString('en-IN')}` : '—'}</DetailRow>
              {tx.notes && <DetailRow label="Notes">{tx.notes}</DetailRow>}
              <DetailRow label="Recorded by">{tx.createdByName}</DetailRow>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label>Quantity *</Label>
                  <Input type="number" min={0.001} step="any" value={form.quantity}
                    onChange={e => setForm(f => ({ ...f, quantity: Number(e.target.value) }))} />
                </div>
                <div>
                  <Label>Unit Cost (₹)</Label>
                  <Input type="number" min={0} placeholder="Optional" value={form.unitCost}
                    onChange={e => setForm(f => ({ ...f, unitCost: e.target.value }))} />
                </div>
              </div>
              <div>
                <Label>Supplier Name</Label>
                <Input value={form.supplierName} placeholder="Optional"
                  onChange={e => setForm(f => ({ ...f, supplierName: e.target.value }))} />
              </div>
              <div>
                <Label>Invoice No</Label>
                <Input value={form.invoiceNo} placeholder="Optional"
                  onChange={e => setForm(f => ({ ...f, invoiceNo: e.target.value }))} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label>Received Date *</Label>
                  <Input type="date" value={form.receivedDate}
                    onChange={e => setForm(f => ({ ...f, receivedDate: e.target.value }))} />
                </div>
                <div>
                  <Label>Invoice Date</Label>
                  <Input type="date" value={form.invoiceDate}
                    onChange={e => setForm(f => ({ ...f, invoiceDate: e.target.value }))} />
                </div>
              </div>
              <div>
                <Label>Notes</Label>
                <Input value={form.notes} placeholder="Optional"
                  onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
              </div>
            </div>
          )}
        </div>

        <div className="border-t px-6 py-3 flex justify-end gap-2">
          {mode === 'view' ? (
            <>
              <Button variant="outline" onClick={onClose}>Close</Button>
              {editable && <Button onClick={() => setMode('edit')}><Pencil size={14} className="mr-1" />Edit</Button>}
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => setMode('view')}>Cancel</Button>
              <Button disabled={mutation.isPending || !(form.quantity > 0) || !form.receivedDate} onClick={() => mutation.mutate()}>
                {mutation.isPending ? 'Saving…' : 'Save Changes'}
              </Button>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

function TransactionsTab() {
  const { isEquipmentMode } = useSubscription()
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<StockTransactionType | 'ALL'>('ALL')
  const [selected, setSelected] = useState<SparePartsTransaction | null>(null)

  const role = useAuthStore(s => s.role)
  const canEdit = role === 'ADMIN' || role === 'OFFICE_STAFF' || role === 'STORE_KEEPER'

  const { data, isLoading } = useQuery({ queryKey: ['inventory-transactions'], queryFn: inventoryTransactionsApi.getAll })
  const transactions = data?.data ?? []

  const filtered = transactions.filter(t => {
    const matchSearch = t.partName.toLowerCase().includes(search.toLowerCase()) ||
      (t.serviceNumber ?? '').toLowerCase().includes(search.toLowerCase()) ||
      (t.vehicleRegistrationNumber ?? '').toLowerCase().includes(search.toLowerCase()) ||
      (t.equipmentName ?? '').toLowerCase().includes(search.toLowerCase()) ||
      (t.supplierName ?? '').toLowerCase().includes(search.toLowerCase()) ||
      (t.invoiceNo ?? '').toLowerCase().includes(search.toLowerCase())
    return matchSearch && (typeFilter === 'ALL' || t.transactionType === typeFilter)
  })

  return (
    <div className="space-y-4">
      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-gray-50 rounded-lg p-3"><p className="text-xs text-gray-500">Stock In</p><p className="text-xl font-bold text-green-600">{transactions.filter(t => t.transactionType === 'IN').length}</p></div>
        <div className="bg-gray-50 rounded-lg p-3"><p className="text-xs text-gray-500">Stock Out</p><p className="text-xl font-bold text-orange-600">{transactions.filter(t => t.transactionType === 'OUT').length}</p></div>
        <div className="bg-gray-50 rounded-lg p-3"><p className="text-xs text-gray-500">Damage</p><p className="text-xl font-bold text-red-600">{transactions.filter(t => t.transactionType === 'DAMAGE').length}</p></div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <Input className="pl-9 w-full" placeholder="Search by part, service, vehicle…" value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <div className="flex gap-1 shrink-0">
          {(['ALL', 'IN', 'OUT', 'DAMAGE'] as const).map(t => (
            <button key={t} onClick={() => setTypeFilter(t)}
              className={`flex-1 sm:flex-none px-3 py-1.5 rounded-lg text-xs font-medium border ${typeFilter === t ? (isEquipmentMode ? 'bg-feros-equip-sidebar text-white border-feros-equip-sidebar' : 'bg-feros-navy text-white border-feros-navy') : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
              {t}
            </button>
          ))}
        </div>
      </div>

      <div className="border rounded-lg overflow-hidden">
        {isLoading ? (
          <div className="p-6 text-center text-gray-400 text-sm"><Spinner /></div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-gray-400 text-sm">No transactions found</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[640px]">
              <thead className="bg-gray-50 border-b">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium text-gray-600">Date</th>
                  <th className="text-left px-4 py-2.5 font-medium text-gray-600">Type</th>
                  <th className="text-left px-4 py-2.5 font-medium text-gray-600">Part</th>
                  <th className="text-right px-4 py-2.5 font-medium text-gray-600">Qty</th>
                  <th className="text-left px-4 py-2.5 font-medium text-gray-600">Reference</th>
                  <th className="text-left px-4 py-2.5 font-medium text-gray-600">By</th>
                  <th className="text-right px-4 py-2.5 font-medium text-gray-600">Unit Price</th>
                  <th className="text-right px-4 py-2.5 font-medium text-gray-600">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filtered.map(t => (
                  <tr key={t.id} className="hover:bg-gray-50 cursor-pointer" onClick={() => setSelected(t)}>
                    <td className="px-4 py-3 text-gray-600 whitespace-nowrap">{fmtDate(t.createdAt)}</td>
                    <td className="px-4 py-3">{txChip(t.transactionType)}</td>
                    <td className="px-4 py-3"><p className="font-medium text-gray-900">{t.partName}</p><p className="text-xs text-gray-400">{t.unit}</p></td>
                    <td className="px-4 py-3 text-right font-semibold">{t.quantity}</td>
                    <td className="px-4 py-3 text-gray-700">
                      {t.serviceNumber ? <div><p>{t.serviceNumber}</p><p className="text-xs text-gray-400">{t.vehicleRegistrationNumber ?? t.equipmentName}</p></div>
                        : t.requestedByName ? <div><p>Req by {t.requestedByName}</p>{t.vehicleRegistrationNumber && <p className="text-xs text-gray-400">{t.vehicleRegistrationNumber}</p>}</div>
                        : t.vehicleRegistrationNumber ? <div><p>{t.vehicleRegistrationNumber}</p></div>
                        : t.supplierName ? <div><p>{t.supplierName}</p>{t.invoiceNo && <p className="text-xs text-gray-400">Inv {t.invoiceNo}{t.invoiceDate ? ` · ${fmtDate(t.invoiceDate)}` : ''}</p>}</div>
                        : <span className="text-gray-400">—</span>}
                    </td>
                    <td className="px-4 py-3 text-gray-600">{t.createdByName}</td>
                    <td className="px-4 py-3 text-right text-gray-700">{t.unitCost ? `₹${t.unitCost.toLocaleString('en-IN')}` : '—'}</td>
                    <td className="px-4 py-3 text-right text-gray-700">{t.totalCost ? `₹${t.totalCost.toLocaleString('en-IN')}` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selected && <TransactionDetailDrawer tx={selected} canEdit={canEdit} onClose={() => setSelected(null)} />}
    </div>
  )
}

// ─── Part Catalog Tab ─────────────────────────────────────────────────────────

const SPARE_PARTS_TEMPLATE = [
  'name,category,unit,minStockLevel',
  'Engine Oil Filter,Engine,Pieces,5',
  'Air Filter,Filters,Pieces,3',
  'Brake Pad Set,Brakes,Sets,2',
].join('\n')

function PartCatalogBulkDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const fileRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [result, setResult] = useState<BulkUploadResult | null>(null)

  function handleClose() { setFile(null); setResult(null); onClose() }

  const mutation = useMutation({
    mutationFn: (f: File) => sparePartsApi.bulkUpload(f),
    onSuccess: (res) => {
      setResult(res.data)
      qc.invalidateQueries({ queryKey: ['spare-parts'] })
      if (res.data.failureCount === 0) toast.success(`${res.data.successCount} parts uploaded`)
      else toast.warning(`${res.data.successCount} uploaded, ${res.data.failureCount} failed`)
    },
    onError: (e: unknown) => {
      toast.error(getApiError(e, 'Upload failed') ?? 'Upload failed')
    },
  })

  function downloadTemplate() {
    const blob = new Blob([SPARE_PARTS_TEMPLATE], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.href = url; a.download = 'spare_parts_template.csv'; a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <Dialog open onOpenChange={v => !v && handleClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Bulk Upload Spare Parts</DialogTitle></DialogHeader>
        <div className="space-y-4 pt-1">
          <div className="bg-blue-50 rounded-lg p-3 text-sm text-blue-800 space-y-1">
            <p className="font-medium">CSV Format</p>
            <p>Required: <code className="bg-blue-100 px-1 rounded">name</code></p>
            <p>Optional: category, unit (default: Pieces), minStockLevel (default: 0)</p>
            <p className="text-blue-600 text-xs mt-1">Part number is auto-generated for each part.</p>
          </div>
          <Button variant="outline" size="sm" onClick={downloadTemplate} className="gap-2 w-full"><Download size={14} /> Download Template</Button>
          <div>
            <input ref={fileRef} type="file" accept=".csv" className="hidden" onChange={e => setFile(e.target.files?.[0] ?? null)} />
            <div onClick={() => fileRef.current?.click()}
              className={`border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition-colors ${file ? 'border-green-400 bg-green-50' : 'border-gray-200 hover:border-gray-300'}`}>
              <Upload size={20} className={`mx-auto mb-2 ${file ? 'text-green-500' : 'text-gray-400'}`} />
              {file ? <p className="text-sm font-medium text-green-700">{file.name}</p> : <p className="text-sm text-gray-500">Click to select a CSV file</p>}
            </div>
          </div>
          {result && (
            <div className="border rounded-lg p-4 space-y-2 text-sm">
              <div className="flex gap-4">
                <span className="text-gray-500">Total: <strong>{result.totalRows}</strong></span>
                <span className="text-green-600 flex items-center gap-1"><CheckCircle2 size={13} />{result.successCount} success</span>
                {result.failureCount > 0 && <span className="text-red-600 flex items-center gap-1"><XCircle size={13} />{result.failureCount} failed</span>}
              </div>
              {result.errors.length > 0 && (
                <div className="bg-red-50 rounded p-2 max-h-32 overflow-y-auto space-y-1">
                  {result.errors.map((e, i) => <p key={i} className="text-xs text-red-700">{e}</p>)}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="outline" onClick={handleClose}>Close</Button>
          {!result && <Button disabled={!file || mutation.isPending} onClick={() => file && mutation.mutate(file)} className="gap-2">
            <Upload size={14} />{mutation.isPending ? 'Uploading…' : 'Upload'}
          </Button>}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function PartCatalogTab() {
  const qc = useQueryClient()
  const { locked } = useSubscription()
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<SparePart | null>(null)
  const [form, setForm] = useState({ name: '', category: '', unit: '', minStockLevel: 0 })
  const [bulkOpen, setBulkOpen] = useState(false)

  const { data, isLoading } = useQuery({ queryKey: ['spare-parts'], queryFn: sparePartsApi.getAll })
  const parts = data?.data ?? []

  const { data: catData } = useQuery({ queryKey: ['partCategories'], queryFn: globalMastersApi.getPartCategories })
  const partCategories = (catData?.data ?? []).map((c: { name: string }) => c.name)
  const { data: unitData } = useQuery({ queryKey: ['units'], queryFn: globalMastersApi.getUnits })
  const units = (unitData?.data ?? []).map((u: { name: string }) => u.name)

  const save = useMutation({
    mutationFn: () => editing ? sparePartsApi.update(editing.id, form) : sparePartsApi.create(form),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['spare-parts'] }); toast.success(editing ? 'Updated' : 'Added'); setOpen(false) },
    onError: () => toast.error('Failed to save'),
  })
  const del = useMutation({
    mutationFn: (id: number) => sparePartsApi.delete(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['spare-parts'] }); toast.success('Deleted') },
    onError: () => toast.error('Failed to delete'),
  })

  function openAdd() { setEditing(null); setForm({ name: '', category: '', unit: '', minStockLevel: 0 }); setOpen(true) }
  function openEdit(p: SparePart) { setEditing(p); setForm({ name: p.name, category: p.category ?? '', unit: p.unit, minStockLevel: p.minStockLevel }); setOpen(true) }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-gray-500">Define the parts catalog — name, category, unit and minimum stock alert level.</p>
        {!locked && (
          <div className="flex gap-2 shrink-0">
            <Button size="sm" variant="outline" onClick={() => setBulkOpen(true)} className="gap-1"><Upload size={13} />Bulk Upload</Button>
            <Button size="sm" onClick={openAdd}><Plus size={14} className="mr-1" />Add Part</Button>
          </div>
        )}
      </div>

      <div className="border rounded-lg overflow-hidden">
        {isLoading ? (
          <div className="p-6 text-center text-gray-400 text-sm"><Spinner /></div>
        ) : parts.length === 0 ? (
          <div className="p-8 flex flex-col items-center gap-2 text-gray-400"><Boxes size={32} /><p className="text-sm">No parts in catalog yet</p></div>
        ) : (
          <div className="divide-y">
            {parts.map(p => (
              <div key={p.id} className="flex items-center justify-between px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-gray-800">{p.name}</p>
                  <p className="text-xs text-gray-400">
                    <span className="font-mono text-gray-500">{p.partNumber}</span>
                    {p.category ? ` · ${p.category}` : ''}
                    {` · ${p.unit} · Min: ${p.minStockLevel}`}
                  </p>
                </div>
                {!locked && (
                  <div className="flex gap-1">
                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEdit(p)}><Pencil size={13} /></Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8 text-red-500 hover:text-red-600" onClick={() => del.mutate(p.id)}><Trash2 size={13} /></Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{editing ? 'Edit' : 'Add'} Spare Part</DialogTitle></DialogHeader>
          <div className="space-y-3 pt-1">
            <div>
              <Label>Name *</Label>
              <Input className="mt-1" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Engine Oil Filter" />
            </div>
            <div>
              <Label>Category</Label>
              <select className="mt-1 w-full border rounded-md px-3 py-2 text-sm" value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))}>
                <option value="">Select category…</option>
                {partCategories.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label>Unit *</Label>
                <select className="mt-1 w-full border rounded-md px-3 py-2 text-sm" value={form.unit} onChange={e => setForm(f => ({ ...f, unit: e.target.value }))}>
                  <option value="">— Select unit —</option>
                  {form.unit && !units.includes(form.unit) && <option value={form.unit}>{form.unit}</option>}
                  {units.map(u => <option key={u} value={u}>{u}</option>)}
                </select>
              </div>
              <div>
                <Label>Min Stock Alert</Label>
                <Input className="mt-1" type="number" min={0} value={form.minStockLevel} onChange={e => setForm(f => ({ ...f, minStockLevel: Number(e.target.value) }))} />
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={save.isPending || !form.name.trim() || !form.unit} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : editing ? 'Update' : 'Add'}</Button>
          </div>
        </DialogContent>
      </Dialog>
      {bulkOpen && <PartCatalogBulkDialog onClose={() => setBulkOpen(false)} />}
    </div>
  )
}

// ─── Main Page ────────────────────────────────────────────────────────────────
const TABS: { key: Tab; label: string }[] = [
  { key: 'stock',        label: 'Stock' },
  { key: 'requests',     label: 'Part Requests' },
  { key: 'transactions', label: 'Transactions' },
  { key: 'catalog',      label: 'Part Catalog' },
]

export default function InventoryPage() {
  const [tab, setTab] = useState<Tab>('stock')

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-gray-900">Inventory</h1>
        <p className="text-sm text-gray-500">Spare parts stock management and tracking</p>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b overflow-x-auto">
        {TABS.map(t => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors whitespace-nowrap ${
              tab === t.key
                ? 'border-feros-orange text-feros-orange'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Content */}
      {tab === 'stock'        && <StockTab />}
      {tab === 'requests'     && <PartRequestsTab />}
      {tab === 'transactions' && <TransactionsTab />}
      {tab === 'catalog'      && <PartCatalogTab />}
    </div>
  )
}
