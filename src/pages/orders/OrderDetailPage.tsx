import { Spinner } from '@/components/ui/loader'
import { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm, type Resolver } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { ordersApi } from '@/api/orders'
import apiClient from '@/api/client'
import { vehiclesApi } from '@/api/vehicles'
import { staffApi } from '@/api/staff'
import { lrsApi } from '@/api/lrs'
import { breakdownsApi, type VehicleCurrentStaff } from '@/api/breakdowns'
import { toast } from 'sonner'
import { format, parseISO } from 'date-fns'
import {
  ArrowLeft, Truck, Plus, Package, MapPin,
  Scale, Receipt, User, ChevronDown, ChevronUp,
  Pencil, X, RefreshCw, FileText, ExternalLink, ClipboardList,
  AlertTriangle, CheckCircle, WrenchIcon, Wallet, Trash2,
} from 'lucide-react'
import type { Breakdown, BreakdownDuration, BreakdownType, OrderPayment, OrderPaymentType, DeductionReason, PaymentMode, OrderShortCloseReason } from '@/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { StatusBadge, PaymentStatusBadge, OrderForm } from './OrdersPage'
import { cn } from '@/lib/utils'
import type { StaffAllocation, VehicleAllocation } from '@/types'
import { useAuthStore } from '@/store/authStore'
import { openOrderPdf } from './OrderPdf'
import { AllocationBreakdown } from '@/components/shared/AllocationBreakdown'

// ── helpers ───────────────────────────────────────────────────────────────────
function fmt(date?: string) {
  if (!date) return '—'
  try { return format(parseISO(date.split('T')[0]), 'dd MMM yyyy') } catch { return date }
}

const ALLOC_STATUS_COLORS: Record<string, string> = {
  ALLOCATED:   'bg-blue-50 text-blue-700',
  LOADED:      'bg-orange-50 text-orange-700',
  IN_TRANSIT:  'bg-purple-50 text-purple-700',
  DELIVERED:   'bg-green-50 text-green-700',
  CANCELLED:   'bg-red-50 text-red-700',
}

// ── assign vehicle dialog ─────────────────────────────────────────────────────
const assignVehicleSchema = z.object({
  vehicleId:            z.coerce.number().min(1, 'Select a vehicle'),
  allocatedWeight:      z.coerce.number().positive('Enter weight'),
  expectedLoadDate:     z.string().min(1, 'Load date is required'),
  expectedDeliveryDate: z.string().min(1, 'Delivery date is required'),
  remarks:              z.string().optional(),
})
type AssignVehicleForm = z.infer<typeof assignVehicleSchema>

