import { Spinner } from '@/components/ui/loader'
import { useState, useRef } from 'react'
import { useSubscription } from '@/context/SubscriptionContext'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { fuelLogsApi } from '@/api/fuelLogs'
import { vehiclesApi } from '@/api/vehicles'
import type { FuelLog, FuelPaymentMode, Vehicle } from '@/types'
import { toast } from 'sonner'
import {
  Fuel, IndianRupee, Gauge, TrendingUp, Search, Plus, Trash2,
  Edit2, Upload, X,
} from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { SearchableSelect } from '@/components/ui/searchable-select'

// ── Helpers ───────────────────────────────────────────────────────────────────
const fmt    = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`
const fmtNum = (n: number, dec = 2) => n.toLocaleString('en-IN', { minimumFractionDigits: dec, maximumFractionDigits: dec })

function paymentChip(mode: FuelPaymentMode) {
  const map: Record<FuelPaymentMode, { label: string; cls: string }> = {
    CASH:            { label: 'Cash',            cls: 'bg-green-50 text-green-700' },
    COMPANY_ACCOUNT: { label: 'Company Account', cls: 'bg-blue-50 text-blue-700' },
    REIMBURSEMENT:   { label: 'Reimbursement',   cls: 'bg-purple-50 text-purple-700' },
  }
  const { label, cls } = map[mode] ?? map.CASH
  return <span className={`px-2 py-0.5 rounded text-xs font-medium ${cls}`}>{label}</span>
}

// ── Delete Dialog ─────────────────────────────────────────────────────────────
function DeleteDialog({ log, onClose }: { log: FuelLog | null; onClose: () => void }) {
  const qc = useQueryClient()
  const mutation = useMutation({
    mutationFn: (id: number) => fuelLogsApi.delete(id),
    onSuccess: () => {
      toast.success('Fuel log deleted')
      qc.invalidateQueries({ queryKey: ['fuel-logs'] })
      onClose()
    },
    onError: (e: unknown) => {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(msg ?? 'Failed to delete')
    },
  })

  return (
    <Dialog open={!!log} onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader><DialogTitle>Delete Fuel Log</DialogTitle></DialogHeader>
        <p className="text-sm text-gray-600">
          Delete fuel entry for <strong>{log?.vehicleRegistrationNumber}</strong> on{' '}
          <strong>{log?.fillDate}</strong>? This cannot be undone.
        </p>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="destructive" disabled={mutation.isPending}
            onClick={() => log && mutation.mutate(log.id)}>
            {mutation.isPending ? 'Deleting…' : 'Delete'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// ── Add / Edit Dialog ─────────────────────────────────────────────────────────
interface FuelLogForm {
  vehicleId: string
  fillDate: string
  litresFilled: string
  fuelLevelBeforeFill: string
  odometerReading: string
  costPerLitre: string
  totalCost: string
  isFullTank: boolean
  paymentMode: FuelPaymentMode
  fuelStationName: string
  fuelStationCity: string
  notes: string
  receiptUrl: string
}

function nowDateTimeLocal() {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const BLANK: FuelLogForm = {
  vehicleId: '', fillDate: nowDateTimeLocal(), litresFilled: '', fuelLevelBeforeFill: '', odometerReading: '',
  costPerLitre: '', totalCost: '', isFullTank: false,
  paymentMode: 'CASH', fuelStationName: '', fuelStationCity: '',
  notes: '', receiptUrl: '',
}

function toForm(log: FuelLog): FuelLogForm {
  return {
    vehicleId:       String(log.vehicleId),
    fillDate:        log.fillDate ? log.fillDate.slice(0, 16) : nowDateTimeLocal(),
    litresFilled:    String(log.litresFilled),
    fuelLevelBeforeFill: log.fuelLevelBeforeFill != null ? String(log.fuelLevelBeforeFill) : '',
    odometerReading: String(log.odometerReading),
    costPerLitre:    String(log.costPerLitre),
    totalCost:       String(log.totalCost),
    isFullTank:      log.isFullTank,
    paymentMode:     log.paymentMode,
    fuelStationName: log.fuelStationName ?? '',
    fuelStationCity: log.fuelStationCity ?? '',
    notes:           log.notes ?? '',
    receiptUrl:      log.receiptUrl ?? '',
  }
}

function FuelLogDialog({
  editing, open, onClose, vehicles,
}: {
  editing: FuelLog | null
  open: boolean
  onClose: () => void
  vehicles: Vehicle[]
}) {
  const qc = useQueryClient()
  const [form, setForm] = useState<FuelLogForm>(() => editing ? toForm(editing) : BLANK)
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  // Reset form when dialog opens
  const [prevOpen, setPrevOpen] = useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) setForm(editing ? toForm(editing) : BLANK)
  }

  const set = (field: keyof FuelLogForm, value: string | boolean) =>
    setForm(f => ({ ...f, [field]: value }))

  // Selected vehicle info
  const selectedVehicle = vehicles.find(v => String(v.id) === form.vehicleId)
  const tankCapacity     = selectedVehicle?.fuelTankCapacity ? Number(selectedVehicle.fuelTankCapacity) : null
  const currentFuel      = selectedVehicle?.currentFuelLevel  ? Number(selectedVehicle.currentFuelLevel)  : 0
  // Max fillable is capacity minus what the user says is actually in the tank now (editable
  // "remaining before fill"), not the stale stored level — fuel isn't drawn down between fills.
  const remainingBefore  = form.fuelLevelBeforeFill !== '' ? Number(form.fuelLevelBeforeFill) : currentFuel
  const maxFillable      = tankCapacity != null ? tankCapacity - remainingBefore : null

  // When vehicle changes: auto-fill odometer
  function handleVehicleChange(vehicleId: string) {
    const v = vehicles.find(vv => String(vv.id) === vehicleId)
    const est = v?.estimatedFuelLevel ?? v?.currentFuelLevel
    setForm(f => ({
      ...f,
      vehicleId,
      odometerReading: v?.currentOdometerReading ? String(v.currentOdometerReading) : f.odometerReading,
      fuelLevelBeforeFill: est != null ? String(est) : '',
      litresFilled: '',
      isFullTank: false,
    }))
  }

  // When Full Tank toggled on: auto-fill max fillable litres
  function handleFullTankChange(checked: boolean) {
    if (checked && maxFillable != null) {
      setForm(f => ({ ...f, isFullTank: true, litresFilled: maxFillable.toFixed(2) }))
      autoTotal(maxFillable.toFixed(2))
    } else {
      set('isFullTank', checked)
    }
  }

  // Auto-calc total cost
  const autoTotal = (litresOverride?: string) => {
    const l = parseFloat(litresOverride ?? form.litresFilled)
    const c = parseFloat(form.costPerLitre)
    if (!isNaN(l) && !isNaN(c)) set('totalCost', (l * c).toFixed(2))
  }

  // Validate litres against tank
  function validateLitres(value: string): string | null {
    const l = parseFloat(value)
    if (isNaN(l)) return null
    if (tankCapacity != null && l > tankCapacity) return `Cannot exceed tank capacity (${tankCapacity} L)`
    if (maxFillable != null && l > maxFillable) return `Tank already has ${remainingBefore} L — max fillable is ${maxFillable.toFixed(1)} L`
    return null
  }
  const litresError = validateLitres(form.litresFilled)

  const mutation = useMutation({
    mutationFn: (data: Record<string, unknown>) =>
      editing
        ? fuelLogsApi.update(editing.id, data)
        : fuelLogsApi.create(data),
    onSuccess: () => {
      toast.success(editing ? 'Fuel log updated' : 'Fuel log added')
      qc.invalidateQueries({ queryKey: ['fuel-logs'] })
      onClose()
    },
    onError: (e: unknown) => {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(msg ?? 'Failed to save')
    },
  })

  async function handleUpload(file: File) {
    if (!form.vehicleId) { toast.error('Select a vehicle first'); return }
    setUploading(true)
    try {
      const res = await fuelLogsApi.uploadReceipt(Number(form.vehicleId), file)
      set('receiptUrl', res.data?.publicUrl ?? '')
      toast.success('Receipt uploaded')
    } catch {
      toast.error('Upload failed')
    } finally {
      setUploading(false)
    }
  }

  function submit() {
    if (!form.vehicleId || !form.fillDate || !form.litresFilled || !form.fuelLevelBeforeFill || !form.odometerReading || !form.costPerLitre) {
      toast.error('Fill all required fields')
      return
    }
    if (form.fillDate > nowDateTimeLocal()) { toast.error('Fill date cannot be in the future'); return }
    if (litresError) { toast.error(litresError); return }
    const remaining = parseFloat(form.fuelLevelBeforeFill)
    if (isNaN(remaining) || remaining < 0 || (tankCapacity != null && remaining > tankCapacity)) {
      toast.error(tankCapacity != null ? `Fuel before filling must be 0–${tankCapacity} L` : 'Enter valid fuel level before filling')
      return
    }
    const payload: Record<string, unknown> = {
      vehicleId:       Number(form.vehicleId),
      fillDate:        form.fillDate ? `${form.fillDate}:00` : undefined,
      litresFilled:    parseFloat(form.litresFilled),
      fuelLevelBeforeFill: remaining,
      odometerReading: parseFloat(form.odometerReading),
      costPerLitre:    parseFloat(form.costPerLitre),
      totalCost:       form.totalCost ? parseFloat(form.totalCost) : undefined,
      isFullTank:      form.isFullTank,
      paymentMode:     form.paymentMode,
      fuelStationName: form.fuelStationName || undefined,
      fuelStationCity: form.fuelStationCity || undefined,
      notes:           form.notes || undefined,
      receiptUrl:      form.receiptUrl || undefined,
    }
    mutation.mutate(payload)
  }

  const PAYMENT_MODES: { value: FuelPaymentMode; label: string }[] = [
    { value: 'CASH',            label: 'Cash' },
    { value: 'COMPANY_ACCOUNT', label: 'Company Account' },
    { value: 'REIMBURSEMENT',   label: 'Reimbursement' },
  ]

  return (
    <Sheet open={open} onOpenChange={v => !v && onClose()}>
      <SheetContent className="w-full sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{editing ? 'Edit Fuel Log' : 'Add Fuel Log'}</SheetTitle>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {/* Vehicle */}
          <div>
            <Label>Vehicle *</Label>
            <SearchableSelect
              value={form.vehicleId}
              onValueChange={handleVehicleChange}
              options={vehicles.map(v => ({ value: String(v.id), label: v.registrationNumber }))}
              placeholder="Select vehicle…"
              className="mt-1"
            />
            {tankCapacity != null && (
              <p className="text-xs text-blue-600 mt-1">
                Tank: {tankCapacity} L · Remaining now: {remainingBefore} L · Max fillable: <strong>{maxFillable?.toFixed(1)} L</strong>
              </p>
            )}
          </div>

          {/* Date + Time */}
          <div>
            <Label>Fill Date & Time *</Label>
            <Input type="datetime-local" className="mt-1" max={nowDateTimeLocal()} value={form.fillDate}
              onChange={e => set('fillDate', e.target.value)} />
          </div>

          {/* Fuel level before filling (required — drives mileage) */}
          <div>
            <Label>Fuel Level Before Filling (L) *</Label>
            {tankCapacity != null && (
              <p className="text-xs text-gray-400 mb-0.5">Remaining in tank now · max {tankCapacity} L</p>
            )}
            <Input className="mt-1" type="text" inputMode="decimal" placeholder="e.g. 100"
              value={form.fuelLevelBeforeFill}
              onChange={e => set('fuelLevelBeforeFill', e.target.value)} />
          </div>

          {/* Litres + Cost per litre */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Litres Filled *</Label>
              {maxFillable != null && (
                <p className="text-xs text-gray-400 mb-0.5">Max: {maxFillable.toFixed(1)} L</p>
              )}
              <Input className="mt-1" type="text" inputMode="decimal"
                placeholder={maxFillable != null ? `Max ${maxFillable.toFixed(1)} L` : 'e.g. 50'}
                value={form.litresFilled}
                onChange={e => set('litresFilled', e.target.value)}
                onBlur={() => autoTotal()} />
              {litresError && <p className="text-xs text-red-500 mt-0.5">{litresError}</p>}
            </div>
            <div>
              <Label>Cost / Litre (₹) *</Label>
              <Input className="mt-1" type="text" inputMode="decimal" placeholder="e.g. 96.50"
                value={form.costPerLitre}
                onChange={e => set('costPerLitre', e.target.value)}
                onBlur={() => autoTotal()} />
            </div>
          </div>

          {/* Total cost + Odometer */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Total Cost (₹)</Label>
              <Input className="mt-1" type="text" inputMode="decimal" placeholder="Auto-calculated"
                value={form.totalCost}
                onChange={e => set('totalCost', e.target.value)} />
            </div>
            <div>
              <Label>Odometer Reading (km) *</Label>
              <Input className="mt-1" type="text" inputMode="decimal" placeholder="e.g. 45820"
                value={form.odometerReading}
                onChange={e => set('odometerReading', e.target.value)} />
            </div>
          </div>

          {/* Payment mode + Full tank */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Payment Mode</Label>
              <SearchableSelect
                value={form.paymentMode}
                onValueChange={v => set('paymentMode', v as FuelPaymentMode)}
                options={PAYMENT_MODES.map(m => ({ value: m.value, label: m.label }))}
                placeholder="Select…"
                className="mt-1"
              />
            </div>
            <div className="flex items-end pb-1">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={form.isFullTank}
                  onChange={e => handleFullTankChange(e.target.checked)}
                  className="w-4 h-4 accent-feros-navy" />
                <span className="text-sm font-medium text-gray-700">Full Tank</span>
              </label>
            </div>
          </div>

          {/* Station details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Fuel Station Name</Label>
              <Input className="mt-1" placeholder="e.g. HP Petrol Pump"
                value={form.fuelStationName}
                onChange={e => set('fuelStationName', e.target.value)} />
            </div>
            <div>
              <Label>City</Label>
              <Input className="mt-1" placeholder="e.g. Vizianagaram"
                value={form.fuelStationCity}
                onChange={e => set('fuelStationCity', e.target.value)} />
            </div>
          </div>

          {/* Notes */}
          <div>
            <Label>Notes</Label>
            <textarea
              className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm resize-none h-20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              placeholder="Optional notes…"
              value={form.notes}
              onChange={e => set('notes', e.target.value)}
            />
          </div>

          {/* Receipt upload */}
          <div>
            <Label>Receipt</Label>
            <div className="mt-1 flex items-center gap-2">
              {form.receiptUrl ? (
                <>
                  <a href={form.receiptUrl} target="_blank" rel="noreferrer"
                    className="text-xs text-blue-600 underline truncate max-w-[200px]">
                    View receipt
                  </a>
                  <button onClick={() => set('receiptUrl', '')}
                    className="text-gray-400 hover:text-red-500">
                    <X size={14} />
                  </button>
                </>
              ) : (
                <Button type="button" variant="outline" size="sm"
                  disabled={uploading}
                  onClick={() => fileRef.current?.click()}>
                  <Upload size={14} className="mr-1" />
                  {uploading ? 'Uploading…' : 'Upload Receipt'}
                </Button>
              )}
              <input ref={fileRef} type="file" accept="image/*,application/pdf" className="hidden"
                onChange={e => { const f = e.target.files?.[0]; if (f) handleUpload(f) }} />
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 px-6 py-4 border-t shrink-0">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={mutation.isPending} onClick={submit}>
            {mutation.isPending ? 'Saving…' : editing ? 'Update' : 'Add Fuel Log'}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}

// ── Fuel Log Table ────────────────────────────────────────────────────────────
function FuelLogTable({ logs, onEdit, onDelete }: {
  logs: FuelLog[]
  onEdit: (log: FuelLog) => void
  onDelete: (log: FuelLog) => void
}) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
      <table className="min-w-full divide-y divide-gray-200 text-sm">
        <thead className="bg-gray-50">
          <tr>
            {['Vehicle', 'Date', 'Payment', 'Litres', 'Odometer', '₹/Litre', 'Mileage', 'Station', 'Total Cost', ''].map(h => (
              <th key={h} className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider whitespace-nowrap">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {logs.map(l => (
            <tr key={l.id} className="hover:bg-gray-50 transition-colors">
              <td className="px-4 py-3 whitespace-nowrap">
                <div className="font-medium text-gray-900">{l.vehicleRegistrationNumber}</div>
                {l.isFullTank && <span className="px-1.5 py-0.5 rounded text-xs font-medium bg-orange-50 text-orange-700">Full Tank</span>}
              </td>
              <td className="px-4 py-3 text-gray-600 whitespace-nowrap text-xs">{l.fillDate}</td>
              <td className="px-4 py-3 whitespace-nowrap">{paymentChip(l.paymentMode)}</td>
              <td className="px-4 py-3 text-gray-700 whitespace-nowrap">{fmtNum(l.litresFilled)} L</td>
              <td className="px-4 py-3 text-gray-700 whitespace-nowrap">{fmtNum(l.odometerReading, 0)} km</td>
              <td className="px-4 py-3 text-gray-700 whitespace-nowrap">₹{fmtNum(l.costPerLitre)}</td>
              <td className="px-4 py-3 whitespace-nowrap">
                {l.mileageKmPerLitre != null
                  ? <span className="text-gray-700">{fmtNum(l.mileageKmPerLitre)} km/L</span>
                  : <span className="text-gray-400">—</span>}
              </td>
              <td className="px-4 py-3 text-gray-600 text-xs">
                {l.fuelStationName
                  ? <>{l.fuelStationName}{l.fuelStationCity ? <div className="text-gray-400">{l.fuelStationCity}</div> : null}</>
                  : <span className="text-gray-400">—</span>}
              </td>
              <td className="px-4 py-3 font-semibold text-gray-900 whitespace-nowrap">{fmt(l.totalCost)}</td>
              <td className="px-4 py-3 whitespace-nowrap">
                <div className="flex items-center gap-1">
                  {l.receiptUrl && (
                    <a href={l.receiptUrl} target="_blank" rel="noreferrer"
                      className="p-1.5 text-gray-400 hover:text-blue-600 rounded transition-colors" title="Receipt">
                      <Upload size={14} />
                    </a>
                  )}
                  <button onClick={() => onEdit(l)}
                    className="p-1.5 text-gray-400 hover:text-feros-navy rounded transition-colors" title="Edit">
                    <Edit2 size={14} />
                  </button>
                  <button onClick={() => onDelete(l)}
                    className="p-1.5 text-gray-400 hover:text-red-600 rounded transition-colors" title="Delete">
                    <Trash2 size={14} />
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ── Main Page ─────────────────────────────────────────────────────────────────
type FilterMode = 'ALL' | FuelPaymentMode | 'FULL_TANK'

function filterToParams(filter: FilterMode): { paymentMode?: string; fullTank?: boolean } {
  if (filter === 'FULL_TANK')        return { fullTank: true }
  if (filter === 'CASH')             return { paymentMode: 'CASH' }
  if (filter === 'COMPANY_ACCOUNT')  return { paymentMode: 'COMPANY_ACCOUNT' }
  if (filter === 'REIMBURSEMENT')    return { paymentMode: 'REIMBURSEMENT' }
  return {}
}

export default function FuelLogsPage() {
  const { locked } = useSubscription()
  const [search, setSearch]     = useState('')
  const [filter, setFilter]     = useState<FilterMode>('ALL')
  const [page, setPage]         = useState(0)
  const [showAdd, setShowAdd]   = useState(false)
  const [editing, setEditing]   = useState<FuelLog | null>(null)
  const [toDelete, setToDelete] = useState<FuelLog | null>(null)

  function handleFilterChange(f: FilterMode) { setFilter(f); setPage(0) }
  function handleSearch(v: string) { setSearch(v); setPage(0) }

  const filterParams = filterToParams(filter)

  const { data, isLoading } = useQuery({
    queryKey: ['fuel-logs', page, filter, search],
    queryFn:  () => fuelLogsApi.getAll({ page, size: 20, search: search || undefined, ...filterParams }),
  })
  const pageData  = data?.data
  const logs: FuelLog[] = pageData?.content ?? []
  const totalPages    = pageData?.totalPages ?? 1
  const totalElements = pageData?.totalElements ?? 0

  const { data: vehiclesData } = useQuery({
    queryKey: ['vehicles'],
    queryFn:  () => vehiclesApi.getAll(),
  })
  const vehicles: Vehicle[] = vehiclesData?.data ?? []

  // Stats from current page
  const totalLitres = logs.reduce((s, l) => s + l.litresFilled, 0)
  const totalCost   = logs.reduce((s, l) => s + l.totalCost, 0)
  const mileageLogs = logs.filter(l => l.mileageKmPerLitre != null)
  const avgMileage  = mileageLogs.length > 0
    ? mileageLogs.reduce((s, l) => s + (l.mileageKmPerLitre ?? 0), 0) / mileageLogs.length
    : null

  const filterPills: { label: string; value: FilterMode }[] = [
    { label: 'All',             value: 'ALL' },
    { label: 'Full Tank',       value: 'FULL_TANK' },
    { label: 'Cash',            value: 'CASH' },
    { label: 'Company Account', value: 'COMPANY_ACCOUNT' },
    { label: 'Reimbursement',   value: 'REIMBURSEMENT' },
  ]

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Fuel Logs</h1>
          <p className="text-sm text-gray-500 mt-0.5">Track fuel consumption across your fleet</p>
        </div>
        {!locked && (
          <Button onClick={() => setShowAdd(true)} className="gap-2">
            <Plus size={16} /> Add Fuel Log
          </Button>
        )}
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border p-4 flex items-center gap-4">
          <div className="p-2.5 bg-orange-50 rounded-lg"><Fuel size={20} className="text-orange-600" /></div>
          <div>
            <p className="text-xs text-gray-500">Total Entries</p>
            <p className="text-lg font-bold text-gray-900">{totalElements}</p>
          </div>
        </div>
        <div className="bg-white rounded-xl border p-4 flex items-center gap-4">
          <div className="p-2.5 bg-blue-50 rounded-lg"><Gauge size={20} className="text-blue-600" /></div>
          <div>
            <p className="text-xs text-gray-500">Total Litres</p>
            <p className="text-lg font-bold text-gray-900">{fmtNum(totalLitres, 0)} L</p>
          </div>
        </div>
        <div className="bg-white rounded-xl border p-4 flex items-center gap-4">
          <div className="p-2.5 bg-green-50 rounded-lg"><IndianRupee size={20} className="text-green-600" /></div>
          <div>
            <p className="text-xs text-gray-500">Total Spent</p>
            <p className="text-lg font-bold text-gray-900">{fmt(totalCost)}</p>
          </div>
        </div>
        <div className="bg-white rounded-xl border p-4 flex items-center gap-4">
          <div className="p-2.5 bg-purple-50 rounded-lg"><TrendingUp size={20} className="text-purple-600" /></div>
          <div>
            <p className="text-xs text-gray-500">Avg Mileage</p>
            <p className="text-lg font-bold text-gray-900">
              {avgMileage != null ? `${fmtNum(avgMileage)} km/L` : '—'}
            </p>
          </div>
        </div>
      </div>

      {/* Filters + Search + Pagination */}
      <div className="flex items-center gap-4 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          {filterPills.map(p => (
            <button
              key={p.value}
              onClick={() => handleFilterChange(p.value)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                filter === p.value
                  ? 'bg-gray-900 text-white'
                  : 'bg-white border text-gray-600 hover:border-gray-400'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 bg-white border rounded-lg px-3 py-2">
          <Search size={14} className="text-gray-400" />
          <Input
            placeholder="Search vehicle, station…"
            value={search}
            onChange={e => handleSearch(e.target.value)}
            className="border-0 shadow-none focus-visible:ring-0 p-0 h-auto text-sm w-48"
          />
        </div>
        <div className="ml-auto flex items-center gap-2 text-sm text-gray-500">
          <span>{totalElements} total</span>
          <button
            onClick={() => setPage(p => Math.max(0, p - 1))}
            disabled={page === 0}
            className="px-2 py-1 rounded border bg-white hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed text-xs"
          >Prev</button>
          <span className="px-2 py-1 rounded border bg-gray-50 text-xs font-medium">
            {page + 1} / {Math.max(1, totalPages)}
          </span>
          <button
            onClick={() => setPage(p => p + 1)}
            disabled={page >= totalPages - 1}
            className="px-2 py-1 rounded border bg-white hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed text-xs"
          >Next</button>
        </div>
      </div>

      {/* List */}
      {isLoading ? (
        <div className="text-center py-16 text-gray-400 text-sm"><Spinner /></div>
      ) : logs.length === 0 ? (
        <div className="text-center py-16">
          <Fuel size={40} className="mx-auto text-gray-300 mb-3" />
          <p className="text-gray-400 text-sm">
            {search || filter !== 'ALL' ? 'No logs match your filters' : 'No fuel logs yet'}
          </p>
          {!search && filter === 'ALL' && (
            <Button variant="outline" className="mt-3" onClick={() => setShowAdd(true)}>
              Add First Fuel Log
            </Button>
          )}
        </div>
      ) : (
        <FuelLogTable
          logs={logs}
          onEdit={setEditing}
          onDelete={setToDelete}
        />
      )}

      {/* Dialogs */}
      <FuelLogDialog
        open={showAdd}
        editing={null}
        vehicles={vehicles}
        onClose={() => setShowAdd(false)}
      />
      {editing && (
        <FuelLogDialog
          open={!!editing}
          editing={editing}
          vehicles={vehicles}
          onClose={() => setEditing(null)}
        />
      )}
      <DeleteDialog log={toDelete} onClose={() => setToDelete(null)} />
    </div>
  )
}
