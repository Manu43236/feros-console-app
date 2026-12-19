import { Spinner } from '@/components/ui/loader'
import { useState } from 'react'
import { useSubscription } from '@/context/SubscriptionContext'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { stockApi, sparePartsApi } from '@/api/inventory'
import { globalMastersApi } from '@/api/masters'
import type { SparePart, StockItem } from '@/types'
import { toast } from 'sonner'
import { Plus, Minus, Search, AlertTriangle, Boxes, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Label } from '@/components/ui/label'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { useAuthStore } from '@/store/authStore'

// ── Quick Create Part Dialog ────────────────────────────────────────────────────
function QuickCreatePartDialog({
  defaultName,
  onClose,
  onCreated,
}: {
  defaultName: string
  onClose: () => void
  onCreated: (part: SparePart) => void
}) {
  const qc = useQueryClient()
  const { data: unitData } = useQuery({ queryKey: ['units'], queryFn: globalMastersApi.getUnits })
  const units = (unitData?.data ?? []).map((u: { name: string }) => u.name)
  const [form, setForm] = useState({
    name: defaultName,
    unit: '',
    category: '',
    minStockLevel: 0,
  })

  const mutation = useMutation({
    mutationFn: () => sparePartsApi.create(form),
    onSuccess: (res) => {
      toast.success('Part created')
      qc.invalidateQueries({ queryKey: ['spare-parts'] })
      onCreated(res.data)
    },
    onError: (e: unknown) => {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(msg ?? 'Failed to create part')
    },
  })

  return (
    <Dialog open onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Create New Part</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div>
            <Label>Part Name *</Label>
            <Input
              value={form.name}
              onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
              placeholder="e.g. Hydraulic Oil 68"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Unit *</Label>
              <select
                className="w-full border rounded-md px-3 py-2 text-sm"
                value={form.unit}
                onChange={e => setForm(f => ({ ...f, unit: e.target.value }))}
              >
                <option value="">— Select unit —</option>
                {form.unit && !units.includes(form.unit) && <option value={form.unit}>{form.unit}</option>}
                {units.map(u => <option key={u} value={u}>{u}</option>)}
              </select>
            </div>
            <div>
              <Label>Category</Label>
              <Input
                value={form.category}
                onChange={e => setForm(f => ({ ...f, category: e.target.value }))}
                placeholder="e.g. Lubricants"
              />
            </div>
          </div>
          <div>
            <Label>Minimum Stock Level</Label>
            <Input
              type="number" min={0}
              value={form.minStockLevel}
              onChange={e => setForm(f => ({ ...f, minStockLevel: Number(e.target.value) }))}
            />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            disabled={mutation.isPending || !form.name.trim() || !form.unit}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending ? 'Creating…' : 'Add Part'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// ── Stock In Dialog ────────────────────────────────────────────────────────────
function StockInDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const role = useAuthStore(s => s.role)
  const canCreatePart = role === 'ADMIN' || role === 'STORE_KEEPER'
  const [quickCreateName, setQuickCreateName] = useState<string | null>(null)
  const [form, setForm] = useState({
    sparePartId: 0,
    quantity: 1,
    unitCost: '',
    supplierName: '',
    invoiceNo: '',
    invoiceDate: '',
    notes: '',
  })

  const { data: partsData } = useQuery({ queryKey: ['spare-parts'], queryFn: sparePartsApi.getAll })
  const parts = partsData?.data ?? []

  const mutation = useMutation({
    mutationFn: () => stockApi.stockIn({
      sparePartId: form.sparePartId,
      quantity: form.quantity,
      unitCost: form.unitCost ? Number(form.unitCost) : undefined,
      supplierName: form.supplierName || undefined,
      invoiceNo: form.invoiceNo || undefined,
      invoiceDate: form.invoiceDate || undefined,
      notes: form.notes || undefined,
    }),
    onSuccess: () => {
      toast.success('Stock added successfully')
      qc.invalidateQueries({ queryKey: ['stock'] })
      qc.invalidateQueries({ queryKey: ['inventory-transactions'] })
      onClose()
    },
    onError: (e: unknown) => {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(msg ?? 'Failed to add stock')
    },
  })

  return (
    <>
    <Sheet open onOpenChange={v => !v && onClose()}>
      <SheetContent className="w-full sm:max-w-md overflow-y-auto">
        <SheetHeader><SheetTitle>Add Stock (Stock In)</SheetTitle></SheetHeader>
        <div className="space-y-4 mt-4">
          <div>
            <Label>Spare Part *</Label>
            <SearchableSelect
              placeholder="Search or create part…"
              value={form.sparePartId ? String(form.sparePartId) : ''}
              onValueChange={v => setForm(f => ({ ...f, sparePartId: Number(v) }))}
              options={parts.map(p => ({ value: String(p.id), label: p.name + (p.partNumber ? ` (${p.partNumber})` : '') }))}
              onCreateNew={canCreatePart ? (name) => setQuickCreateName(name) : undefined}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Quantity *</Label>
              <Input
                type="number" min={1}
                value={form.quantity}
                onChange={e => setForm(f => ({ ...f, quantity: Number(e.target.value) }))}
              />
            </div>
            <div>
              <Label>Unit Cost (₹)</Label>
              <Input
                type="number" min={0} placeholder="Optional"
                value={form.unitCost}
                onChange={e => setForm(f => ({ ...f, unitCost: e.target.value }))}
              />
            </div>
          </div>
          <div>
            <Label>Supplier Name</Label>
            <Input value={form.supplierName} onChange={e => setForm(f => ({ ...f, supplierName: e.target.value }))} placeholder="Optional" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Invoice No</Label>
              <Input value={form.invoiceNo} onChange={e => setForm(f => ({ ...f, invoiceNo: e.target.value }))} placeholder="Optional" />
            </div>
            <div>
              <Label>Invoice Date</Label>
              <Input type="date" value={form.invoiceDate} onChange={e => setForm(f => ({ ...f, invoiceDate: e.target.value }))} />
            </div>
          </div>
          <div>
            <Label>Notes</Label>
            <Input value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="Optional" />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            disabled={mutation.isPending || form.sparePartId === 0 || form.quantity < 1}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending ? 'Adding…' : 'Add Stock'}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
    {quickCreateName !== null && (
      <QuickCreatePartDialog
        defaultName={quickCreateName}
        onClose={() => setQuickCreateName(null)}
        onCreated={(part) => {
          setForm(f => ({ ...f, sparePartId: part.id }))
          setQuickCreateName(null)
        }}
      />
    )}
    </>
  )
}