function AssignVehicleDialog({ orderId, remainingWeight, open, onClose, unit }: {
  orderId: number; remainingWeight?: number; open: boolean; onClose: () => void; unit: string
}) {
  const qc = useQueryClient()
  const { data: vehiclesRes } = useQuery({ queryKey: ['vehicles'], queryFn: () => vehiclesApi.getAll() })

  const { register, handleSubmit, setValue, watch, formState: { errors }, reset } = useForm<AssignVehicleForm>({
    resolver: zodResolver(assignVehicleSchema) as Resolver<AssignVehicleForm>,
  })
  const watchedVehicleId = watch('vehicleId')

  useEffect(() => {
    if (open) reset({ allocatedWeight: remainingWeight })
  }, [open])

  const mutation = useMutation({
    mutationFn: (data: AssignVehicleForm) => ordersApi.assignVehicle(orderId, data),
    onSuccess: () => {
      toast.success('Vehicle assigned successfully')
      qc.invalidateQueries({ queryKey: ['order', orderId] })
      reset(); onClose()
    },
    onError: (e: unknown) => {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(msg ?? 'Failed to assign vehicle')
    },
  })

  // Show all active vehicles; sort unassigned ones first so they're easy to find
  const activeVehicles = [...(vehiclesRes?.data ?? [])]
    .filter(v => v.isActive)
    .sort((a, b) => (a.isAssigned === b.isAssigned ? 0 : a.isAssigned ? 1 : -1))

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Assign Vehicle</DialogTitle></DialogHeader>
        <form onSubmit={handleSubmit(d => mutation.mutate(d))} className="space-y-4 pt-2">
          <div className="space-y-1.5">
            <Label>Vehicle *</Label>
            <SearchableSelect
              value={watchedVehicleId ? String(watchedVehicleId) : ''}
              onValueChange={v => setValue('vehicleId', Number(v), { shouldValidate: true })}
              options={activeVehicles.map(v => ({
                value: String(v.id),
                label: `${v.registrationNumber}${v.vehicleTypeName ? ` · ${v.vehicleTypeName}` : ''}${v.capacityInTons ? ` · ${v.capacityInTons}T` : ''}${v.isAssigned ? ` (On Trip: ${v.assignedOrderNumber ?? '—'})` : ''}`,
              }))}
              placeholder="Search vehicle…"
            />
            {errors.vehicleId && <p className="text-red-500 text-xs">{errors.vehicleId.message}</p>}
          </div>

          <div className="space-y-1.5">
            <Label>
              Allocated Quantity ({unit}) *
              {remainingWeight !== undefined && (
                <span className="ml-2 text-xs text-gray-400 font-normal">Remaining: {remainingWeight} {unit}</span>
              )}
            </Label>
            <Input type="number" step="0.01" placeholder="25.00" {...register('allocatedWeight')} />
            {errors.allocatedWeight && <p className="text-red-500 text-xs">{errors.allocatedWeight.message}</p>}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Expected Load Date *</Label>
              <Input type="date" {...register('expectedLoadDate')} />
              {errors.expectedLoadDate && <p className="text-red-500 text-xs">{errors.expectedLoadDate.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label>Expected Delivery Date *</Label>
              <Input type="date" {...register('expectedDeliveryDate')} />
              {errors.expectedDeliveryDate && <p className="text-red-500 text-xs">{errors.expectedDeliveryDate.message}</p>}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Remarks</Label>
            <Input placeholder="Optional notes…" {...register('remarks')} />
          </div>

          <div className="flex justify-end gap-3 pt-2 border-t">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={mutation.isPending} className="bg-feros-navy hover:bg-feros-navy/90 text-white">
              {mutation.isPending ? 'Assigning…' : 'Assign Vehicle'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ── assign staff dialog ───────────────────────────────────────────────────────
const assignStaffSchema = z.object({
  userId: z.coerce.number().min(1, 'Select a person'),
})
type AssignStaffForm = z.infer<typeof assignStaffSchema>

function AssignStaffDialog({ orderId, allocation, slotRole, open, onClose }: {
  orderId: number
  allocation: VehicleAllocation
  slotRole: 'DRIVER' | 'CLEANER'
  open: boolean
  onClose: () => void
}) {
  const qc = useQueryClient()
  const { data: staffRes } = useQuery({ queryKey: ['users', { hasAttendanceToday: true }], queryFn: () => staffApi.getUsers({ hasAttendanceToday: true }) })

  const { handleSubmit, formState: { errors }, reset, watch, setValue } = useForm<AssignStaffForm>({
    resolver: zodResolver(assignStaffSchema) as Resolver<AssignStaffForm>,
  })

  const isSwap = slotRole === 'DRIVER' ? !!allocation.currentDriverId : !!allocation.currentCleanerId

  const mutation = useMutation({
    mutationFn: (data: AssignStaffForm) =>
      ordersApi.assignStaff(orderId, {
        vehicleAllocationId: allocation.id,
        userId: data.userId,
        slotRole,
      }),
    onSuccess: () => {
      toast.success(`${slotRole === 'DRIVER' ? 'Driver' : 'Cleaner'} assigned successfully`)
      qc.invalidateQueries({ queryKey: ['order', orderId] })
      qc.invalidateQueries({ queryKey: ['users', { hasAttendanceToday: true }] })
      qc.invalidateQueries({ queryKey: ['vehicles'] })
      reset(); onClose()
    },
    onError: (e: unknown) => {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(msg ?? 'Failed to assign')
    },
  })

  const eligible = (staffRes?.data ?? []).filter(u => {
    if (!u.isActive) return false
    if (u.isAssigned) return false
    return slotRole === 'DRIVER' ? u.role === 'DRIVER' : u.role === 'CLEANER'
  })

  const regNo = allocation.vehicleRegistrationNumber ?? allocation.registrationNumber

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{slotRole === 'DRIVER' ? 'Assign Driver' : 'Assign Cleaner'}</DialogTitle>
          <p className="text-sm text-gray-500 mt-1">
            Vehicle: <span className="font-semibold text-gray-800 font-mono">{regNo}</span>
          </p>
        </DialogHeader>
        <form onSubmit={handleSubmit(d => mutation.mutate(d))} className="space-y-4 pt-2">
          {isSwap && (
            <div className="flex items-start gap-2 p-3 bg-orange-50 border border-orange-200 rounded-lg text-xs text-orange-700">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span>
                This vehicle already has a {slotRole === 'DRIVER' ? 'driver' : 'cleaner'} assigned.
                Selecting a new one will replace them.
              </span>
            </div>
          )}
          <div className="space-y-1.5">
            <Label>{slotRole === 'DRIVER' ? 'Driver' : 'Cleaner'} *</Label>
            <SearchableSelect
              placeholder={`Select ${slotRole === 'DRIVER' ? 'driver' : 'cleaner'}`}
              value={watch('userId') ? String(watch('userId')) : ''}
              onValueChange={v => setValue('userId', Number(v), { shouldValidate: true })}
              options={eligible.map(u => ({ value: String(u.id), label: `${u.name} · ${u.phone}` }))}
            />
            {errors.userId && <p className="text-red-500 text-xs">{errors.userId.message}</p>}
            {eligible.length === 0 && (
              <p className="text-xs text-orange-500">
                No available {slotRole === 'DRIVER' ? 'drivers' : 'cleaners'} found. Only those who have marked attendance today are shown.
              </p>
            )}
          </div>

          <div className="flex justify-end gap-3 pt-2 border-t">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={mutation.isPending} className="bg-feros-navy hover:bg-feros-navy/90 text-white">
              {mutation.isPending ? 'Assigning…' : `${isSwap ? 'Change' : 'Assign'} ${slotRole === 'DRIVER' ? 'Driver' : 'Cleaner'}`}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ── create LR from allocation dialog ──────────────────────────────────────────
const lrFromAllocSchema = z.object({
  lrDate:       z.string().min(1, 'LR date is required'),
  loadedWeight: z.string().optional(),
  remarks:      z.string().optional(),
})
type LrFromAllocForm = z.infer<typeof lrFromAllocSchema>

function CreateLrFromAllocationDialog({
  allocation, orderId, onClose, unit,
}: {
  allocation: VehicleAllocation; orderId: number; onClose: () => void; unit: string
}) {
  const navigate = useNavigate()
  const qc       = useQueryClient()
  const regNo    = allocation.vehicleRegistrationNumber ?? allocation.registrationNumber

  const { register, handleSubmit, formState: { errors } } = useForm<LrFromAllocForm>({
    resolver: zodResolver(lrFromAllocSchema) as Resolver<LrFromAllocForm>,
    defaultValues: {
      lrDate:       new Date().toISOString().split('T')[0],
      loadedWeight: allocation.allocatedWeight != null ? String(allocation.allocatedWeight) : '',
    },
  })

  const mutation = useMutation({
    mutationFn: (data: LrFromAllocForm) => lrsApi.create({
      vehicleAllocationId: allocation.id,
      lrDate:       data.lrDate,
      loadedWeight: data.loadedWeight ? parseFloat(data.loadedWeight) : undefined,
      remarks:      data.remarks || undefined,
    }),
    onSuccess: (res) => {
      toast.success('LR created successfully')
      qc.invalidateQueries({ queryKey: ['order-lrs', orderId] })
      qc.invalidateQueries({ queryKey: ['lrs'] })
      navigate(`/lrs/${res.data.id}`)
    },
    onError: (e: unknown) => {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(msg ?? 'Failed to create LR')
    },
  })

  return (
    <Dialog open onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Create LR</DialogTitle>
          <p className="text-sm text-gray-500 mt-1">
            Vehicle: <span className="font-semibold text-gray-800 font-mono">{regNo}</span>
            <span className="ml-2 text-gray-400">· {allocation.allocatedWeight} {unit} allocated</span>
          </p>
        </DialogHeader>
        <form onSubmit={handleSubmit(d => mutation.mutate(d))} className="space-y-4 pt-2">
          <div className="space-y-1.5">
            <Label>LR Date *</Label>
            <Input type="date" {...register('lrDate')} />
            {errors.lrDate && <p className="text-red-500 text-xs">{errors.lrDate.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label>Loaded Quantity ({unit})</Label>
            <Input
              type="number" step="0.01" min="0"
              {...register('loadedWeight')}
              placeholder="Optional — record now or after loading"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Remarks</Label>
            <Input placeholder="Optional notes…" {...register('remarks')} />
          </div>
          {mutation.isError && <p className="text-sm text-red-600">Failed to create LR. Please try again.</p>}
          <div className="flex justify-end gap-3 pt-2 border-t">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={mutation.isPending} className="bg-feros-navy hover:bg-feros-navy/90 text-white">
              {mutation.isPending ? 'Creating…' : 'Create LR'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ── report breakdown dialog ───────────────────────────────────────────────────
const breakdownSchema = z.object({
  breakdownType:     z.enum(['MECHANICAL','TYRE','ENGINE','ELECTRICAL','ACCIDENT','OTHER'], { error: 'Breakdown type is required' }),
  breakdownDuration: z.enum(['SHORT','LONG'], { error: 'Select SHORT or LONG breakdown' }),
  breakdownDate:     z.string().min(1, 'Date/time is required'),
  location:          z.string().optional(),
  reason:            z.string().min(1, 'Reason is required'),
  notes:             z.string().optional(),
})
type BreakdownForm = z.infer<typeof breakdownSchema>

const BREAKDOWN_TYPES: { value: BreakdownType; label: string }[] = [
  { value: 'MECHANICAL',  label: 'Mechanical' },
  { value: 'TYRE',        label: 'Tyre' },
  { value: 'ENGINE',      label: 'Engine' },
  { value: 'ELECTRICAL',  label: 'Electrical' },
  { value: 'ACCIDENT',    label: 'Accident' },
  { value: 'OTHER',       label: 'Other' },
]

const BREAKDOWN_DURATIONS: { value: BreakdownDuration; label: string; sub: string }[] = [
  { value: 'SHORT', label: 'Short',  sub: 'Minor — back within 1-2 days' },
  { value: 'LONG',  label: 'Long',   sub: 'Major — extended downtime'    },
]

function ReportBreakdownDialog({ orderId, allocationId, vehicleReg, open, onClose }: {
  orderId: number; allocationId: number; vehicleReg: string; open: boolean; onClose: () => void
}) {
  const qc = useQueryClient()
  const { register, handleSubmit, watch, setValue, formState: { errors }, reset } = useForm<BreakdownForm>({
    resolver: zodResolver(breakdownSchema) as Resolver<BreakdownForm>,
    defaultValues: { breakdownDate: new Date().toISOString().slice(0, 16) },
  })
  const selectedDuration = watch('breakdownDuration')

  const mutation = useMutation({
    mutationFn: (data: BreakdownForm) => breakdownsApi.report(orderId, allocationId, {
      ...data,
      breakdownDate: new Date(data.breakdownDate).toISOString(),
    }),
    onSuccess: () => {
      toast.success('Breakdown reported')
      qc.invalidateQueries({ queryKey: ['order', orderId] })
      qc.invalidateQueries({ queryKey: ['breakdown', allocationId] })
      reset(); onClose()
    },
    onError: (e: unknown) => {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(msg ?? 'Failed to report breakdown')
    },
  })

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-orange-600">
            <AlertTriangle size={18} /> Report Breakdown
          </DialogTitle>
          <p className="text-sm text-gray-500 mt-1">
            Vehicle: <span className="font-semibold font-mono text-gray-800">{vehicleReg}</span>
          </p>
        </DialogHeader>
        <form onSubmit={handleSubmit(d => mutation.mutate(d))} className="space-y-4 pt-2">
          {/* Duration — SHORT / LONG */}
          <div className="space-y-1.5">
            <Label>Breakdown Duration *</Label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {BREAKDOWN_DURATIONS.map(d => (
                <button
                  key={d.value}
                  type="button"
                  onClick={() => setValue('breakdownDuration', d.value, { shouldValidate: true })}
                  className={`flex flex-col items-start p-3 rounded-lg border-2 text-left transition-colors ${
                    selectedDuration === d.value
                      ? d.value === 'SHORT'
                        ? 'border-amber-500 bg-amber-50'
                        : 'border-red-500 bg-red-50'
                      : 'border-gray-200 hover:border-gray-300'
                  }`}
                >
                  <span className={`text-sm font-semibold ${selectedDuration === d.value ? (d.value === 'SHORT' ? 'text-amber-700' : 'text-red-700') : 'text-gray-700'}`}>
                    {d.label}
                  </span>
                  <span className="text-xs text-gray-500 mt-0.5">{d.sub}</span>
                </button>
              ))}
            </div>
            {errors.breakdownDuration && <p className="text-red-500 text-xs">{errors.breakdownDuration.message}</p>}
          </div>

          {/* Cause type */}
          <div className="space-y-1.5">
            <Label>Breakdown Type *</Label>
            <select {...register('breakdownType')} className="w-full h-10 px-3 rounded-md border border-input bg-background text-sm">
              <option value="">Select type</option>
              {BREAKDOWN_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
            {errors.breakdownType && <p className="text-red-500 text-xs">{errors.breakdownType.message}</p>}
          </div>

          {/* Reason — required */}
          <div className="space-y-1.5">
            <Label>Reason *</Label>
            <Input placeholder="What happened? (required)" {...register('reason')} />
            {errors.reason && <p className="text-red-500 text-xs">{errors.reason.message}</p>}
          </div>

          <div className="space-y-1.5">
            <Label>Date & Time *</Label>
            <Input type="datetime-local" {...register('breakdownDate')} />
            {errors.breakdownDate && <p className="text-red-500 text-xs">{errors.breakdownDate.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label>Location</Label>
            <Input placeholder="e.g. Nashik Highway, km 145" {...register('location')} />
          </div>
          <div className="space-y-1.5">
            <Label>Notes</Label>
            <Input placeholder="Additional notes…" {...register('notes')} />
          </div>
          <div className="flex justify-end gap-3 pt-2 border-t">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={mutation.isPending} className="bg-orange-600 hover:bg-orange-700 text-white">
              {mutation.isPending ? 'Reporting…' : 'Report Breakdown'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ── replace vehicle dialog ────────────────────────────────────────────────────
const replaceSchema = z.object({
  replacementVehicleId: z.coerce.number().min(1, 'Select a vehicle'),
  expectedDeliveryDate: z.string().optional(),
  selectedDriverId:     z.number().optional(),
  selectedCleanerId:    z.number().optional(),
  notes:                z.string().optional(),
})
type ReplaceForm = z.infer<typeof replaceSchema>

function ReplaceVehicleDialog({ orderId, breakdown, allocation, open, onClose }: {
  orderId: number
  breakdown: Breakdown
  allocation: VehicleAllocation
  open: boolean
  onClose: () => void
}) {
  const qc = useQueryClient()
  const [v2Staff, setV2Staff] = useState<VehicleCurrentStaff | null>(null)
  const [staffLoading, setStaffLoading] = useState(false)

  const { data: vehiclesRes } = useQuery({ queryKey: ['vehicles'], queryFn: () => vehiclesApi.getAll() })

  const { register, handleSubmit, formState: { errors }, reset, watch, setValue } = useForm<ReplaceForm>({
    resolver: zodResolver(replaceSchema) as Resolver<ReplaceForm>,
  })

  const selectedVehicleId = watch('replacementVehicleId')
  const selectedDriverId  = watch('selectedDriverId')
  const selectedCleanerId = watch('selectedCleanerId')

  // Fetch V2's staff whenever the selected vehicle changes
  useEffect(() => {
    if (!selectedVehicleId) { setV2Staff(null); return }
    setStaffLoading(true)
    setV2Staff(null)
    setValue('selectedDriverId', undefined)
    setValue('selectedCleanerId', undefined)
    breakdownsApi.getVehicleCurrentStaff(selectedVehicleId)
      .then(res => setV2Staff(res.data ?? null))
      .catch(() => setV2Staff(null))
      .finally(() => setStaffLoading(false))
  }, [selectedVehicleId])

  const hasV2Staff = !!(v2Staff?.driver || v2Staff?.cleaner)

  // All staff available for selection: current trip's D1+C1 + V2's D2+C2
  const driverOptions = [
    allocation.currentDriverId ? { id: allocation.currentDriverId, name: allocation.currentDriverName ?? 'Current Driver', hasAttendance: true, tag: 'Current' } : null,
    v2Staff?.driver            ? { id: v2Staff.driver.id,          name: v2Staff.driver.name,                               hasAttendance: v2Staff.driver.hasAttendanceToday, tag: "V2's Driver" } : null,
  ].filter(Boolean) as { id: number; name: string; hasAttendance: boolean; tag: string }[]

  const cleanerOptions = [
    allocation.currentCleanerId ? { id: allocation.currentCleanerId, name: allocation.currentCleanerName ?? 'Current Cleaner', hasAttendance: true, tag: 'Current' } : null,
    v2Staff?.cleaner             ? { id: v2Staff.cleaner.id,           name: v2Staff.cleaner.name,                                hasAttendance: v2Staff.cleaner.hasAttendanceToday, tag: "V2's Cleaner" } : null,
  ].filter(Boolean) as { id: number; name: string; hasAttendance: boolean; tag: string }[]

  const selectedV2 = (vehiclesRes?.data ?? []).find(v => v.id === selectedVehicleId)

  const mutation = useMutation({
    mutationFn: (data: ReplaceForm) => breakdownsApi.replace(orderId, breakdown.id, {
      replacementVehicleId: data.replacementVehicleId,
      expectedDeliveryDate: data.expectedDeliveryDate || undefined,
      selectedDriverId:     data.selectedDriverId,
      selectedCleanerId:    data.selectedCleanerId,
      notes:                data.notes,
    }),
    onSuccess: () => {
      toast.success('Replacement vehicle assigned — LR transferred')
      qc.invalidateQueries({ queryKey: ['order', orderId] })
      qc.invalidateQueries({ queryKey: ['breakdown', breakdown.vehicleAllocationId] })
      reset(); setV2Staff(null); onClose()
    },
    onError: (e: unknown) => {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(msg ?? 'Failed to assign replacement vehicle')
    },
  })

  const availableVehicles = (vehiclesRes?.data ?? []).filter(
    v => v.isActive && v.currentStatusType === 'AVAILABLE' && v.id !== breakdown.vehicleId
  )

  return (
    <Dialog open={open} onOpenChange={v => { if (!v) { reset(); setV2Staff(null); onClose() } }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Truck size={18} /> Assign Replacement Vehicle
          </DialogTitle>
          <p className="text-sm text-gray-500 mt-1">
            Broken vehicle: <span className="font-semibold font-mono text-red-600">{breakdown.vehicleRegistrationNumber}</span>
            <span className="ml-2 text-gray-400">· Same LR continues with goods</span>
          </p>
        </DialogHeader>
        <form onSubmit={handleSubmit(d => mutation.mutate(d))} className="space-y-4 pt-2">

          {/* Vehicle picker */}
          <div className="space-y-1.5">
            <Label>Replacement Vehicle *</Label>
            <SearchableSelect
              placeholder="Select available vehicle"
              value={selectedVehicleId ? String(selectedVehicleId) : ''}
              onValueChange={v => setValue('replacementVehicleId', Number(v), { shouldValidate: true })}
              options={availableVehicles.map(v => ({
                value: String(v.id),
                label: `${v.registrationNumber}${v.vehicleTypeName ? ` · ${v.vehicleTypeName}` : ''}${v.capacityInTons ? ` · ${v.capacityInTons}T` : ''}`,
              }))}
            />
            {errors.replacementVehicleId && <p className="text-red-500 text-xs">{errors.replacementVehicleId.message}</p>}
          </div>

          {/* V2 odometer display */}
          {selectedV2 && (
            <div className="flex items-center gap-2 px-3 py-2 bg-blue-50 border border-blue-100 rounded-lg text-sm">
              <span className="text-blue-600 font-medium">New trip start odometer:</span>
              <span className="font-mono font-semibold text-blue-800">
                {selectedV2.currentOdometerReading != null ? `${selectedV2.currentOdometerReading.toLocaleString()} km` : '—'}
              </span>
            </div>
          )}

          {/* Staff selection — only shown when V2 has known staff */}
          {selectedVehicleId && !staffLoading && hasV2Staff && (
            <div className="space-y-3 border rounded-lg p-3 bg-gray-50">
              <p className="text-sm font-medium text-gray-700">Select staff for trip continuation</p>

              {/* Driver */}
              {driverOptions.length > 0 && (
                <div className="space-y-1.5">
                  <Label className="text-xs text-gray-500">Driver *</Label>
                  <div className="space-y-1.5">
                    {driverOptions.map(opt => (
                      <label key={opt.id} className={cn(
                        'flex items-center gap-3 p-2.5 rounded-lg border cursor-pointer transition-colors',
                        selectedDriverId === opt.id ? 'border-feros-navy bg-feros-navy/5' : 'border-gray-200 hover:border-gray-300 bg-white'
                      )}>
                        <input
                          type="radio"
                          name="driver"
                          className="accent-feros-navy"
                          checked={selectedDriverId === opt.id}
                          onChange={() => setValue('selectedDriverId', opt.id)}
                        />
                        <div className="flex-1 min-w-0">
                          <span className="text-sm font-medium">{opt.name}</span>
                          <span className="ml-2 text-xs text-gray-400">{opt.tag}</span>
                        </div>
                        {!opt.hasAttendance && (
                          <span className="text-xs text-amber-600 font-medium shrink-0">⚠ No attendance</span>
                        )}
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* Cleaner */}
              {cleanerOptions.length > 0 && (
                <div className="space-y-1.5">
                  <Label className="text-xs text-gray-500">Cleaner</Label>
                  <div className="space-y-1.5">
                    {cleanerOptions.map(opt => (
                      <label key={opt.id} className={cn(
                        'flex items-center gap-3 p-2.5 rounded-lg border cursor-pointer transition-colors',
                        selectedCleanerId === opt.id ? 'border-feros-navy bg-feros-navy/5' : 'border-gray-200 hover:border-gray-300 bg-white'
                      )}>
                        <input
                          type="radio"
                          name="cleaner"
                          className="accent-feros-navy"
                          checked={selectedCleanerId === opt.id}
                          onChange={() => setValue('selectedCleanerId', opt.id)}
                        />
                        <div className="flex-1 min-w-0">
                          <span className="text-sm font-medium">{opt.name}</span>
                          <span className="ml-2 text-xs text-gray-400">{opt.tag}</span>
                        </div>
                        {!opt.hasAttendance && (
                          <span className="text-xs text-amber-600 font-medium shrink-0">⚠ No attendance</span>
                        )}
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Auto-move note when V2 has no staff */}
          {selectedVehicleId && !staffLoading && !hasV2Staff && (
            <p className="text-xs text-gray-500 bg-gray-50 border rounded-lg px-3 py-2">
              Current driver & cleaner will automatically continue with the replacement vehicle.
            </p>
          )}

          {staffLoading && (
            <p className="text-xs text-gray-400">Checking vehicle staff…</p>
          )}

          <div className="space-y-1.5">
            <Label>Revised Delivery Date</Label>
            <Input type="date" {...register('expectedDeliveryDate')} />
          </div>

          <div className="space-y-1.5">
            <Label>Notes</Label>
            <Input placeholder="Reason for replacement…" {...register('notes')} />
          </div>

          <div className="flex justify-end gap-3 pt-2 border-t">
            <Button type="button" variant="outline" onClick={() => { reset(); setV2Staff(null); onClose() }}>Cancel</Button>
            <Button type="submit" disabled={mutation.isPending} className="bg-feros-navy hover:bg-feros-navy/90 text-white">
              {mutation.isPending ? 'Assigning…' : 'Assign Replacement'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ── breakdown banner (shown on vehicle card when breakdown exists) ─────────────
function BreakdownBanner({ orderId, breakdown, onReplace, onResolve, onCancel }: {
  orderId: number
  breakdown: Breakdown
  onReplace: () => void
  onResolve: () => void
  onCancel:  () => void
}) {
  const qc = useQueryClient()
  const isActive = breakdown.status === 'REPORTED' || breakdown.status === 'IN_REPAIR'
  const [dlg, setDlg] = useState<{ title: string; desc: string; onOk: () => void } | null>(null)

  const resolveMutation = useMutation({
    mutationFn: () => breakdownsApi.resolve(orderId, breakdown.id),
    onSuccess: () => {
      toast.success('Breakdown resolved — trip continues')
      qc.invalidateQueries({ queryKey: ['order', orderId] })
      qc.invalidateQueries({ queryKey: ['breakdown', breakdown.vehicleAllocationId] })
      onResolve()
    },
    onError: (e: unknown) => {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(msg ?? 'Failed to resolve breakdown')
    },
  })

  const cancelMutation = useMutation({
    mutationFn: () => breakdownsApi.cancel(orderId, breakdown.id),
    onSuccess: () => {
      toast.success('Breakdown report cancelled')
      qc.invalidateQueries({ queryKey: ['order', orderId] })
      qc.invalidateQueries({ queryKey: ['breakdown', breakdown.vehicleAllocationId] })
      onCancel()
    },
    onError: (e: unknown) => {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(msg ?? 'Failed to cancel breakdown report')
    },
  })

  if (breakdown.status === 'VEHICLE_REPLACED') {
    return (
      <div className="mx-4 mb-3 px-3 py-2.5 rounded-lg bg-gray-100 border border-gray-200 flex items-center gap-2 text-xs text-gray-500">
        <AlertTriangle size={13} className="text-gray-400 shrink-0" />
        <span>Breakdown — goods transferred to <span className="font-semibold font-mono text-gray-700">{breakdown.replacementVehicleRegistrationNumber}</span></span>
      </div>
    )
  }

  if (breakdown.status === 'RESOLVED') {
    return (
      <div className="mx-4 mb-3 px-3 py-2.5 rounded-lg bg-green-50 border border-green-200 flex items-center gap-2 text-xs text-green-700">
        <CheckCircle size={13} className="shrink-0" />
        <span>Breakdown resolved — trip continues</span>
      </div>
    )
  }

  return (
    <div className="mx-4 mb-3 rounded-lg bg-orange-50 border border-orange-200 px-3 py-2.5">
      <div className="flex items-start gap-2">
        <AlertTriangle size={14} className="text-orange-500 mt-0.5 shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-xs font-semibold text-orange-700">
            Breakdown Reported · {breakdown.breakdownType.charAt(0) + breakdown.breakdownType.slice(1).toLowerCase()}
          </p>
          {breakdown.location && (
            <p className="text-xs text-orange-600 mt-0.5">{breakdown.location}</p>
          )}
          {breakdown.reason && (
            <p className="text-xs text-gray-500 mt-0.5">{breakdown.reason}</p>
          )}
        </div>
      </div>
      {isActive && (
        <div className="flex items-center gap-2 mt-2.5 flex-wrap">
          <button
            onClick={onReplace}
            className="flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg bg-feros-navy text-white hover:bg-feros-navy/90 transition-colors"
          >
            <Truck size={11} /> Assign Replacement
          </button>
          <button
            onClick={() => setDlg({ title: 'Resolve Breakdown', desc: 'Mark breakdown as resolved? Trip will continue with the same vehicle.', onOk: () => resolveMutation.mutate() })}
            disabled={resolveMutation.isPending}
            className="flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg border text-green-700 border-green-300 hover:bg-green-50 transition-colors disabled:opacity-50"
          >
            <WrenchIcon size={11} /> Repaired — Continue Trip
          </button>
          {breakdown.status === 'REPORTED' && (
            <button
              onClick={() => setDlg({ title: 'Cancel Breakdown Report', desc: 'Cancel this breakdown report? Use only for false alarms.', onOk: () => cancelMutation.mutate() })}
              disabled={cancelMutation.isPending}
              className="flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg border text-gray-500 border-gray-200 hover:bg-gray-50 transition-colors disabled:opacity-50"
            >
              <X size={11} /> False Alarm
            </button>
          )}
        </div>
      )}
      <ConfirmDialog
        open={!!dlg}
        title={dlg?.title ?? ''}
        description={dlg?.desc ?? ''}
        confirmLabel="Confirm"
        variant="default"
        onConfirm={() => { dlg?.onOk(); setDlg(null) }}
        onCancel={() => setDlg(null)}
      />
    </div>
  )
}

// ── vehicle allocation card ───────────────────────────────────────────────────
function VehicleAllocationCard({
  allocation, orderId, canAssign, existingLrId, existingLrInvoiced, existingLrInvoiceNumber, unit,
}: {
  allocation: VehicleAllocation; orderId: number; canAssign: boolean; existingLrId?: number
  existingLrInvoiced?: boolean; existingLrInvoiceNumber?: string; unit: string
}) {
  const navigate  = useNavigate()
  const qc        = useQueryClient()
  const [expanded, setExpanded]         = useState(true)
  const [slotDialog, setSlotDialog]     = useState<'DRIVER' | 'CLEANER' | null>(null)
  const [lrDialog, setLrDialog]         = useState(false)
  const [breakdownDialog, setBreakdownDialog] = useState(false)
  const [replaceDialog, setReplaceDialog]     = useState(false)
  const [dlg, setDlg]                         = useState<{ title: string; desc: string; onOk: () => void } | null>(null)

  const { data: breakdownRes } = useQuery({
    queryKey: ['breakdown', allocation.id],
    queryFn:  () => breakdownsApi.get(orderId, allocation.id),
    enabled:  allocation.allocationStatus === 'IN_TRANSIT' || allocation.allocationStatus === 'BREAKDOWN',
    retry: false,
  })
  const breakdown = breakdownRes?.data ?? null

  const unassignMutation = useMutation({
    mutationFn: () => ordersApi.unassignVehicle(orderId, allocation.id),
    onSuccess: () => {
      toast.success('Vehicle unassigned')
      qc.invalidateQueries({ queryKey: ['order', orderId] })
    },
    onError: (e: unknown) => {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(msg ?? 'Failed to unassign vehicle')
    },
  })

  const unassignDriverMutation = useMutation({
    mutationFn: () => {
      const allocationId = (allocation.staffHistory ?? []).find(sa => sa.roleName === 'DRIVER' && sa.allocationStatus !== 'CANCELLED')?.id
      if (!allocationId) throw new Error('No active driver allocation found')
      return ordersApi.unassignStaff(orderId, allocationId)
    },
    onSuccess: () => {
      toast.success('Driver unassigned')
      qc.invalidateQueries({ queryKey: ['order', orderId] })
      qc.invalidateQueries({ queryKey: ['vehicles'] })
      qc.invalidateQueries({ queryKey: ['users'] })
    },
    onError: (e: unknown) => {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(msg ?? 'Failed to unassign driver')
    },
  })

  const unassignCleanerMutation = useMutation({
    mutationFn: () => {
      const allocationId = (allocation.staffHistory ?? []).find(sa => sa.roleName === 'CLEANER' && sa.allocationStatus !== 'CANCELLED')?.id
      if (!allocationId) throw new Error('No active cleaner allocation found')
      return ordersApi.unassignStaff(orderId, allocationId)
    },
    onSuccess: () => {
      toast.success('Cleaner unassigned')
      qc.invalidateQueries({ queryKey: ['order', orderId] })
      qc.invalidateQueries({ queryKey: ['vehicles'] })
      qc.invalidateQueries({ queryKey: ['users'] })
    },
    onError: (e: unknown) => {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(msg ?? 'Failed to unassign cleaner')
    },
  })

  const isAllocClosed      = ['DELIVERED', 'CANCELLED'].includes(allocation.allocationStatus)
  const canEditStaff       = canAssign && !isAllocClosed
  const canUnassign        = canAssign && allocation.allocationStatus === 'ALLOCATED' && !existingLrId
  const canReportBreakdown = canAssign && allocation.allocationStatus === 'IN_TRANSIT' && !breakdown

  const regNo     = allocation.vehicleRegistrationNumber ?? allocation.registrationNumber
  const statusCls = ALLOC_STATUS_COLORS[allocation.allocationStatus] ?? 'bg-gray-50 text-gray-600'

  const driverHistory  = (allocation.staffHistory ?? []).filter(sa => sa.roleName === 'DRIVER')
  const cleanerHistory = (allocation.staffHistory ?? []).filter(sa => sa.roleName === 'CLEANER')

  return (
    <div className="border border-gray-100 rounded-xl overflow-hidden">
      {/* Vehicle header row */}
      <div className="flex items-center gap-3 px-4 py-3.5 bg-gray-50">
        <div className="w-9 h-9 rounded-lg bg-feros-navy/10 flex items-center justify-center shrink-0">
          <Truck size={16} className="text-feros-navy" />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-bold text-gray-900 font-mono">{regNo}</span>
            {allocation.vehicleTypeName && (
              <span className="text-xs text-gray-500">{allocation.vehicleTypeName}</span>
            )}
            <span className={cn('text-xs font-medium px-2 py-0.5 rounded-full', statusCls)}>
              {allocation.allocationStatus}
            </span>
          </div>
          <div className="flex items-center gap-3 mt-0.5 text-xs text-gray-500">
            <span><Scale size={10} className="inline mr-0.5" />{allocation.allocatedWeight} {unit} allocated</span>
            {allocation.expectedLoadDate      && <span>Load: {fmt(allocation.expectedLoadDate)}</span>}
            {allocation.expectedDeliveryDate  && <span>Del: {fmt(allocation.expectedDeliveryDate)}</span>}
          </div>
        </div>

        {/* LR button + invoice badge */}
        {existingLrId ? (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => navigate(`/lrs/${existingLrId}`)}
              className="flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg border text-green-700 border-green-200 hover:bg-green-50 transition-colors"
            >
              <ExternalLink size={11} /> View LR
            </button>
            {existingLrInvoiced ? (
              <span className="flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                <FileText size={10} /> {existingLrInvoiceNumber ?? 'Invoiced'}
              </span>
            ) : allocation.allocationStatus === 'DELIVERED' ? (
              <span className="text-xs font-medium px-2 py-1 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap">
                Not Invoiced
              </span>
            ) : null}
          </div>
        ) : canAssign ? (
          <button
            onClick={() => setLrDialog(true)}
            className="flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg border text-blue-700 border-blue-200 hover:bg-blue-50 transition-colors shrink-0"
          >
            <FileText size={11} /> Create LR
          </button>
        ) : null}

        {/* Breakdown button */}
        {canReportBreakdown && (
          <button
            onClick={() => setBreakdownDialog(true)}
            className="flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg border text-orange-600 border-orange-200 hover:bg-orange-50 transition-colors shrink-0"
          >
            <AlertTriangle size={11} /> Breakdown
          </button>
        )}

        {/* Unassign button */}
        {canUnassign && (
          <button
            onClick={() => setDlg({ title: 'Unassign Vehicle', desc: `Unassign ${regNo} from this order?`, onOk: () => unassignMutation.mutate() })}
            disabled={unassignMutation.isPending}
            className="flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg border text-red-600 border-red-200 hover:bg-red-50 transition-colors shrink-0 disabled:opacity-50"
          >
            <X size={11} /> Unassign
          </button>
        )}

        <button
          onClick={() => setExpanded(e => !e)}
          className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
        >
          {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
      </div>

      {/* Breakdown banner */}
      {breakdown && (
        <BreakdownBanner
          orderId={orderId}
          breakdown={breakdown}
          onReplace={() => setReplaceDialog(true)}
          onResolve={() => {}}
          onCancel={() => {}}
        />
      )}

      {/* Driver + Cleaner slots */}
      {expanded && (
        <div className="divide-y divide-gray-50">
          <StaffHistorySlot
            label="Driver"
            history={driverHistory}
            canAssign={canEditStaff}
            onAssign={() => setSlotDialog('DRIVER')}
            onUnassign={canEditStaff ? () => unassignDriverMutation.mutate() : undefined}
          />
          <StaffHistorySlot
            label="Cleaner"
            history={cleanerHistory}
            canAssign={canEditStaff}
            onAssign={() => setSlotDialog('CLEANER')}
            onUnassign={canEditStaff ? () => unassignCleanerMutation.mutate() : undefined}
          />
        </div>
      )}

      {slotDialog && (
        <AssignStaffDialog
          orderId={orderId}
          allocation={allocation}
          slotRole={slotDialog}
          open={!!slotDialog}
          onClose={() => setSlotDialog(null)}
        />
      )}
      {lrDialog && (
        <CreateLrFromAllocationDialog
          allocation={allocation}
          orderId={orderId}
          onClose={() => setLrDialog(false)}
          unit={unit}
        />
      )}
      {breakdownDialog && (
        <ReportBreakdownDialog
          orderId={orderId}
          allocationId={allocation.id}
          vehicleReg={regNo ?? ''}
          open={breakdownDialog}
          onClose={() => setBreakdownDialog(false)}
        />
      )}
      {replaceDialog && breakdown && (
        <ReplaceVehicleDialog
          orderId={orderId}
          breakdown={breakdown}
          allocation={allocation}
          open={replaceDialog}
          onClose={() => setReplaceDialog(false)}
        />
      )}
      <ConfirmDialog
        open={!!dlg}
        title={dlg?.title ?? ''}
        description={dlg?.desc ?? ''}
        confirmLabel="Unassign"
        onConfirm={() => { dlg?.onOk(); setDlg(null) }}
        onCancel={() => setDlg(null)}
      />
    </div>
  )
}

// ── staff slot row ────────────────────────────────────────────────────────────
function StaffHistorySlot({ label, history, canAssign, onAssign, onUnassign }: {
  label: string
  history: StaffAllocation[]
  canAssign: boolean
  onAssign: () => void
  onUnassign?: () => void
}) {
  const [dlg, setDlg] = useState<{ title: string; desc: string; onOk: () => void } | null>(null)
  const [showHistory, setShowHistory] = useState(false)
  // Most recent = current; everything else = replaced history
  const current  = history.find(sa => sa.allocationStatus !== 'CANCELLED') ?? null
  const replaced = history.filter(sa => sa.allocationStatus === 'CANCELLED')

  return (
    <div className="px-4 py-3">
      <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">{label}</p>

      {/* Current assignment row */}
      <div className="flex items-center gap-3">
        <div className={cn('w-7 h-7 rounded-full flex items-center justify-center shrink-0',
          current ? 'bg-blue-50' : 'bg-gray-100')}>
          <User size={13} className={current ? 'text-feros-navy' : 'text-gray-400'} />
        </div>
        <div className="flex-1 min-w-0">
          {current ? (
            <>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-medium text-gray-800">{current.userName}</span>
                <span className="text-xs px-1.5 py-0.5 rounded-full bg-green-50 text-green-700 border border-green-200 font-medium">Current</span>
              </div>
              {current.userPhone && <p className="text-xs text-gray-400">{current.userPhone}</p>}
            </>
          ) : (
            <p className="text-sm text-gray-400 italic">Not assigned</p>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {current && canAssign && onUnassign && (
            <button
              onClick={() => setDlg({ title: `Unassign ${label}`, desc: `Unassign ${current.userName} from this vehicle?`, onOk: onUnassign })}
              className="flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg border text-red-600 border-red-200 hover:bg-red-50 transition-colors"
            >
              <X size={11} /> Unassign
            </button>
          )}
          {canAssign && (
            <button
              onClick={onAssign}
              className={cn(
                'flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg border transition-colors',
                current ? 'text-orange-600 border-orange-200 hover:bg-orange-50' : 'text-feros-navy border-blue-200 hover:bg-blue-50'
              )}
            >
              {current ? <RefreshCw size={11} /> : <Plus size={11} />}
              {current ? 'Change' : 'Assign'}
            </button>
          )}
        </div>
      </div>

      {/* History — collapsible */}
      {replaced.length > 0 && (
        <div className="mt-2 border-t border-gray-100 pt-2">
          <button
            onClick={() => setShowHistory(v => !v)}
            className="flex items-center gap-1 text-xs text-gray-400 hover:text-gray-600 transition-colors mb-1.5"
          >
            <ChevronDown size={12} className={cn('transition-transform', showHistory && 'rotate-180')} />
            {showHistory ? 'Hide history' : `History (${replaced.length})`}
          </button>
          {showHistory && (
            <div className="space-y-1.5">
              {replaced.map((sa, i) => {
                const isRemoved = !current && i === 0
                const badge = isRemoved
                  ? { label: 'Removed', cls: 'bg-red-50 text-red-600 border-red-200' }
                  : { label: 'Replaced', cls: 'bg-amber-50 text-amber-700 border-amber-200' }
                return (
                  <div key={sa.id} className="flex items-center gap-3">
                    <div className="w-7 h-7 rounded-full bg-gray-100 flex items-center justify-center shrink-0">
                      <User size={13} className="text-gray-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm text-gray-500">{sa.userName}</span>
                        <span className={`text-xs px-1.5 py-0.5 rounded-full border font-medium ${badge.cls}`}>{badge.label}</span>
                      </div>
                      {sa.updatedAt && <p className="text-xs text-gray-400">{format(parseISO(sa.updatedAt), 'dd MMM yyyy, hh:mm a')}</p>}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={!!dlg}
        title={dlg?.title ?? ''}
        description={dlg?.desc ?? ''}
        confirmLabel="Unassign"
        onConfirm={() => { dlg?.onOk(); setDlg(null) }}
        onCancel={() => setDlg(null)}
      />
    </div>
  )
}

// ── main page ─────────────────────────────────────────────────────────────────
export function OrderDetailPage() {
  const { orderId } = useParams<{ orderId: string }>()
  const navigate    = useNavigate()
  const qc          = useQueryClient()

  const [assignVehicleOpen, setAssignVehicleOpen]   = useState(false)
  const [editOpen, setEditOpen]                     = useState(false)
  const [settlementOpen, setSettlementOpen]         = useState(false)
  const [dlg, setDlg]                               = useState<{ title: string; desc: string; onOk: () => void; confirmLabel?: string } | null>(null)

  const { data: res, isLoading } = useQuery({
    queryKey: ['order', Number(orderId)],
    queryFn:  () => ordersApi.getById(Number(orderId)),
    enabled:  !!orderId,
    refetchOnMount: 'always',
  })

  const { data: orderLrs = [] } = useQuery({
    queryKey: ['order-lrs', Number(orderId)],
    queryFn:  () => lrsApi.getByOrder(Number(orderId)).then(r => r.data),
    enabled:  !!orderId,
  })

  // Shares cache with the settlement drawer (same queryKey)
  const { data: settlementRes } = useQuery({
    queryKey: ['order-settlement', Number(orderId)],
    queryFn:  () => ordersApi.getSettlement(Number(orderId)),
    enabled:  !!orderId,
  })
  const settlement = settlementRes?.data

  const cancelMutation = useMutation({
    mutationFn: () => ordersApi.cancel(Number(orderId)),
    onSuccess: () => {
      toast.success('Order cancelled')
      qc.invalidateQueries({ queryKey: ['order', Number(orderId)] })
      qc.invalidateQueries({ queryKey: ['orders'] })
    },
    onError: () => toast.error('Failed to cancel order'),
  })

  const order = res?.data

  const role         = useAuthStore(s => s.role)
  const saSession    = useAuthStore(s => s.saSession)
  const isSuperAdmin = role === 'SUPER_ADMIN' || role === 'ADMIN' || saSession !== null
  const companyName  = useAuthStore(s => s.companyName) ?? ''
  const isSupervisor = role === 'SUPERVISOR'
  const [pdfLoading, setPdfLoading] = useState(false)
  const [shortCloseOpen, setShortCloseOpen] = useState(false)
  const [scReason, setScReason] = useState<OrderShortCloseReason>('CLIENT_CLOSED_BALANCE')
  const [scNote, setScNote] = useState('')

  const shortCloseMutation = useMutation({
    mutationFn: () => ordersApi.shortClose(Number(orderId), { reason: scReason, note: scNote || undefined }),
    onSuccess: () => {
      toast.success('Order short-closed')
      setShortCloseOpen(false); setScNote('')
      qc.invalidateQueries({ queryKey: ['order', Number(orderId)] })
      qc.invalidateQueries({ queryKey: ['orders'] })
    },
    onError: (e: unknown) => toast.error((e as any)?.response?.data?.message ?? 'Failed to short-close'),
  })

  async function handlePdf() {
    if (!order) return
    setPdfLoading(true)
    try { await openOrderPdf(order, companyName) }
    catch { toast.error('Failed to generate PDF') }
    finally { setPdfLoading(false) }
  }

  const forceDeliverMutation = useMutation({
    mutationFn: () => apiClient.patch(`/orders/${order?.id}/force-deliver`, null),
    onSuccess: () => { toast.success('Order marked as delivered'); qc.invalidateQueries({ queryKey: ['order', orderId] }) },
    onError: (e: unknown) => { const msg = (e as any)?.response?.data?.message ?? 'Failed'; toast.error(msg) },
  })

  if (isLoading) return <div className="p-12 text-center text-gray-400"><Spinner /></div>
  if (!order)    return <div className="p-12 text-center text-gray-500">Order not found.</div>

  const canForceDeliver = ['ADMIN', 'SUPER_ADMIN', 'SUPERVISOR'].includes(role ?? '')
    && ['IN_TRANSIT', 'PARTIALLY_DELIVERED'].includes(order.orderStatus)

  const delivered = Number(order.totalWeightFulfilled ?? 0)
  const booked    = Number(order.totalWeight ?? 0)
  const canShortClose = ['SUPER_ADMIN', 'ADMIN', 'OFFICE_STAFF'].includes(role ?? '')
    && !['CANCELLED', 'COMPLETED'].includes(order.orderStatus)
    && delivered > 0 && delivered < booked

  const canAssign   = !['DELIVERED', 'CANCELLED', 'COMPLETED'].includes(order.orderStatus)
  const canCancel        = !isSupervisor && ['PENDING', 'PARTIALLY_ASSIGNED'].includes(order.orderStatus)
  const hasBreakdown     = (order.vehicleAllocations ?? []).some(a => a.allocationStatus === 'IN_TRANSIT')
  const canManageSettlement = ['SUPER_ADMIN', 'ADMIN', 'OFFICE_STAFF'].includes(role ?? '') || saSession !== null
  const allocations = order.vehicleAllocations ?? []
  const unit = order.unitName ?? 'T'
  const totalAssigned = allocations.reduce((s, a) => s + Number(a.allocatedWeight), 0)
  const remaining   = Number(order.totalWeight) - totalAssigned

  return (
    <div className="space-y-5">

      {/* ── Banner ── */}
      <div className="relative bg-gradient-to-br from-feros-navy via-feros-navy to-blue-900 rounded-xl overflow-hidden">
        <div className="absolute right-0 top-0 bottom-0 w-64 opacity-5 flex items-center justify-end pr-6 pointer-events-none">
          <ClipboardList size={180} />
        </div>
        <div className="relative px-6 py-6">
          <div className="flex items-start justify-between gap-4">
            <button
              onClick={() => navigate('/orders')}
              className="flex items-center gap-1.5 text-blue-300 hover:text-white text-sm transition-colors mt-0.5"
            >
              <ArrowLeft size={15} /> Orders
            </button>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={handlePdf}
                disabled={pdfLoading}
                className="w-9 h-9 flex items-center justify-center bg-white/10 hover:bg-white/20 text-white border border-white/30 rounded-lg transition-colors disabled:opacity-50"
                title={pdfLoading ? 'Generating…' : 'Download Order Copy'}
              >
                <FileText className="h-4 w-4" />
              </button>
              {canForceDeliver && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setDlg({ title: 'Mark Order Delivered', desc: 'All existing LRs must be delivered. Mark this order as delivered?', onOk: () => forceDeliverMutation.mutate(), confirmLabel: 'Yes, Deliver' })}
                  className="text-green-300 border-green-400/40 hover:bg-green-500/20 bg-transparent gap-1.5"
                >
                  <CheckCircle size={14} /> Mark Delivered
                </Button>
              )}
              {canCancel && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                const desc = hasBreakdown
                  ? `Warning: This order has vehicles currently in transit. Cancel order ${order.orderNumber} anyway?`
                  : `Cancel order ${order.orderNumber}? This cannot be undone.`
                setDlg({ title: 'Cancel Order', desc, onOk: () => cancelMutation.mutate(), confirmLabel: 'Yes, Cancel' })
              }}
                  className="text-red-300 border-red-400/40 hover:bg-red-500/20 bg-transparent gap-1.5"
                >
                  <X size={14} /> Cancel
                </Button>
              )}
              {canShortClose && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShortCloseOpen(true)}
                  className="text-amber-300 border-amber-400/40 hover:bg-amber-500/20 bg-transparent gap-1.5"
                >
                  <CheckCircle size={14} /> Close Short
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSettlementOpen(true)}
                className="text-green-300 border-green-400/40 hover:bg-green-500/20 bg-transparent gap-1.5"
              >
                <Wallet size={14} /> Payments
              </Button>
              {(isSuperAdmin || (!isSupervisor && order.orderStatus === 'PENDING')) && (
                <Button
                  size="sm"
                  onClick={() => setEditOpen(true)}
                  className="bg-white/20 hover:bg-white/30 text-white gap-1.5"
                >
                  <Pencil size={14} /> Edit
                </Button>
              )}
              {order.isPol && (isSuperAdmin || !isSupervisor) && (
                <Button
                  size="sm"
                  onClick={() => navigate(`/orders/pol/${order.id}/edit`)}
                  className="bg-white/20 hover:bg-white/30 text-white gap-1.5"
                >
                  <Pencil size={14} /> Edit POL
                </Button>
              )}
            </div>
          </div>
          <div className="mt-5">
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-3xl font-bold text-white">{order.orderNumber}</h1>
              <StatusBadge status={order.orderStatus} />
              <PaymentStatusBadge status={order.orderPaymentStatus} />
            </div>
            <p className="text-blue-200 text-sm mt-1.5">
              {order.clientName} · Created by {order.createdByName} on {fmt(order.orderDate)}
            </p>
          </div>
        </div>
      </div>

      {/* ── Summary cards ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-gray-100 p-4 shadow-sm">
          <div className="flex items-center gap-2 text-gray-400 mb-2">
            <Package size={13} />
            <span className="text-xs font-medium uppercase tracking-wide">Material</span>
          </div>
          <p className="text-sm font-semibold text-gray-800">{order.materialTypeName}</p>
          <p className="text-xs text-gray-400 mt-0.5">{order.freightRateType === 'PER_TON' ? `Per ${unit}` : order.freightRateType.replace(/_/g, ' ')}</p>
        </div>

        <div className="bg-white rounded-xl border border-gray-100 p-4 shadow-sm">
          <div className="flex items-center gap-2 text-gray-400 mb-2">
            <Scale size={13} />
            <span className="text-xs font-medium uppercase tracking-wide">Weight</span>
          </div>
          <p className="text-sm font-semibold text-gray-800">{order.totalWeight} {order.unitName ?? 'T'} total</p>
          <p className="text-xs mt-0.5">
            <span className="text-green-600">{totalAssigned} {unit} · {allocations.length} vehicle{allocations.length !== 1 ? 's' : ''}</span>
            {remaining > 0 && <span className="text-orange-500 ml-1">· {remaining} {unit} left</span>}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-gray-100 p-4 shadow-sm">
          <div className="flex items-center gap-2 text-gray-400 mb-2">
            <MapPin size={13} />
            <span className="text-xs font-medium uppercase tracking-wide">Route</span>
          </div>
          <p className="text-sm font-semibold text-gray-800">
            {order.sourceCityName} → {order.destinationCityName}
          </p>
          <p className="text-xs text-gray-400 mt-0.5">{order.sourceStateName} → {order.destinationStateName}</p>
        </div>

        <div className="bg-white rounded-xl border border-gray-100 p-4 shadow-sm">
          <div className="flex items-center gap-2 text-gray-400 mb-2">
            <Receipt size={13} />
            <span className="text-xs font-medium uppercase tracking-wide">Freight</span>
          </div>
          <p className="text-sm font-semibold text-gray-800">
            ₹{Number(order.freightRate).toLocaleString('en-IN')}
            <span className="text-xs font-normal text-gray-400 ml-1">/ {order.freightRateType === 'PER_TON' ? unit : order.freightRateType.replace('PER_', '')}</span>
          </p>
          {order.totalFreightAmount && (
            <p className="text-xs text-gray-400 mt-0.5">Total: ₹{Number(order.totalFreightAmount).toLocaleString('en-IN')}</p>
          )}
        </div>
      </div>

      {/* ── Materials manifest (multi-material orders) ── */}
      {order.isMultiMaterial && (order.items?.length ?? 0) > 0 && (
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
          <div className="flex items-center gap-2 text-gray-400 mb-3">
            <Package size={13} />
            <span className="text-xs font-medium uppercase tracking-wide">Materials ({order.items!.length})</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-gray-400 border-b">
                  <th className="py-2 pr-4 font-medium">#</th>
                  <th className="py-2 pr-4 font-medium">Material</th>
                  <th className="py-2 pr-4 font-medium">Quantity</th>
                  <th className="py-2 font-medium">Unit</th>
                </tr>
              </thead>
              <tbody>
                {order.items!.map(it => (
                  <tr key={it.id} className="border-b last:border-0">
                    <td className="py-2 pr-4 text-gray-500">{it.lineNo}</td>
                    <td className="py-2 pr-4 font-medium text-gray-800">{it.materialName}</td>
                    <td className="py-2 pr-4 text-gray-700">{it.quantity}</td>
                    <td className="py-2 text-gray-700">{it.unitName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── Money snapshot (opens settlement drawer) ── */}
      <button
        type="button"
        onClick={() => setSettlementOpen(true)}
        className="w-full text-left bg-white rounded-xl border border-gray-100 shadow-sm p-4 hover:border-feros-navy/30 transition-colors"
      >
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-medium uppercase tracking-wide text-gray-400 flex items-center gap-2">
            <Wallet size={13} /> Payments & Settlement
          </span>
          <span className="text-xs text-feros-navy font-medium">View details →</span>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <p className="text-[11px] text-gray-400 uppercase tracking-wide">Order Value</p>
            <p className="text-base font-bold text-gray-800">
              ₹{Number(settlement?.orderValue ?? order.totalFreightAmount ?? 0).toLocaleString('en-IN')}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-gray-400 uppercase tracking-wide">Paid</p>
            <p className="text-base font-bold text-gray-800">
              {settlement ? `₹${Number(settlement.totalReceived).toLocaleString('en-IN')}` : '—'}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-gray-400 uppercase tracking-wide">Balance</p>
            <p className={cn('text-base font-bold',
              settlement ? (settlement.balance <= 0 ? 'text-emerald-600' : 'text-amber-600') : 'text-gray-800')}>
              {settlement ? `₹${Number(settlement.balance).toLocaleString('en-IN')}` : '—'}
            </p>
          </div>
        </div>
      </button>

      {/* ── Vehicle Allocations ── */}
      <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div>
            <h2 className="text-sm font-semibold text-gray-800 flex items-center gap-2">
              <Truck size={15} className="text-gray-400" />
              Vehicle & Driver Assignments
            </h2>
            <p className="text-xs text-gray-400 mt-0.5">
              {allocations.length} vehicle{allocations.length !== 1 ? 's' : ''} assigned
              {allocations.length > 0 && ` · ${allocations.filter(a => a.currentDriverId).length} driver${allocations.filter(a => a.currentDriverId).length !== 1 ? 's' : ''} assigned`}
            </p>
          </div>
          {canAssign && remaining > 0 && (
            <Button
              size="sm"
              onClick={() => setAssignVehicleOpen(true)}
              className="bg-feros-navy hover:bg-feros-navy/90 text-white gap-1.5"
            >
              <Plus size={14} /> Assign Vehicle
            </Button>
          )}
        </div>

        {order.allocationSummary && order.allocationSummary.total > 0 && (
          <div className="px-5 py-3 border-b border-gray-100 bg-gray-50/50">
            <AllocationBreakdown summary={order.allocationSummary} />
          </div>
        )}

        <div className="p-4 space-y-3">
          {allocations.length === 0 ? (
            <div className="py-10 text-center text-gray-400 flex flex-col items-center gap-2">
              <Truck size={32} className="text-gray-200" />
              <p className="text-sm">No vehicles assigned yet</p>
              {canAssign && (
                <Button
                  size="sm"
                  onClick={() => setAssignVehicleOpen(true)}
                  className="mt-2 bg-feros-navy hover:bg-feros-navy/90 text-white gap-1.5"
                >
                  <Plus size={13} /> Assign First Vehicle
                </Button>
              )}
            </div>
          ) : (
            allocations.map(a => (
              <VehicleAllocationCard
                key={a.id}
                allocation={a}
                orderId={order.id}
                unit={unit}
                canAssign={canAssign}
                existingLrId={orderLrs.find(lr => lr.vehicleAllocationId === a.id && lr.lrStatus !== 'CANCELLED')?.id}
                existingLrInvoiced={orderLrs.find(lr => lr.vehicleAllocationId === a.id && lr.lrStatus !== 'CANCELLED')?.invoiceId != null}
                existingLrInvoiceNumber={orderLrs.find(lr => lr.vehicleAllocationId === a.id && lr.lrStatus !== 'CANCELLED')?.invoiceNumber}
              />
            ))
          )}
        </div>
      </div>

      {/* ── Extra details ── */}
      {(order.specialInstructions || order.remarks || order.expectedDeliveryDate) && (
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5">
          <h2 className="text-sm font-semibold text-gray-700 mb-3">Additional Details</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
            <div>
              <p className="text-xs text-gray-400 uppercase tracking-wide mb-1">Expected Delivery</p>
              <p className="font-medium text-gray-800">{fmt(order.expectedDeliveryDate)}</p>
            </div>
            <div>
              <p className="text-xs text-gray-400 uppercase tracking-wide mb-1">Bill On</p>
              <p className="font-medium text-gray-800">{order.billingOn?.replace(/_/g, ' ') ?? '—'}</p>
            </div>
            <div>
              <p className="text-xs text-gray-400 uppercase tracking-wide mb-1">Route</p>
              <p className="font-medium text-gray-800">{order.routeName ?? '—'}</p>
            </div>
            {order.consignorClientName && (
              <div>
                <p className="text-xs text-gray-400 uppercase tracking-wide mb-1">Consignor</p>
                <p className="font-medium text-gray-800">{order.consignorClientName}</p>
              </div>
            )}
            {order.consigneeClientName && (
              <div>
                <p className="text-xs text-gray-400 uppercase tracking-wide mb-1">Consignee</p>
                <p className="font-medium text-gray-800">{order.consigneeClientName}</p>
              </div>
            )}
            {order.billingPartyClientName && order.billingPartyClientId !== order.clientId && (
              <div>
                <p className="text-xs text-gray-400 uppercase tracking-wide mb-1">Billing Party</p>
                <p className="font-medium text-gray-800">{order.billingPartyClientName}</p>
              </div>
            )}
            {order.specialInstructions && (
              <div className="sm:col-span-3">
                <p className="text-xs text-gray-400 uppercase tracking-wide mb-1">Special Instructions</p>
                <p className="text-gray-700">{order.specialInstructions}</p>
              </div>
            )}
            {order.remarks && (
              <div className="sm:col-span-3">
                <p className="text-xs text-gray-400 uppercase tracking-wide mb-1">Remarks</p>
                <p className="text-gray-700">{order.remarks}</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Dialogs ── */}
      <AssignVehicleDialog
        orderId={order.id}
        remainingWeight={remaining > 0 ? remaining : undefined}
        open={assignVehicleOpen}
        onClose={() => setAssignVehicleOpen(false)}
        unit={unit}
      />
      <OrderForm open={editOpen} onClose={() => setEditOpen(false)} order={order} />
      <SettlementDrawer
        orderId={order.id}
        canManage={canManageSettlement}
        open={settlementOpen}
        onClose={() => setSettlementOpen(false)}
      />
      <ConfirmDialog
        open={!!dlg}
        title={dlg?.title ?? ''}
        description={dlg?.desc ?? ''}
        confirmLabel={dlg?.confirmLabel ?? 'Confirm'}
        onConfirm={() => { dlg?.onOk(); setDlg(null) }}
        onCancel={() => setDlg(null)}
      />

      <Dialog open={shortCloseOpen} onOpenChange={setShortCloseOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Close Order Short</DialogTitle></DialogHeader>
          <div className="space-y-4 text-sm">
            <p className="text-gray-600">
              Booked <b>{booked} {unit}</b>, delivered <b>{delivered} {unit}</b>. The remaining{' '}
              <b>{(booked - delivered).toFixed(2)} {unit}</b> will be dropped and the order billed on the delivered
              quantity. This completes the order.
            </p>
            <div>
              <Label>Reason *</Label>
              <select
                value={scReason}
                onChange={e => setScReason(e.target.value as OrderShortCloseReason)}
                className="w-full mt-1 border rounded-md px-3 py-2 text-sm"
              >
                <option value="CLIENT_CLOSED_BALANCE">Client closed the balance</option>
                <option value="SHORTAGE">Shortage</option>
                <option value="CANCELLED_REMAINDER">Cancelled remainder</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
            {scReason === 'OTHER' && (
              <div>
                <Label>Note</Label>
                <Input value={scNote} onChange={e => setScNote(e.target.value)} placeholder="Specify the reason" />
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => setShortCloseOpen(false)}>Cancel</Button>
              <Button
                size="sm"
                disabled={shortCloseMutation.isPending || (scReason === 'OTHER' && !scNote.trim())}
                onClick={() => shortCloseMutation.mutate()}
              >
                {shortCloseMutation.isPending ? 'Closing…' : 'Close Short'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ───────────────────────── Order Settlement (V1 enhancement) ─────────────────────────

const PAYMENT_TYPE_LABELS: Record<OrderPaymentType, string> = {
  ADVANCE: 'Advance', PAYMENT: 'Payment', DEDUCTION: 'Deduction',
}
const PAYMENT_MODE_OPTIONS: PaymentMode[] = ['CASH', 'UPI', 'NEFT', 'RTGS', 'CHEQUE', 'OTHER']
const DEDUCTION_REASON_LABELS: Record<DeductionReason, string> = {
  FUEL: 'Fuel', MAMULU: 'Mamulu', PENALTY: 'Penalty / Late', SHORTAGE: 'Shortage / Damage', MISC: 'Misc', OTHER: 'Other',
}
const inr = (n: number) => `₹${Number(n ?? 0).toLocaleString('en-IN')}`

function SettlementDrawer({ orderId, canManage, open, onClose }: {
  orderId: number; canManage: boolean; open: boolean; onClose: () => void
}) {
  const qc = useQueryClient()
  const [adding, setAdding] = useState(false)
  const [confirmDelId, setConfirmDelId] = useState<number | null>(null)

  // Add-form state (inline, within this drawer)
  const [type, setType] = useState<OrderPaymentType>('ADVANCE')
  const [amount, setAmount] = useState('')
  const [txnDate, setTxnDate] = useState(() => format(new Date(), 'yyyy-MM-dd'))
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('CASH')
  const [deductionReason, setDeductionReason] = useState<DeductionReason>('FUEL')
  const [remarks, setRemarks] = useState('')

  function resetForm() {
    setType('ADVANCE'); setAmount(''); setTxnDate(format(new Date(), 'yyyy-MM-dd'))
    setPaymentMode('CASH'); setDeductionReason('FUEL'); setRemarks('')
  }
  function closeAdd() { resetForm(); setAdding(false) }

  const { data: res, isLoading } = useQuery({
    queryKey: ['order-settlement', orderId],
    queryFn:  () => ordersApi.getSettlement(orderId),
    enabled:  open,
  })
  const s = res?.data

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['order-settlement', orderId] })
    qc.invalidateQueries({ queryKey: ['order', orderId] })
  }

  const addMutation = useMutation({
    mutationFn: () => ordersApi.addPayment(orderId, {
      type,
      amount: Number(amount),
      txnDate,
      paymentMode: type === 'DEDUCTION' ? undefined : paymentMode,
      deductionReason: type === 'DEDUCTION' ? deductionReason : undefined,
      remarks: remarks.trim() || undefined,
    }),
    onSuccess: () => { toast.success('Entry recorded'); refresh(); closeAdd() },
    onError: (e: unknown) => {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(msg ?? 'Failed to record entry')
    },
  })

  const delMutation = useMutation({
    mutationFn: (pid: number) => ordersApi.deletePayment(orderId, pid),
    onSuccess: () => { toast.success('Entry removed'); refresh(); setConfirmDelId(null) },
    onError: () => { toast.error('Failed to remove entry'); setConfirmDelId(null) },
  })

  const valid = amount !== '' && Number(amount) > 0 && !!txnDate

  return (
    <Sheet open={open} onOpenChange={v => { if (!v) { closeAdd(); onClose() } }}>
      <SheetContent className="w-full sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <Wallet size={16} className="text-gray-400" /> Payments & Settlement
          </SheetTitle>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {isLoading || !s ? (
            <div className="py-12 text-center text-gray-400"><Spinner /></div>
          ) : (
            <>
              {/* Summary */}
              <div className="grid grid-cols-2 gap-3">
                <SummaryStat label="Order Value" value={inr(s.orderValue)} />
                <SummaryStat label="Received" value={inr(s.totalReceived)} />
                <SummaryStat label="Advance" value={inr(s.totalAdvance)} />
                <SummaryStat label="Payments" value={inr(s.totalPaid)} />
                <SummaryStat label="Deductions" value={inr(s.totalDeductions)} />
                <SummaryStat label="Balance" value={inr(s.balance)} highlight={s.balance <= 0 ? 'ok' : 'due'} />
              </div>

              {/* Inline add */}
              {canManage && (adding ? (
                <div className="rounded-xl border border-gray-200 p-4 space-y-3 bg-gray-50/60">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-gray-800">New Entry</h3>
                    <button onClick={closeAdd} className="text-gray-400 hover:text-gray-600"><X size={16} /></button>
                  </div>

                  <div className="space-y-1.5">
                    <Label>Type *</Label>
                    <SearchableSelect
                      value={type}
                      onValueChange={v => setType(v as OrderPaymentType)}
                      options={(Object.keys(PAYMENT_TYPE_LABELS) as OrderPaymentType[]).map(t => ({ value: t, label: PAYMENT_TYPE_LABELS[t] }))}
                      placeholder="Select type…"
                    />
                    <p className="text-xs text-gray-400">
                      {type === 'DEDUCTION'
                        ? 'A client cut (fuel/mamulu/penalty). Closes the balance but is not cash received.'
                        : type === 'ADVANCE' ? 'Money received upfront, before/while the order runs.'
                        : 'Balance / settlement received after delivery.'}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>Amount (₹) *</Label>
                      <Input type="number" min="0" step="0.01" max={s.balance} value={amount} onChange={e => setAmount(e.target.value)} placeholder="0.00" />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Date *</Label>
                      <Input type="date" value={txnDate} onChange={e => setTxnDate(e.target.value)} />
                    </div>
                  </div>
                  <p className={cn('text-xs', Number(amount) > s.balance ? 'text-red-500' : 'text-gray-400')}>
                    {Number(amount) > s.balance
                      ? `Amount exceeds the remaining balance of ${inr(s.balance)}`
                      : `Remaining balance: ${inr(s.balance)}`}
                  </p>

                  {type === 'DEDUCTION' ? (
                    <div className="space-y-1.5">
                      <Label>Deduction Reason *</Label>
                      <SearchableSelect
                        value={deductionReason}
                        onValueChange={v => setDeductionReason(v as DeductionReason)}
                        options={(Object.keys(DEDUCTION_REASON_LABELS) as DeductionReason[]).map(r => ({ value: r, label: DEDUCTION_REASON_LABELS[r] }))}
                        placeholder="Select reason…"
                      />
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <Label>Payment Mode *</Label>
                      <SearchableSelect
                        value={paymentMode}
                        onValueChange={v => setPaymentMode(v as PaymentMode)}
                        options={PAYMENT_MODE_OPTIONS.map(m => ({ value: m, label: m }))}
                        placeholder="Select mode…"
                      />
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <Label>Remarks</Label>
                    <Input value={remarks} onChange={e => setRemarks(e.target.value)} placeholder="Optional note" />
                  </div>

                  <div className="flex justify-end gap-2 pt-1">
                    <Button type="button" variant="outline" size="sm" onClick={closeAdd}>Cancel</Button>
                    <Button
                      size="sm"
                      onClick={() => addMutation.mutate()}
                      disabled={addMutation.isPending || !valid || Number(amount) > s.balance}
                      className="bg-feros-navy hover:bg-feros-navy/90 text-white"
                    >
                      {addMutation.isPending ? 'Saving…' : 'Save Entry'}
                    </Button>
                  </div>
                </div>
              ) : (
                <Button size="sm" onClick={() => setAdding(true)} className="bg-feros-navy hover:bg-feros-navy/90 text-white gap-1.5 w-full">
                  <Plus size={14} /> Add Entry
                </Button>
              ))}

              {/* Entries */}
              <div className="space-y-2">
                <h3 className="text-xs font-medium text-gray-400 uppercase tracking-wide">Entries</h3>
                {s.entries.length === 0 ? (
                  <div className="py-6 text-center text-sm text-gray-400">No entries yet.</div>
                ) : (
                  s.entries.map((e: OrderPayment) => (
                    <div key={e.id} className="flex items-center gap-3 rounded-lg border border-gray-100 px-3 py-2.5">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className={cn('text-xs font-medium px-2 py-0.5 rounded',
                            e.type === 'DEDUCTION' ? 'bg-orange-50 text-orange-700' : 'bg-blue-50 text-blue-700')}>
                            {PAYMENT_TYPE_LABELS[e.type]}
                          </span>
                          <span className="text-xs text-gray-500">
                            {e.type === 'DEDUCTION'
                              ? (e.deductionReason ? DEDUCTION_REASON_LABELS[e.deductionReason] : '—')
                              : (e.paymentMode ?? '—')}
                          </span>
                        </div>
                        <p className="text-xs text-gray-400 mt-1">
                          {fmt(e.txnDate)}{e.createdByName ? ` · ${e.createdByName}` : ''}
                          {e.remarks ? ` · ${e.remarks}` : ''}
                        </p>
                      </div>
                      <span className={cn('text-sm font-semibold whitespace-nowrap',
                        e.type === 'DEDUCTION' ? 'text-orange-600' : 'text-gray-800')}>
                        {e.type === 'DEDUCTION' ? '− ' : ''}{inr(e.amount)}
                      </span>
                      {canManage && (
                        confirmDelId === e.id ? (
                          <div className="flex items-center gap-1">
                            <span className="text-xs text-gray-500">Remove?</span>
                            <button onClick={() => delMutation.mutate(e.id)} disabled={delMutation.isPending}
                              className="text-red-600 hover:text-red-700 text-xs font-medium">Yes</button>
                            <button onClick={() => setConfirmDelId(null)} className="text-gray-400 hover:text-gray-600 text-xs">No</button>
                          </div>
                        ) : (
                          <button onClick={() => setConfirmDelId(e.id)} className="text-gray-300 hover:text-red-500 transition-colors">
                            <Trash2 size={15} />
                          </button>
                        )
                      )}
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

function SummaryStat({ label, value, highlight }: { label: string; value: string; highlight?: 'ok' | 'due' }) {
  return (
    <div className={cn('rounded-lg border p-3',
      highlight === 'ok' ? 'border-emerald-100 bg-emerald-50'
        : highlight === 'due' ? 'border-amber-100 bg-amber-50'
        : 'border-gray-100 bg-gray-50')}>
      <p className="text-[11px] text-gray-400 uppercase tracking-wide">{label}</p>
      <p className={cn('text-sm font-semibold mt-0.5',
        highlight === 'ok' ? 'text-emerald-700' : highlight === 'due' ? 'text-amber-700' : 'text-gray-800')}>
        {value}
      </p>
    </div>
  )
}
