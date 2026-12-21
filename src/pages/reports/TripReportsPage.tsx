import { Spinner } from '@/components/ui/loader'
import { useState } from 'react'
import { HScroll } from '@/components/ui/h-scroll'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Download, FileText, AlertTriangle, Clock, Truck, Users, Route } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SearchableSelect, MultiSelect } from '@/components/ui/searchable-select'
import { cn } from '@/lib/utils'
import { reportsApi } from '@/api/reports'
import { downloadTripSummaryPdf, downloadTablePdf } from './DailyFleetAttendancePdf'
import type { LrRegisterRow, WeightDiscrepancyRow, DelayedDeliveryRow, VehicleTripSummaryRow, ClientTripSummaryRow, TripSummaryRow } from '@/types'

// ── Date helpers ───────────────────────────────────────────────────────────────
const todayStr = () => new Date().toISOString().split('T')[0]
const thisWeekStart = () => {
  const d = new Date()
  const day = d.getDay()
  const diff = d.getDate() - day + (day === 0 ? -6 : 1)
  return new Date(new Date(d).setDate(diff)).toISOString().split('T')[0]
}
const thisMonthStart = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}

// ── Tab config ─────────────────────────────────────────────────────────────────
const TABS = [
  { key: 'lr-register',        label: 'LR Register',        icon: FileText },
  { key: 'weight-discrepancy', label: 'Weight Discrepancy',  icon: AlertTriangle },
  { key: 'delayed-deliveries', label: 'Delayed Deliveries',  icon: Clock },
  { key: 'vehicle-summary',    label: 'Vehicle Summary',     icon: Truck },
  { key: 'client-summary',     label: 'Client Summary',      icon: Users },
  { key: 'trip-summary',       label: 'Trip Summary',        icon: Route },
] as const
type TabKey = typeof TABS[number]['key']
type DatePreset = 'today' | 'this-week' | 'this-month' | 'custom'

// ── Status badges ──────────────────────────────────────────────────────────────
const STATUS_COLORS: Record<string, string> = {
  CREATED:      'bg-gray-100 text-gray-600',
  WEIGHT_LOADED: 'bg-blue-100 text-blue-700',
  IN_TRANSIT:   'bg-amber-100 text-amber-700',
  DELIVERED:    'bg-green-100 text-green-700',
  CANCELLED:    'bg-red-100 text-red-700',
}
function StatusBadge({ status }: { status: string }) {
  const cls = STATUS_COLORS[status] ?? 'bg-gray-100 text-gray-600'
  return <span className={`px-2 py-0.5 rounded text-xs font-medium ${cls}`}>{status.replace(/_/g, ' ')}</span>
}