// ── Stock Out Dialog ───────────────────────────────────────────────────────────
function StockOutDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const [form, setForm] = useState({
    sparePartId: 0,
    quantity: 1,
    type: 'DAMAGE' as 'DAMAGE' | 'ADJUSTMENT',
    notes: '',
  })

  const { data: partsData } = useQuery({ queryKey: ['spare-parts'], queryFn: sparePartsApi.getAll })
  const parts = partsData?.data ?? []

  const { data: stockData } = useQuery({ queryKey: ['stock'], queryFn: stockApi.getStock })
  const selectedStock = stockData?.data?.find(s => s.sparePartId === form.sparePartId)

  const mutation = useMutation({
    mutationFn: () => stockApi.stockOut({
      sparePartId: form.sparePartId,
      quantity: form.quantity,
      type: form.type,
      notes: form.notes || undefined,
    }),
    onSuccess: () => {
      toast.success('Stock recorded successfully')
      qc.invalidateQueries({ queryKey: ['stock'] })
      qc.invalidateQueries({ queryKey: ['inventory-transactions'] })
      onClose()
    },
    onError: (e: unknown) => {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(msg ?? 'Failed to record stock out')
    },
  })

  return (
    <Dialog open onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Write-off / Stock Out</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div>
            <Label>Spare Part *</Label>
            <SearchableSelect
              placeholder="Select part…"
              value={form.sparePartId ? String(form.sparePartId) : ''}
              onValueChange={v => setForm(f => ({ ...f, sparePartId: Number(v) }))}
              options={parts.map(p => ({ value: String(p.id), label: p.name + (p.partNumber ? ` (${p.partNumber})` : '') }))}
            />
            {selectedStock && (
              <p className="text-xs text-gray-500 mt-1">Available: <strong>{selectedStock.quantity} {selectedStock.unit}</strong></p>
            )}
          </div>
          <div>
            <Label>Type *</Label>
            <div className="flex gap-2 mt-1">
              {(['DAMAGE', 'ADJUSTMENT'] as const).map(t => (
                <button
                  key={t}
                  onClick={() => setForm(f => ({ ...f, type: t }))}
                  className={`flex-1 py-2 rounded-lg border text-sm font-medium transition-colors ${
                    form.type === t
                      ? t === 'DAMAGE' ? 'bg-red-600 text-white border-red-600' : 'bg-orange-500 text-white border-orange-500'
                      : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  {t === 'DAMAGE' ? '🔴 Damage / Loss' : '🟠 Adjustment'}
                </button>
              ))}
            </div>
          </div>
          <div>
            <Label>Quantity *</Label>
            <Input
              type="number" min={1}
              max={selectedStock?.quantity ?? undefined}
              value={form.quantity}
              onChange={e => setForm(f => ({ ...f, quantity: Number(e.target.value) }))}
            />
          </div>
          <div>
            <Label>Notes</Label>
            <Input value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="e.g. Found damaged during inspection…" />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            disabled={mutation.isPending || form.sparePartId === 0 || form.quantity < 1}
            onClick={() => mutation.mutate()}
            className={form.type === 'DAMAGE' ? 'bg-red-600 hover:bg-red-700' : 'bg-orange-500 hover:bg-orange-600'}
          >
            {mutation.isPending ? 'Saving…' : 'Confirm Write-off'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// ── Stock Detail Drawer (view for all; edit for ADMIN) ────────────────────────────
function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between py-2 border-b border-gray-100 last:border-0">
      <span className="text-xs text-gray-500">{label}</span>
      <span className="text-sm font-medium text-gray-800">{value}</span>
    </div>
  )
}

function StockDetailDrawer({ item, isAdmin, onClose }: { item: StockItem; isAdmin: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const { data: unitData } = useQuery({ queryKey: ['units'], queryFn: globalMastersApi.getUnits })
  const units = (unitData?.data ?? []).map((u: { name: string }) => u.name)

  const [details, setDetails] = useState({
    name: item.partName,
    category: item.category ?? '',
    unit: item.unit,
    minStockLevel: String(item.minStockLevel),
  })
  const [adj, setAdj] = useState({
    newQuantity: String(item.quantity),
    unitCost: item.lastUnitCost != null ? String(item.lastUnitCost) : '',
    reason: '',
  })

  const onError = (e: unknown) => {
    const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message
    toast.error(msg ?? 'Something went wrong')
  }

  const detailsMutation = useMutation({
    mutationFn: () => sparePartsApi.update(item.sparePartId, {
      name: details.name.trim(),
      category: details.category || undefined,
      unit: details.unit,
      minStockLevel: Number(details.minStockLevel),
    }),
    onSuccess: () => {
      toast.success('Part details updated')
      qc.invalidateQueries({ queryKey: ['stock'] })
      qc.invalidateQueries({ queryKey: ['spare-parts'] })
    },
    onError,
  })

  const adjustMutation = useMutation({
    mutationFn: () => stockApi.adjustStock(item.sparePartId, {
      newQuantity: Number(adj.newQuantity),
      unitCost: adj.unitCost ? Number(adj.unitCost) : undefined,
      reason: adj.reason || undefined,
    }),
    onSuccess: () => {
      toast.success('Stock adjusted')
      qc.invalidateQueries({ queryKey: ['stock'] })
      qc.invalidateQueries({ queryKey: ['inventory-transactions'] })
      onClose()
    },
    onError,
  })

  return (
    <Sheet open onOpenChange={v => !v && onClose()}>
      <SheetContent className="w-full sm:max-w-md overflow-y-auto">
        <SheetHeader><SheetTitle>{item.partName}</SheetTitle></SheetHeader>

        {/* Summary */}
        <div className="mt-4 rounded-xl border p-4 flex items-center justify-between">
          <div>
            <p className="text-xs text-gray-500">Current Quantity</p>
            <p className="text-3xl font-bold text-gray-900">{item.quantity} <span className="text-base font-medium text-gray-400">{item.unit}</span></p>
          </div>
          {item.isLowStock
            ? <span className="flex items-center gap-1 text-xs font-medium text-red-600"><AlertTriangle size={13} /> Low Stock</span>
            : <span className="text-xs font-medium text-green-600">OK</span>}
        </div>

        {isAdmin ? (
          <div className="mt-5 space-y-6">
            {/* Edit part details */}
            <section className="space-y-3">
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Part Details</p>
              <div>
                <Label>Part Name *</Label>
                <Input value={details.name} onChange={e => setDetails(d => ({ ...d, name: e.target.value }))} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Part No.</Label>
                  <div className="h-9 flex items-center px-3 text-sm text-gray-500 bg-gray-50 border rounded-md">{item.partNumber ?? '—'}</div>
                </div>
                <div>
                  <Label>Category</Label>
                  <Input value={details.category} onChange={e => setDetails(d => ({ ...d, category: e.target.value }))} placeholder="Optional" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Unit *</Label>
                  <select className="w-full border rounded-md px-3 py-2 text-sm"
                    value={details.unit} onChange={e => setDetails(d => ({ ...d, unit: e.target.value }))}>
                    <option value="">— Select unit —</option>
                    {details.unit && !units.includes(details.unit) && <option value={details.unit}>{details.unit}</option>}
                    {units.map(u => <option key={u} value={u}>{u}</option>)}
                  </select>
                </div>
                <div>
                  <Label>Min Stock Level</Label>
                  <Input type="number" min={0} value={details.minStockLevel}
                    onChange={e => setDetails(d => ({ ...d, minStockLevel: e.target.value }))} />
                </div>
              </div>
              <Button className="w-full" disabled={detailsMutation.isPending || !details.name.trim() || !details.unit}
                onClick={() => detailsMutation.mutate()}>
                {detailsMutation.isPending ? 'Saving…' : 'Save Details'}
              </Button>
            </section>

            {/* Adjust quantity (audited) */}
            <section className="space-y-3">
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Adjust Quantity</p>
              <p className="text-xs text-gray-500">Changing the quantity is recorded as an audited adjustment.</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>New Quantity *</Label>
                  <Input type="number" min={0} step="any" value={adj.newQuantity}
                    onChange={e => setAdj(a => ({ ...a, newQuantity: e.target.value }))} />
                </div>
                <div>
                  <Label>Unit Cost (₹)</Label>
                  <Input type="number" min={0} placeholder="Optional" value={adj.unitCost}
                    onChange={e => setAdj(a => ({ ...a, unitCost: e.target.value }))} />
                </div>
              </div>
              <div>
                <Label>Reason</Label>
                <Input value={adj.reason} onChange={e => setAdj(a => ({ ...a, reason: e.target.value }))}
                  placeholder="e.g. Physical count correction" />
              </div>
              <Button variant="outline" className="w-full"
                disabled={adjustMutation.isPending || adj.newQuantity === '' || Number(adj.newQuantity) === item.quantity}
                onClick={() => adjustMutation.mutate()}>
                {adjustMutation.isPending ? 'Saving…' : 'Save Adjustment'}
              </Button>
            </section>
          </div>
        ) : (
          <div className="mt-5">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-1">Details</p>
            <DetailRow label="Part No." value={item.partNumber ?? '—'} />
            <DetailRow label="Category" value={item.category ?? '—'} />
            <DetailRow label="Unit" value={item.unit} />
            <DetailRow label="Min Stock Level" value={item.minStockLevel} />
            <DetailRow label="Last Unit Cost" value={item.lastUnitCost != null ? `₹${item.lastUnitCost}` : '—'} />
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}

// ── Page ───────────────────────────────────────────────────────────────────────
export default function StockPage() {
  const { locked } = useSubscription()
  const role = useAuthStore(s => s.role)
  const isAdmin = role === 'ADMIN'
  const [search, setSearch] = useState('')
  const [showStockIn, setShowStockIn] = useState(false)
  const [showStockOut, setShowStockOut] = useState(false)
  const [detailItem, setDetailItem] = useState<StockItem | null>(null)
  const [filterLow, setFilterLow] = useState(false)

  const { data, isLoading } = useQuery({ queryKey: ['stock'], queryFn: stockApi.getStock })
  const items = data?.data ?? []

  const lowStockCount = items.filter(i => i.isLowStock).length
  const filtered = items.filter(i => {
    const matchSearch = i.partName.toLowerCase().includes(search.toLowerCase()) ||
      (i.category ?? '').toLowerCase().includes(search.toLowerCase())
    const matchLow = filterLow ? i.isLowStock : true
    return matchSearch && matchLow
  })

  return (
    <div className="p-6 space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">Stock</h1>
          <p className="text-sm text-gray-500">Current spare parts stock levels</p>
        </div>
        {!locked && (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setShowStockOut(true)} className="gap-2 border-red-200 text-red-600 hover:bg-red-50">
              <Minus size={16} /> Write-off
            </Button>
            <Button onClick={() => setShowStockIn(true)} className="gap-2">
              <Plus size={16} /> Add Stock
            </Button>
          </div>
        )}
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border p-4">
          <p className="text-xs text-gray-500">Total Items</p>
          <p className="text-2xl font-bold text-gray-900">{items.length}</p>
        </div>
        <div className="bg-white rounded-xl border p-4">
          <p className="text-xs text-gray-500">In Stock</p>
          <p className="text-2xl font-bold text-green-600">{items.filter(i => i.quantity > 0).length}</p>
        </div>
        <div
          className="bg-white rounded-xl border p-4 cursor-pointer hover:border-red-300"
          onClick={() => setFilterLow(f => !f)}
        >
          <p className="text-xs text-gray-500">Low Stock Alerts</p>
          <p className="text-2xl font-bold text-red-600">{lowStockCount}</p>
        </div>
      </div>

      {filterLow && (
        <div className="flex items-center gap-2 bg-red-50 border border-red-200 rounded-lg px-4 py-2 text-sm text-red-700">
          <AlertTriangle size={15} />
          Showing low stock items only
          <button className="ml-auto underline" onClick={() => setFilterLow(false)}>Clear</button>
        </div>
      )}

      {/* Search */}
      <div className="relative max-w-xs">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <Input className="pl-9" placeholder="Search stock…" value={search} onChange={e => setSearch(e.target.value)} />
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-gray-400"><Spinner /></div>
        ) : filtered.length === 0 ? (
          <div className="p-10 flex flex-col items-center gap-2 text-gray-400">
            <Boxes size={36} />
            <p className="text-sm">No stock records found</p>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b">
              <tr>
                <th className="text-left px-4 py-3 font-medium text-gray-600">Part Name</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">Part No.</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">Category</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">Unit</th>
                <th className="text-right px-4 py-3 font-medium text-gray-600">Quantity</th>
                <th className="text-right px-4 py-3 font-medium text-gray-600">Min Level</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">Status</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtered.map(item => (
                <tr key={item.inventoryId} onClick={() => setDetailItem(item)}
                  className={`cursor-pointer hover:bg-gray-50 ${item.isLowStock ? 'bg-red-50/30' : ''}`}>
                  <td className="px-4 py-3 font-medium text-gray-900">{item.partName}</td>
                  <td className="px-4 py-3 text-gray-600">{item.partNumber ?? '—'}</td>
                  <td className="px-4 py-3 text-gray-600">{item.category ?? '—'}</td>
                  <td className="px-4 py-3 text-gray-600">{item.unit}</td>
                  <td className="px-4 py-3 text-right font-semibold text-gray-900">{item.quantity}</td>
                  <td className="px-4 py-3 text-right text-gray-500">{item.minStockLevel}</td>
                  <td className="px-4 py-3">
                    {item.isLowStock ? (
                      <span className="flex items-center gap-1 text-xs font-medium text-red-600">
                        <AlertTriangle size={13} /> Low Stock
                      </span>
                    ) : (
                      <span className="text-xs font-medium text-green-600">OK</span>
                    )}
                  </td>
                  <td className="px-2 py-3 text-right text-gray-300">
                    <ChevronRight size={16} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {showStockIn  && <StockInDialog  onClose={() => setShowStockIn(false)}  />}
      {showStockOut && <StockOutDialog onClose={() => setShowStockOut(false)} />}
      {detailItem   && <StockDetailDrawer item={detailItem} isAdmin={isAdmin} onClose={() => setDetailItem(null)} />}
    </div>
  )
}