// ── Generic table ──────────────────────────────────────────────────────────────
function ReportTable({ headers, rows, loading, totals }: {
  headers: string[]
  rows: React.ReactNode[][]
  loading: boolean
  totals?: React.ReactNode[]   // one cell per header; rendered as a bold footer row
}) {
  if (loading) return <div className="text-center py-16 text-gray-400 text-sm"><Spinner /></div>
  if (rows.length === 0) return (
    <div className="text-center py-16 text-gray-400 text-sm">No records found for this period</div>
  )
  return (
    <div className="rounded-lg border overflow-hidden">
      <HScroll className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead>
            <tr>
              <th className="px-4 py-3 text-left text-xs font-semibold text-white whitespace-nowrap bg-feros-navy">S.No.</th>
              {headers.map(h => (
                <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-white whitespace-nowrap bg-feros-navy">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i} className={i % 2 === 0 ? 'bg-white' : 'bg-slate-50'}>
                <td className="px-4 py-2.5 text-gray-700 whitespace-nowrap">{i + 1}</td>
                {row.map((cell, j) => (
                  <td key={j} className="px-4 py-2.5 text-gray-700 whitespace-nowrap">{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
          {totals && (
            <tfoot>
              <tr className="bg-slate-100 font-semibold text-gray-900 border-t-2 border-slate-300">
                <td className="px-4 py-2.5 whitespace-nowrap">Total</td>
                {totals.map((cell, j) => (
                  <td key={j} className="px-4 py-2.5 whitespace-nowrap">{cell}</td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
        <div className="px-4 py-2 border-t bg-gray-50 text-xs text-gray-500">
          {rows.length} record{rows.length !== 1 ? 's' : ''}
        </div>
      </HScroll>
    </div>
  )
}

// ── Formatters ─────────────────────────────────────────────────────────────────
const dash = (v: unknown) => (v != null && v !== '' ? String(v) : '—')
function fmtRateQty(rate?: number, type?: string) {
  if (rate == null) return '—'
  const basis = !type || type === '—' ? '' : ` / ${type.replace('PER_', '').replace(/_/g, ' ')}`
  return `₹${rate}${basis}`
}
function fmtDateTime(dt: string | null | undefined) {
  if (!dt) return '—'
  return new Date(dt).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })
}

// ── Table renderers ────────────────────────────────────────────────────────────
function LrRegisterTable({ rows, loading }: { rows: LrRegisterRow[]; loading: boolean }) {
  return <ReportTable
    loading={loading}
    headers={['LR No.', 'LR Date', 'Order No.', 'Client', 'Vehicle', 'Driver', 'Cleaner',
      'From', 'To', 'Material', 'Rate / Qty', 'Alloc. Wt', 'Loaded Wt', 'Delivered Wt', 'Variance',
      'Overloaded', 'Loaded At', 'Delivered At', 'E-Way Bill', 'Invoiced', 'Status', 'Remarks']}
    rows={rows.map(r => [
      <span className="font-medium text-feros-navy">{r.lrNumber}</span>,
      r.lrDate,
      r.orderNumber,
      r.clientName,
      r.vehicleRegistrationNumber,
      r.driverName,
      r.cleanerName,
      `${r.fromCity}, ${r.fromState}`,
      `${r.toCity}, ${r.toState}`,
      r.materialType,
      fmtRateQty(r.freightRate, r.freightRateType),
      dash(r.allocatedWeight),
      dash(r.loadedWeight),
      dash(r.deliveredWeight),
      r.weightVariance != null
        ? <span className={r.weightVariance < 0 ? 'text-red-600 font-medium' : 'text-gray-700'}>{r.weightVariance}</span>
        : '—',
      r.isOverloaded
        ? <span className="px-2 py-0.5 rounded text-xs font-medium bg-red-100 text-red-700">Yes</span>
        : <span className="text-gray-400 text-xs">No</span>,
      fmtDateTime(r.loadedAt),
      fmtDateTime(r.deliveredAt),
      dash(r.ewayBillNumber),
      r.isInvoiced
        ? <span className="px-2 py-0.5 rounded text-xs font-medium bg-green-100 text-green-700">Yes</span>
        : <span className="px-2 py-0.5 rounded text-xs font-medium bg-gray-100 text-gray-500">No</span>,
      <StatusBadge status={r.lrStatus} />,
      dash(r.remarks),
    ])}
  />
}

function WeightDiscrepancyTable({ rows, loading }: { rows: WeightDiscrepancyRow[]; loading: boolean }) {
  return <ReportTable
    loading={loading}
    headers={['LR No.', 'LR Date', 'Client', 'Vehicle', 'From', 'To', 'Material',
      'Alloc. Wt', 'Loaded Wt', 'Delivered Wt', 'Variance', 'Overloaded', 'Status']}
    rows={rows.map(r => [
      <span className="font-medium text-feros-navy">{r.lrNumber}</span>,
      r.lrDate,
      r.clientName,
      r.vehicleRegistrationNumber,
      r.fromCity,
      r.toCity,
      r.materialType,
      dash(r.allocatedWeight),
      dash(r.loadedWeight),
      dash(r.deliveredWeight),
      r.weightVariance != null
        ? <span className={r.weightVariance < 0 ? 'text-red-600 font-medium' : 'text-amber-600 font-medium'}>{r.weightVariance}</span>
        : '—',
      r.isOverloaded
        ? <span className="px-2 py-0.5 rounded text-xs font-medium bg-red-100 text-red-700">Yes</span>
        : <span className="text-gray-400 text-xs">No</span>,
      <StatusBadge status={r.lrStatus} />,
    ])}
  />
}

function DelayedDeliveriesTable({ rows, loading }: { rows: DelayedDeliveryRow[]; loading: boolean }) {
  return <ReportTable
    loading={loading}
    headers={['LR No.', 'LR Date', 'Client', 'Vehicle', 'Driver', 'From', 'To', 'Material', 'Loaded At', 'Days in Transit', 'Status']}
    rows={rows.map(r => [
      <span className="font-medium text-feros-navy">{r.lrNumber}</span>,
      r.lrDate,
      r.clientName,
      r.vehicleRegistrationNumber,
      r.driverName,
      r.fromCity,
      r.toCity,
      r.materialType,
      fmtDateTime(r.loadedAt),
      <span className={cn(
        'font-medium',
        r.daysInTransit >= 7 ? 'text-red-600' : r.daysInTransit >= 4 ? 'text-amber-600' : 'text-gray-700'
      )}>{r.daysInTransit} days</span>,
      <StatusBadge status={r.lrStatus} />,
    ])}
  />
}

function VehicleSummaryTable({ rows, loading }: { rows: VehicleTripSummaryRow[]; loading: boolean }) {
  return <ReportTable
    loading={loading}
    headers={['Vehicle No.', 'Type', 'Total Trips', 'Completed', 'In Transit', 'Cancelled',
      'Total Alloc. Wt', 'Total Loaded Wt', 'Total Delivered Wt']}
    rows={rows.map(r => [
      <span className="font-medium">{r.registrationNumber}</span>,
      <span className="text-xs text-gray-500">{r.vehicleType}</span>,
      <span className="font-medium">{r.totalTrips}</span>,
      <span className="text-green-700 font-medium">{r.completedTrips}</span>,
      <span className={r.inTransitTrips > 0 ? 'text-amber-600 font-medium' : 'text-gray-400'}>{r.inTransitTrips}</span>,
      <span className={r.cancelledTrips > 0 ? 'text-red-600 font-medium' : 'text-gray-400'}>{r.cancelledTrips}</span>,
      dash(r.totalAllocatedWeight),
      dash(r.totalLoadedWeight),
      dash(r.totalDeliveredWeight),
    ])}
  />
}

function ClientSummaryTable({ rows, loading }: { rows: ClientTripSummaryRow[]; loading: boolean }) {
  return <ReportTable
    loading={loading}
    headers={['Client', 'Total Trips', 'Completed', 'In Transit', 'Cancelled',
      'Invoices Completed', 'Invoices Pending',
      'Total Alloc. Wt', 'Total Loaded Wt', 'Total Delivered Wt']}
    rows={rows.map(r => [
      <span className="font-medium">{r.clientName}</span>,
      <span className="font-medium">{r.totalTrips}</span>,
      <span className="text-green-700 font-medium">{r.completedTrips}</span>,
      <span className={r.inTransitTrips > 0 ? 'text-amber-600 font-medium' : 'text-gray-400'}>{r.inTransitTrips}</span>,
      <span className={r.cancelledTrips > 0 ? 'text-red-600 font-medium' : 'text-gray-400'}>{r.cancelledTrips}</span>,
      <span className="text-green-700 font-medium">{r.completedInvoiceCount}</span>,
      <span className={r.pendingInvoiceCount > 0 ? 'text-amber-600 font-medium' : 'text-gray-400'}>{r.pendingInvoiceCount}</span>,
      dash(r.totalAllocatedWeight),
      dash(r.totalLoadedWeight),
      dash(r.totalDeliveredWeight),
    ])}
    totals={rows.length === 0 ? undefined : [
      <span className="text-gray-500">{rows.length} client{rows.length !== 1 ? 's' : ''}</span>,
      sumN(rows.map(r => r.totalTrips)),
      sumN(rows.map(r => r.completedTrips)),
      sumN(rows.map(r => r.inTransitTrips)),
      sumN(rows.map(r => r.cancelledTrips)),
      sumN(rows.map(r => r.completedInvoiceCount)),
      sumN(rows.map(r => r.pendingInvoiceCount)),
      fmtWt(sumN(rows.map(r => Number(r.totalAllocatedWeight ?? 0)))),
      fmtWt(sumN(rows.map(r => Number(r.totalLoadedWeight ?? 0)))),
      fmtWt(sumN(rows.map(r => Number(r.totalDeliveredWeight ?? 0)))),
    ]}
  />
}

const sumN = (xs: number[]) => xs.reduce((a, b) => a + (b || 0), 0)
const fmtWt = (n: number) => n ? n.toLocaleString('en-IN', { maximumFractionDigits: 3 }) : '—'

function fmtDuration(hours: number | null) {
  if (hours == null) return '—'
  const totalMins = Math.round(hours * 60)
  const d = Math.floor(totalMins / 1440)
  const h = Math.floor((totalMins % 1440) / 60)
  const m = totalMins % 60
  if (d > 0) return [d > 0 && `${d}d`, h > 0 && `${h}h`, m > 0 && `${m}m`].filter(Boolean).join(' ')
  return m > 0 ? `${h}h ${m}m` : `${h}h`
}

const LR_STATUS_COLORS: Record<string, string> = {
  CREATED:       'bg-gray-100 text-gray-600',
  WEIGHT_LOADED: 'bg-blue-100 text-blue-700',
  IN_TRANSIT:    'bg-amber-100 text-amber-700',
  DELIVERED:     'bg-green-100 text-green-700',
  CANCELLED:     'bg-red-100 text-red-700',
}

function TripSummaryTable({ rows, loading }: { rows: TripSummaryRow[]; loading: boolean }) {
  return <ReportTable
    loading={loading}
    headers={['Order No.', 'Client', 'Order Created', 'Material', 'LR No.', 'LR Created', 'Vehicle', 'Scope', 'Assigned At', 'Trip Start', 'Delivery Time', 'Duration', 'Driver', 'Status']}
    rows={rows.map(r => {
      const cls = LR_STATUS_COLORS[r.lrStatus] ?? 'bg-gray-100 text-gray-600'
      return [
        <span className="font-medium text-feros-navy">{r.orderNumber}</span>,
        <span className="font-medium">{r.clientName}</span>,
        fmtDateTime(r.orderCreatedAt),
        dash(r.material),
        <span className="font-medium text-feros-navy">{r.lrNumber}</span>,
        fmtDateTime(r.lrCreatedAt),
        r.registrationNumber,
        <span className="text-xs text-gray-500">{(r.vehicleScope ?? '—').replace(/_/g, ' ')}</span>,
        fmtDateTime(r.vehicleAssignedAt),
        fmtDateTime(r.tripStartTime),
        fmtDateTime(r.tripEndTime),
        <span className={cn('font-medium', r.durationHours == null ? 'text-gray-400' : r.durationHours > 24 ? 'text-red-600' : 'text-gray-700')}>
          {fmtDuration(r.durationHours)}
        </span>,
        r.driverName,
        <span className={`px-2 py-0.5 rounded text-xs font-medium ${cls}`}>{r.lrStatus.replace(/_/g, ' ')}</span>,
      ]
    })}
  />
}

// ── Status summary cards ───────────────────────────────────────────────────────
const STATUS_CARDS = [
  { key: 'total',        label: 'Total',         color: 'bg-slate-100 text-slate-700',  border: 'border-slate-200' },
  { key: 'CREATED',      label: 'Created',        color: 'bg-gray-100 text-gray-600',    border: 'border-gray-200' },
  { key: 'WEIGHT_LOADED',label: 'Weight Loaded',  color: 'bg-blue-50 text-blue-700',     border: 'border-blue-200' },
  { key: 'IN_TRANSIT',   label: 'In Transit',     color: 'bg-amber-50 text-amber-700',   border: 'border-amber-200' },
  { key: 'DELIVERED',    label: 'Delivered',      color: 'bg-green-50 text-green-700',   border: 'border-green-200' },
  { key: 'CANCELLED',    label: 'Cancelled',      color: 'bg-red-50 text-red-600',       border: 'border-red-200' },
] as const

function TripStatusCards({ rows }: { rows: LrRegisterRow[] }) {
  const counts: Record<string, number> = { total: rows.length }
  rows.forEach(r => { counts[r.lrStatus] = (counts[r.lrStatus] ?? 0) + 1 })
  return (
    <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
      {STATUS_CARDS.map(({ key, label, color, border }) => (
        <div key={key} className={`rounded-xl border p-3 ${border} bg-white`}>
          <div className={`text-xs font-medium mb-1 ${color.split(' ')[1]}`}>{label}</div>
          <div className={`text-2xl font-bold ${color.split(' ')[1]}`}>{counts[key] ?? 0}</div>
        </div>
      ))}
    </div>
  )
}

// ── Main Page ──────────────────────────────────────────────────────────────────
export default function TripReportsPage() {
  const [tab, setTab] = useState<TabKey>('lr-register')
  const [preset, setPreset] = useState<DatePreset>('this-month')
  const [startDate, setStartDate] = useState(thisMonthStart())
  const [endDate, setEndDate] = useState(todayStr())
  const [downloading, setDownloading] = useState(false)
  const [clientFilter, setClientFilter] = useState('ALL')
  const [vehicleFilter, setVehicleFilter] = useState('ALL')
  const [orderFilter, setOrderFilter] = useState('ALL')
  const [thresholdDays, setThresholdDays] = useState(3)
  const [tsClientFilters, setTsClientFilters] = useState<string[]>([])
  const [tsOrderFilters, setTsOrderFilters] = useState<string[]>([])
  const [tsStatusFilters, setTsStatusFilters] = useState<string[]>([])
  const [csScope, setCsScope] = useState<'ALL' | 'INTRA_STATE' | 'INTER_STATE'>('ALL')

  function handleTabChange(key: TabKey) {
    setTab(key)
    setClientFilter('ALL')
    setVehicleFilter('ALL')
    setOrderFilter('ALL')
    setTsClientFilters([])
    setTsOrderFilters([])
    setTsStatusFilters([])
    setCsScope('ALL')
  }

  function applyPreset(p: DatePreset) {
    setPreset(p)
    if (p === 'today')      { setStartDate(todayStr());       setEndDate(todayStr()) }
    if (p === 'this-week')  { setStartDate(thisWeekStart());  setEndDate(todayStr()) }
    if (p === 'this-month') { setStartDate(thisMonthStart()); setEndDate(todayStr()) }
  }

  // ── Queries ──
  const lrRegisterQuery = useQuery({
    queryKey: ['report-lr-register', startDate, endDate],
    queryFn: () => reportsApi.getLrRegister(startDate, endDate),
    enabled: tab === 'lr-register',
  })
  const weightDiscrepancyQuery = useQuery({
    queryKey: ['report-weight-discrepancy', startDate, endDate],
    queryFn: () => reportsApi.getWeightDiscrepancy(startDate, endDate),
    enabled: tab === 'weight-discrepancy',
  })
  const delayedQuery = useQuery({
    queryKey: ['report-delayed-deliveries', startDate, endDate, thresholdDays],
    queryFn: () => reportsApi.getDelayedDeliveries(startDate, endDate, thresholdDays),
    enabled: tab === 'delayed-deliveries',
  })
  const vehicleSummaryQuery = useQuery({
    queryKey: ['report-vehicle-trip-summary', startDate, endDate],
    queryFn: () => reportsApi.getVehicleTripSummary(startDate, endDate),
    enabled: tab === 'vehicle-summary',
  })
  const clientSummaryQuery = useQuery({
    queryKey: ['report-client-trip-summary', startDate, endDate, csScope],
    queryFn: () => reportsApi.getClientTripSummary(startDate, endDate, csScope === 'ALL' ? undefined : csScope),
    enabled: tab === 'client-summary',
  })
  const tripSummaryQuery = useQuery({
    queryKey: ['report-trip-summary', startDate, endDate],
    queryFn: () => reportsApi.getTripSummary(startDate, endDate, undefined),
    enabled: tab === 'trip-summary',
  })

  function triggerCsvDownload(header: string[], rows: (string | number)[][], filename: string) {
    const content = [['S.No', ...header], ...rows.map((row, i) => [i + 1, ...row])].map(row => row.map(v => `"${v}"`).join(',')).join('\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([content], { type: 'text/csv' }))
    a.download = filename
    a.click()
  }

  async function handleDownload(format: 'csv' | 'pdf') {
    setDownloading(true)
    try {
      if (tab === 'lr-register') {
        const rows = filteredLrRows
        const headers = ['LR No.', 'LR Date', 'Order No.', 'Client', 'Vehicle', 'Driver', 'Cleaner', 'From', 'To', 'Material', 'Rate / Qty', 'Alloc. Wt', 'Loaded Wt', 'Delivered Wt', 'Variance', 'Overloaded', 'Loaded At', 'Delivered At', 'E-Way Bill', 'Invoiced', 'Status', 'Remarks']
        const csvRows = rows.map(r => [
          r.lrNumber, r.lrDate, r.orderNumber, r.clientName, r.vehicleRegistrationNumber, r.driverName, r.cleanerName,
          `${r.fromCity}, ${r.fromState}`, `${r.toCity}, ${r.toState}`, r.materialType,
          fmtRateQty(r.freightRate, r.freightRateType),
          r.allocatedWeight ?? '—', r.loadedWeight ?? '—', r.deliveredWeight ?? '—', r.weightVariance ?? '—',
          r.isOverloaded ? 'Yes' : 'No', fmtDateTime(r.loadedAt), fmtDateTime(r.deliveredAt),
          r.ewayBillNumber ?? '—', r.isInvoiced ? 'Yes' : 'No', r.lrStatus, r.remarks ?? '—',
        ])
        if (format === 'csv') {
          triggerCsvDownload(headers, csvRows, `lr-register-${startDate}-${endDate}.csv`)
        } else {
          await downloadTablePdf('LR Register', `${startDate} to ${endDate} · ${rows.length} records`, headers, csvRows.map(r => r.map(String)), `lr-register-${startDate}-${endDate}.pdf`)
        }
      } else if (tab === 'weight-discrepancy') {
        const rows = filteredWeightRows
        const headers = ['LR No.', 'LR Date', 'Client', 'Vehicle', 'From', 'To', 'Material', 'Alloc. Wt', 'Loaded Wt', 'Delivered Wt', 'Variance', 'Overloaded', 'Status']
        const csvRows = rows.map(r => [
          r.lrNumber, r.lrDate, r.clientName, r.vehicleRegistrationNumber, r.fromCity, r.toCity, r.materialType,
          r.allocatedWeight ?? '—', r.loadedWeight ?? '—', r.deliveredWeight ?? '—',
          r.weightVariance ?? '—', r.isOverloaded ? 'Yes' : 'No', r.lrStatus,
        ])
        if (format === 'csv') {
          triggerCsvDownload(headers, csvRows, `weight-discrepancy-${startDate}-${endDate}.csv`)
        } else {
          await downloadTablePdf('Weight Discrepancy Report', `${startDate} to ${endDate} · ${rows.length} records`, headers, csvRows.map(r => r.map(String)), `weight-discrepancy-${startDate}-${endDate}.pdf`)
        }
      } else if (tab === 'delayed-deliveries') {
        const rows = filteredDelayedRows
        const headers = ['LR No.', 'LR Date', 'Client', 'Vehicle', 'Driver', 'From', 'To', 'Material', 'Loaded At', 'Days in Transit', 'Status']
        const csvRows = rows.map(r => [
          r.lrNumber, r.lrDate, r.clientName, r.vehicleRegistrationNumber, r.driverName,
          r.fromCity, r.toCity, r.materialType, fmtDateTime(r.loadedAt), r.daysInTransit, r.lrStatus,
        ])
        if (format === 'csv') {
          triggerCsvDownload(headers, csvRows, `delayed-deliveries-${startDate}-${endDate}.csv`)
        } else {
          await downloadTablePdf('Delayed Deliveries Report', `${startDate} to ${endDate} · ${rows.length} records`, headers, csvRows.map(r => r.map(String)), `delayed-deliveries-${startDate}-${endDate}.pdf`)
        }
      } else if (tab === 'vehicle-summary') {
        await reportsApi.exportVehicleTripSummary(startDate, endDate, format)
      } else if (tab === 'client-summary') {
        const rows = filteredClientSummaryRows
        const headers = ['Client', 'Total Trips', 'Completed', 'In Transit', 'Cancelled', 'Invoices Completed', 'Invoices Pending', 'Total Alloc. Wt', 'Total Loaded Wt', 'Total Delivered Wt']
        const csvRows = rows.map(r => [
          r.clientName, r.totalTrips, r.completedTrips, r.inTransitTrips, r.cancelledTrips,
          r.completedInvoiceCount, r.pendingInvoiceCount,
          r.totalAllocatedWeight ?? 0, r.totalLoadedWeight ?? 0, r.totalDeliveredWeight ?? 0,
        ])
        const totalRow = ['Total',
          sumN(rows.map(r => r.totalTrips)), sumN(rows.map(r => r.completedTrips)),
          sumN(rows.map(r => r.inTransitTrips)), sumN(rows.map(r => r.cancelledTrips)),
          sumN(rows.map(r => r.completedInvoiceCount)), sumN(rows.map(r => r.pendingInvoiceCount)),
          sumN(rows.map(r => Number(r.totalAllocatedWeight ?? 0))),
          sumN(rows.map(r => Number(r.totalLoadedWeight ?? 0))),
          sumN(rows.map(r => Number(r.totalDeliveredWeight ?? 0))),
        ].map(String)
        const scopeLabel = csScope === 'ALL' ? 'All Trips' : csScope === 'INTRA_STATE' ? 'Local' : 'Out-station'
        if (format === 'csv') {
          triggerCsvDownload(headers, [...csvRows, totalRow], `client-trip-summary-${startDate}-${endDate}.csv`)
        } else {
          await downloadTablePdf('Client Trip Summary', `${startDate} to ${endDate} · ${scopeLabel} · ${rows.length} clients`, headers, csvRows.map(r => r.map(String)), `client-trip-summary-${startDate}-${endDate}.pdf`, totalRow)
        }
      } else if (tab === 'trip-summary') {
        const rows = filteredTripSummaryRows
        if (format === 'csv') {
          const header = ['#', 'Order No.', 'Client', 'Order Created', 'Material', 'LR No.', 'LR Created', 'Vehicle', 'Scope', 'Assigned At', 'Trip Start', 'Delivery Time', 'Duration (hrs)', 'Driver', 'Status']
          const csvRows = rows.map((r, i) => [
            i + 1, r.orderNumber, r.clientName, fmtDateTime(r.orderCreatedAt) ?? '—', r.material,
            r.lrNumber, fmtDateTime(r.lrCreatedAt) ?? '—', r.registrationNumber,
            (r.vehicleScope ?? '—').replace(/_/g, ' '),
            fmtDateTime(r.vehicleAssignedAt) ?? '—', fmtDateTime(r.tripStartTime) ?? '—',
            fmtDateTime(r.tripEndTime) ?? '—', r.durationHours ?? '—', r.driverName, r.lrStatus,
          ])
          const content = [header, ...csvRows].map(row => row.map(v => `"${v}"`).join(',')).join('\n')
          const a = document.createElement('a')
          a.href = URL.createObjectURL(new Blob([content], { type: 'text/csv' }))
          a.download = `trip-summary-${startDate}-${endDate}.csv`
          a.click()
        } else {
          await downloadTripSummaryPdf(rows, startDate, endDate)
        }
      }
    } catch {
      toast.error('Export failed')
    } finally {
      setDownloading(false)
    }
  }

  // ── Derive filter options from active tab data ──
  const lrRows           = lrRegisterQuery.data?.data ?? []
  const weightRows       = weightDiscrepancyQuery.data?.data ?? []
  const delayedRows      = delayedQuery.data?.data ?? []

  const activeRows: { vehicleRegistrationNumber: string; clientName: string }[] =
    tab === 'lr-register' ? lrRows :
    tab === 'weight-discrepancy' ? weightRows : delayedRows

  const vehicles = Array.from(new Set(
    activeRows.map(r => r.vehicleRegistrationNumber).filter(v => v && v !== '—')
  )).sort()
  const vehicleOptions = [
    { value: 'ALL', label: `All Vehicles (${activeRows.length})` },
    ...vehicles.map(v => ({ value: v, label: v })),
  ]

  const clients = Array.from(new Set(
    lrRows.map(r => r.clientName).filter(Boolean)
  )).sort()
  const clientOptions = [
    { value: 'ALL', label: `All Clients (${lrRows.length})` },
    ...clients.map(c => ({ value: c, label: c })),
  ]

  const orders = Array.from(new Set(lrRows.map(r => r.orderNumber).filter(Boolean))).sort()
  const orderOptions = [
    { value: 'ALL', label: `All Orders (${lrRows.length})` },
    ...orders.map(o => ({ value: o, label: o })),
  ]

  // ── Apply filters ──
  const filteredLrRows = lrRows.filter(r =>
    (clientFilter === 'ALL' || r.clientName === clientFilter) &&
    (vehicleFilter === 'ALL' || r.vehicleRegistrationNumber === vehicleFilter) &&
    (orderFilter === 'ALL' || r.orderNumber === orderFilter)
  )
  const filteredWeightRows = weightRows.filter(r =>
    vehicleFilter === 'ALL' || r.vehicleRegistrationNumber === vehicleFilter
  )
  const filteredDelayedRows = delayedRows.filter(r =>
    vehicleFilter === 'ALL' || r.vehicleRegistrationNumber === vehicleFilter
  )

  const clientSummaryRows = clientSummaryQuery.data?.data ?? []
  const csClients = Array.from(new Set(clientSummaryRows.map(r => r.clientName).filter(Boolean))).sort()
  const csClientOptions = [
    { value: 'ALL', label: `All Clients (${clientSummaryRows.length})` },
    ...csClients.map(c => ({ value: c, label: c })),
  ]
  const filteredClientSummaryRows = clientSummaryRows.filter(r =>
    clientFilter === 'ALL' || r.clientName === clientFilter
  )

  const allTripSummaryRows = tripSummaryQuery.data?.data ?? []
  const tsClients = Array.from(new Set(allTripSummaryRows.map(r => r.clientName).filter(Boolean))).sort()
  const tsClientOptions = tsClients.map(c => ({ value: c, label: c }))
  const tsOrders = Array.from(new Set(allTripSummaryRows.map(r => r.orderNumber).filter(Boolean))).sort()
  const tsOrderOptions = tsOrders.map(o => ({ value: o, label: o }))
  const tsStatuses = Array.from(new Set(allTripSummaryRows.map(r => r.lrStatus).filter(Boolean))).sort()
  const tsStatusOptions = tsStatuses.map(s => ({ value: s, label: s.replace(/_/g, ' ') }))
  const filteredTripSummaryRows = allTripSummaryRows.filter(r =>
    (tsClientFilters.length === 0 || tsClientFilters.includes(r.clientName)) &&
    (tsOrderFilters.length === 0 || tsOrderFilters.includes(r.orderNumber)) &&
    (tsStatusFilters.length === 0 || tsStatusFilters.includes(r.lrStatus))
  )

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Trip Reports</h1>
        <p className="text-sm text-gray-500 mt-0.5">LR register, weight discrepancy & delayed deliveries</p>
      </div>

      {/* Tab bar */}
      <div className="flex gap-1 bg-white border rounded-xl p-1.5">
        {TABS.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            onClick={() => handleTabChange(key)}
            className={cn(
              'flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors',
              tab === key
                ? 'bg-feros-navy text-white shadow-sm'
                : 'text-gray-600 hover:bg-gray-100'
            )}
          >
            <Icon size={15} />
            {label}
          </button>
        ))}
      </div>

      {/* Controls card */}
      <div className="bg-white border rounded-xl p-4 flex flex-wrap items-end gap-4">
        {/* Trip Summary filters */}
        {tab === 'trip-summary' && (
          <>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Client</label>
              <MultiSelect
                values={tsClientFilters}
                onValuesChange={setTsClientFilters}
                options={tsClientOptions}
                placeholder="All Clients"
                className="w-48"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Order No.</label>
              <MultiSelect
                values={tsOrderFilters}
                onValuesChange={setTsOrderFilters}
                options={tsOrderOptions}
                placeholder="All Orders"
                className="w-48"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Status</label>
              <MultiSelect
                values={tsStatusFilters}
                onValuesChange={setTsStatusFilters}
                options={tsStatusOptions}
                placeholder="All Statuses"
                className="w-44"
              />
            </div>
          </>
        )}

        {/* Client Summary filters */}
        {tab === 'client-summary' && (
          <>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Client</label>
              <SearchableSelect
                value={clientFilter}
                onValueChange={setClientFilter}
                options={csClientOptions}
                className="w-52"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Trip Scope</label>
              <select
                value={csScope}
                onChange={e => setCsScope(e.target.value as 'ALL' | 'INTRA_STATE' | 'INTER_STATE')}
                className="h-9 rounded-md border border-gray-300 px-3 text-sm bg-white w-44"
              >
                <option value="ALL">All Trips</option>
                <option value="INTRA_STATE">Local (same state)</option>
                <option value="INTER_STATE">Out-station (inter-state)</option>
              </select>
            </div>
          </>
        )}

        {/* Vehicle filter — detail tabs only */}
        {tab !== 'client-summary' && tab !== 'trip-summary' && tab !== 'vehicle-summary' && (
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Vehicle</label>
            <SearchableSelect
              value={vehicleFilter}
              onValueChange={setVehicleFilter}
              options={vehicleOptions}
              className="w-52"
            />
          </div>
        )}

        {/* Client filter — only on LR Register */}
        {tab === 'lr-register' && (
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Client</label>
            <SearchableSelect
              value={clientFilter}
              onValueChange={setClientFilter}
              options={clientOptions}
              className="w-44"
            />
          </div>
        )}

        {/* Order filter — only on LR Register */}
        {tab === 'lr-register' && (
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Order No.</label>
            <SearchableSelect
              value={orderFilter}
              onValueChange={setOrderFilter}
              options={orderOptions}
              className="w-44"
            />
          </div>
        )}

        {/* Threshold filter — only on Delayed Deliveries */}
        {tab === 'delayed-deliveries' && (
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Min. Days in Transit</label>
            <select
              value={thresholdDays}
              onChange={e => setThresholdDays(Number(e.target.value))}
              className="h-9 border rounded-md px-2 text-sm"
            >
              {[1, 2, 3, 5, 7, 10, 14].map(d => (
                <option key={d} value={d}>{d}+ days</option>
              ))}
            </select>
          </div>
        )}

        {/* Period presets */}
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Period</label>
          <div className="flex gap-1">
            {(['today', 'this-week', 'this-month', 'custom'] as DatePreset[]).map(p => (
              <button
                key={p}
                onClick={() => applyPreset(p)}
                className={cn(
                  'px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border',
                  preset === p ? 'bg-feros-navy text-white border-feros-navy' : 'bg-white text-gray-600 hover:border-gray-400'
                )}
              >
                {p === 'today' ? 'Today' : p === 'this-week' ? 'This Week' : p === 'this-month' ? 'This Month' : 'Custom'}
              </button>
            ))}
          </div>
        </div>

        {preset === 'custom' && (
          <div className="flex items-end gap-2">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">From</label>
              <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)}
                className="w-36 h-9 border rounded-md px-2 text-sm" />
            </div>
            <span className="pb-2 text-gray-400 text-sm">→</span>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">To</label>
              <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)}
                className="w-36 h-9 border rounded-md px-2 text-sm" />
            </div>
          </div>
        )}
        {preset !== 'custom' && (
          <div className="pb-1 text-xs text-gray-400">{startDate} → {endDate}</div>
        )}

        {/* Download buttons */}
        <div className="ml-auto flex items-end gap-2">
          <Button variant="outline" size="sm" disabled={downloading} onClick={() => handleDownload('csv')} className="gap-1.5">
            <Download size={14} />CSV
          </Button>
          <Button variant="outline" size="sm" disabled={downloading} onClick={() => handleDownload('pdf')} className="gap-1.5">
            <Download size={14} />PDF
          </Button>
        </div>
      </div>

      {/* Status cards — LR Register only */}
      {tab === 'lr-register' && !lrRegisterQuery.isLoading && (
        <TripStatusCards rows={filteredLrRows} />
      )}

      {/* Tables */}
      {tab === 'lr-register'        && <LrRegisterTable        rows={filteredLrRows}                              loading={lrRegisterQuery.isLoading} />}
      {tab === 'weight-discrepancy' && <WeightDiscrepancyTable rows={filteredWeightRows}                          loading={weightDiscrepancyQuery.isLoading} />}
      {tab === 'delayed-deliveries' && <DelayedDeliveriesTable rows={filteredDelayedRows}                         loading={delayedQuery.isLoading} />}
      {tab === 'vehicle-summary'    && <VehicleSummaryTable    rows={vehicleSummaryQuery.data?.data ?? []}        loading={vehicleSummaryQuery.isLoading} />}
      {tab === 'client-summary'     && <ClientSummaryTable     rows={filteredClientSummaryRows}                   loading={clientSummaryQuery.isLoading} />}
      {tab === 'trip-summary'       && <TripSummaryTable       rows={filteredTripSummaryRows}                      loading={tripSummaryQuery.isLoading} />}
    </div>
  )
}
