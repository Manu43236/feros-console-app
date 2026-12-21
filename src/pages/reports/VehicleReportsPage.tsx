import { Spinner } from '@/components/ui/loader'
import { useState } from 'react'
import { HScroll } from '@/components/ui/h-scroll'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Download, Truck, Fuel, Wrench, AlertTriangle, FileText, ClipboardList } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SearchableSelect, MultiSelect } from '@/components/ui/searchable-select'
import { cn } from '@/lib/utils'
import { reportsApi } from '@/api/reports'
import { downloadFleetStatusPdf, downloadTablePdf } from './DailyFleetAttendancePdf'
import type {
  VehicleMasterRow, FleetStatusRow, FleetUtilizationRow, FuelMileageRow,
  BreakdownReportRow, DocumentExpiryRow, MaintenanceServiceRow,
} from '@/types'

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

// ── Fleet Summary date-range presets ─────────────────────────────────────────────
const SUMMARY_RANGES = [
  { value: 'today', label: 'Today',         days: 1 },
  { value: '7',     label: 'Last 7 days',   days: 7 },
  { value: '30',    label: 'Last 30 days',  days: 30 },
  { value: '90',    label: 'Last 90 days',  days: 90 },
  { value: '120',   label: 'Last 120 days', days: 120 },
  { value: '365',   label: 'Last 365 days', days: 365 },
] as const
type SummaryRange = typeof SUMMARY_RANGES[number]['value']
const minusDays = (dateStr: string, n: number) => {
  const d = new Date(dateStr + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() - n)
  return d.toISOString().split('T')[0]
}
function summaryRangeDates(r: SummaryRange): { start: string; end: string; days: number } {
  const days = SUMMARY_RANGES.find(o => o.value === r)!.days
  const end = todayStr()
  return { start: minusDays(end, days - 1), end, days }
}

// ── Tab config ─────────────────────────────────────────────────────────────────
const TABS = [
  { key: 'vehicle-master',  label: 'Vehicle Master',       icon: ClipboardList  },
  { key: 'fleet-status',    label: 'Fleet Status',         icon: Truck          },
  { key: 'fuel-mileage',    label: 'Fuel & Mileage',       icon: Fuel           },
  { key: 'breakdowns',      label: 'Breakdowns',           icon: AlertTriangle  },
  { key: 'doc-expiry',      label: 'Document Expiry',      icon: FileText       },
  { key: 'maintenance',     label: 'Maintenance',          icon: Wrench         },
] as const
type TabKey = typeof TABS[number]['key']
type DatePreset = 'today' | 'this-week' | 'this-month' | 'custom'

// ── Status badges ──────────────────────────────────────────────────────────────
const STATUS_COLORS: Record<string, string> = {
  AVAILABLE:              'bg-green-100 text-green-700',
  ASSIGNED:               'bg-blue-100 text-blue-700',
  ON_TRIP:                'bg-orange-100 text-orange-700',
  IN_REPAIR:              'bg-yellow-100 text-yellow-700',
  'BREAKDOWN IN REPAIR':  'bg-red-100 text-red-700',
  'MAINTENANCE IN REPAIR':'bg-yellow-100 text-yellow-700',
  BREAKDOWN:              'bg-red-100 text-red-700',
  PENDING:                'bg-yellow-100 text-yellow-700',
  IN_PROGRESS:            'bg-blue-100 text-blue-700',
  COMPLETED:              'bg-green-100 text-green-700',
  CANCELLED:              'bg-gray-100 text-gray-600',
  OPEN:                   'bg-red-100 text-red-700',
  RESOLVED:               'bg-green-100 text-green-700',
}
function Badge({ label }: { label: string }) {
  const cls = STATUS_COLORS[label] ?? 'bg-gray-100 text-gray-600'
  return <span className={`px-2 py-0.5 rounded text-xs font-medium ${cls}`}>{label.replace(/_/g, ' ')}</span>
}
function ExpiryBadge({ status }: { status: 'GREEN' | 'AMBER' | 'RED' }) {
  const cls = { GREEN: 'bg-green-100 text-green-700', AMBER: 'bg-amber-100 text-amber-700', RED: 'bg-red-100 text-red-700' }[status]
  return <span className={`px-2 py-0.5 rounded text-xs font-medium ${cls}`}>{status}</span>
}

// ── Generic table ──────────────────────────────────────────────────────────────
function ReportTable({ headers, rows, loading, totals }: {
  headers: string[]
  rows: React.ReactNode[][]
  loading: boolean
  totals?: React.ReactNode[]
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
          {totals && rows.length > 0 && (
            <tfoot>
              <tr className="bg-slate-100 font-semibold text-gray-900 border-t-2 border-feros-navy/30">
                <td className="px-4 py-2.5 whitespace-nowrap">Total</td>
                {totals.map((cell, j) => (
                  <td key={j} className="px-4 py-2.5 whitespace-nowrap tabular-nums">{cell}</td>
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
const fmtDt = (v: string | null) => {
  if (!v) return '—'
  const d = new Date(v)
  return isNaN(d.getTime()) ? '—' : d.toLocaleString('en-IN', {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  })
}
const fmtRupee = (v: number | null) => v != null ? `₹${v.toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '—'

// Days-left threshold below which a document counts as "expiring soon" (amber).
const AMBER_DAYS = 30
const docStatus = (daysLeft: number): 'GREEN' | 'AMBER' | 'RED' =>
  daysLeft < 0 ? 'RED' : daysLeft <= AMBER_DAYS ? 'AMBER' : 'GREEN'
const fmtNum = (v: number | null, dec = 2) => v != null ? v.toLocaleString('en-IN', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : '—'

// Totals helpers: sum nullable numerics; build a sparse per-column totals row.
const sum = (arr: (number | null | undefined)[]) => arr.reduce<number>((a, v) => a + (v ?? 0), 0)
const totalsRow = (len: number, entries: Record<number, React.ReactNode>): React.ReactNode[] =>
  Array.from({ length: len }, (_, i) => entries[i] ?? '')

// Multi-select filter helpers: empty selection = all. csv() feeds server-side exports.
const inFilter = (sel: string[], v: string | null | undefined) => sel.length === 0 || (v != null && sel.includes(v))
const csv = (sel: string[]) => sel.join(',')

// ── Table renderers ────────────────────────────────────────────────────────────
function VehicleMasterTable({ rows, loading }: { rows: VehicleMasterRow[]; loading: boolean }) {
  return <ReportTable
    loading={loading}
    headers={[
      'Vehicle No.', 'Brand', 'Model', 'Type', 'Fuel Type', 'Ownership', 'Status',
      'Capacity (T)', 'GVW', 'Mfg Year', 'Tank Cap.',
      'Chassis No.', 'Engine No.',
      'RC No.', 'RC Expiry', 'Insurance No.', 'Insurance Expiry', 'Permit Expiry', 'Fitness Expiry', 'PUC No.', 'PUC Expiry', 'Road Tax Expiry',
      'Financed', 'Financer', 'Finance From', 'Finance To', 'IoT',
    ]}
    rows={rows.map(r => [
      <span className="font-medium">{r.registrationNumber}</span>,
      dash(r.brand), dash(r.model), dash(r.vehicleType), dash(r.fuelType), dash(r.ownershipType),
      r.currentStatus ? <Badge label={r.currentStatus} /> : <span>—</span>,
      r.capacityInTons != null ? `${r.capacityInTons} T` : '—',
      r.grossVehicleWeight != null ? `${r.grossVehicleWeight} T` : '—',
      dash(r.manufactureYear),
      r.fuelTankCapacity != null ? `${r.fuelTankCapacity} L` : '—',
      dash(r.chassisNumber), dash(r.engineNumber),
      dash(r.rcNumber), dash(r.rcExpiry),
      dash(r.insuranceNumber), dash(r.insuranceExpiry),
      dash(r.permitExpiry), dash(r.fitnessExpiry),
      dash(r.pucNumber), dash(r.pucExpiry),
      dash(r.roadTaxExpiry),
      r.isFinanced
        ? <span className="px-2 py-0.5 rounded text-xs font-medium bg-blue-100 text-blue-700">Yes</span>
        : <span className="px-2 py-0.5 rounded text-xs font-medium bg-gray-100 text-gray-500">No</span>,
      dash(r.financerName),
      dash(r.financeFrom), dash(r.financeTo),
      r.isIot
        ? <span className="px-2 py-0.5 rounded text-xs font-medium bg-green-100 text-green-700">Yes</span>
        : <span className="px-2 py-0.5 rounded text-xs font-medium bg-gray-100 text-gray-500">No</span>,
    ])}
    totals={totalsRow(27, {
      7: `${fmtNum(sum(rows.map(r => r.capacityInTons)), 1)} T`,
      8: `${fmtNum(sum(rows.map(r => r.grossVehicleWeight)), 1)} T`,
      10: `${fmtNum(sum(rows.map(r => r.fuelTankCapacity)), 0)} L`,
      22: `${rows.filter(r => r.isFinanced).length} financed`,
      26: `${rows.filter(r => r.isIot).length} IoT`,
    })}
  />
}

function fleetStatusLabel(r: FleetStatusRow) {
  if (r.currentStatus === 'IN_REPAIR') {
    return r.inRepairType === 'BREAKDOWN' ? 'BREAKDOWN IN REPAIR' : 'MAINTENANCE IN REPAIR'
  }
  return r.currentStatus
}

const scopeLabel = (r: FleetStatusRow) =>
  r.tripScope === 'INTER_STATE' ? 'Inter-State' : r.tripScope === 'INTRA_STATE' ? 'Intra-State' : '—'
const scopeMatch = (r: FleetStatusRow, f: string) => f === 'ALL' || r.tripScope === f

const tyreNum = (s: string) => parseInt(s) || 0

function FleetTable({ rows, loading }: { rows: FleetStatusRow[]; loading: boolean }) {
  const sorted = [...rows].sort((a, b) =>
    (a.vehicleBodyType ?? a.vehicleType ?? '').localeCompare(b.vehicleBodyType ?? b.vehicleType ?? '')
    || tyreNum(a.vehicleType ?? '') - tyreNum(b.vehicleType ?? ''))
  return <ReportTable
    loading={loading}
    headers={['Vehicle No.', 'Tyre Type', 'Body Type', 'Scope', 'Status']}
    rows={sorted.map(r => [
      <span className="font-medium">{r.registrationNumber}</span>,
      dash(r.vehicleType),
      dash(r.vehicleBodyType ?? r.vehicleType),
      scopeLabel(r),
      <Badge label={fleetStatusLabel(r)} />,
    ])}
  />
}


interface FleetTypeAgg {
  vehicleType: string; vehicleBodyType: string; vehicles: number
  assigned: number; inTransit: number; breakdown: number; onLease: number; available: number
}

// Aggregate per-vehicle day-buckets into one row per vehicle type + body type.
function buildFleetUtilAgg(rows: FleetUtilizationRow[]): FleetTypeAgg[] {
  const map = new Map<string, FleetTypeAgg>()
  for (const r of rows) {
    const vt = r.vehicleType ?? '—'
    const bt = r.vehicleBodyType ?? vt
    const key = `${vt}||${bt}`
    if (!map.has(key)) map.set(key, { vehicleType: vt, vehicleBodyType: bt, vehicles: 0, assigned: 0, inTransit: 0, breakdown: 0, onLease: 0, available: 0 })
    const s = map.get(key)!
    s.vehicles++
    s.assigned += r.assignedDays
    s.inTransit += r.inTransitDays
    s.breakdown += r.breakdownDays
    s.onLease += r.onLeaseDays
    s.available += r.availableDays
  }
  return [...map.values()]
    .sort((a, b) => a.vehicleBodyType.localeCompare(b.vehicleBodyType) || tyreNum(a.vehicleType) - tyreNum(b.vehicleType))
}

const fleetTypeMatch = (r: FleetUtilizationRow, f: string) =>
  f === 'ALL' || r.vehicleType === f || r.vehicleBodyType === f

const num = (n: number, cls = 'text-gray-700') =>
  <span className={cn('tabular-nums', cls)}>{n || '—'}</span>

const BUCKET_HEADERS = ['Assigned', 'In-Transit', 'Breakdown/Service', 'On-Lease', 'Available']

// Summary view: aggregate by type by default; drill to per-vehicle rows when a type is picked.
function FleetUtilizationTable({ rows, loading, typeFilter }: { rows: FleetUtilizationRow[]; loading: boolean; typeFilter: string }) {
  const totalDays = rows[0]?.totalDays ?? 0

  if (typeFilter !== 'ALL') {
    const filtered = rows.filter(r => fleetTypeMatch(r, typeFilter))
      .sort((a, b) => (a.vehicleBodyType ?? '').localeCompare(b.vehicleBodyType ?? '')
        || tyreNum(a.vehicleType) - tyreNum(b.vehicleType)
        || a.registrationNumber.localeCompare(b.registrationNumber))
    return <ReportTable
      loading={loading}
      headers={['Vehicle No.', 'Vehicle Type', 'Body Type', 'Overall Days', ...BUCKET_HEADERS]}
      rows={filtered.map(r => [
        <span className="font-medium">{r.registrationNumber}</span>,
        dash(r.vehicleType),
        dash(r.vehicleBodyType ?? r.vehicleType),
        <span className="font-semibold tabular-nums">{r.totalDays}</span>,
        num(r.assignedDays, 'text-blue-700 font-medium'),
        num(r.inTransitDays, 'text-orange-700 font-medium'),
        num(r.breakdownDays, 'text-red-700 font-medium'),
        num(r.onLeaseDays, 'text-purple-700 font-medium'),
        num(r.availableDays, 'text-green-700 font-medium'),
      ])}
      totals={totalsRow(9, {
        3: sum(filtered.map(r => r.totalDays)),
        4: sum(filtered.map(r => r.assignedDays)),
        5: sum(filtered.map(r => r.inTransitDays)),
        6: sum(filtered.map(r => r.breakdownDays)),
        7: sum(filtered.map(r => r.onLeaseDays)),
        8: sum(filtered.map(r => r.availableDays)),
      })}
    />
  }

  const agg = buildFleetUtilAgg(rows)
  return <ReportTable
    loading={loading}
    headers={['Vehicle Type', 'Body Type', 'Vehicles', 'Overall Days', ...BUCKET_HEADERS]}
    rows={agg.map(s => [
      <span className="font-medium">{s.vehicleType}</span>,
      s.vehicleBodyType,
      <span className="font-bold">{s.vehicles}</span>,
      <span className="font-semibold tabular-nums">{s.vehicles * totalDays}</span>,
      num(s.assigned, 'text-blue-700 font-medium'),
      num(s.inTransit, 'text-orange-700 font-medium'),
      num(s.breakdown, 'text-red-700 font-medium'),
      num(s.onLease, 'text-purple-700 font-medium'),
      num(s.available, 'text-green-700 font-medium'),
    ])}
    totals={totalsRow(9, {
      2: sum(agg.map(s => s.vehicles)),
      3: sum(agg.map(s => s.vehicles * totalDays)),
      4: sum(agg.map(s => s.assigned)),
      5: sum(agg.map(s => s.inTransit)),
      6: sum(agg.map(s => s.breakdown)),
      7: sum(agg.map(s => s.onLease)),
      8: sum(agg.map(s => s.available)),
    })}
  />
}

function FuelMileageTable({ rows, loading }: { rows: FuelMileageRow[]; loading: boolean }) {
  const totLitres = sum(rows.map(r => r.totalLitresFilled))
  const totKm = sum(rows.map(r => r.totalKm))
  return <ReportTable
    loading={loading}
    headers={['Vehicle No.', 'Type', 'Fill Ups', 'Total Litres', 'Total Cost', 'Opening KM', 'Closing KM', 'Total KM', 'Mileage (km/L)']}
    rows={rows.map(r => [
      <span className="font-medium">{r.registrationNumber}</span>,
      dash(r.vehicleType), r.fillCount,
      fmtNum(r.totalLitresFilled, 1) + (r.totalLitresFilled != null ? ' L' : ''),
      fmtRupee(r.totalFuelCost),
      fmtNum(r.openingOdometer, 0), fmtNum(r.closingOdometer, 0),
      fmtNum(r.totalKm, 0), fmtNum(r.mileageKmPerLitre),
    ])}
    totals={totalsRow(9, {
      2: sum(rows.map(r => r.fillCount)),
      3: `${fmtNum(totLitres, 1)} L`,
      4: fmtRupee(sum(rows.map(r => r.totalFuelCost))),
      7: fmtNum(totKm, 0),
      8: totLitres > 0 ? fmtNum(totKm / totLitres) : '—',
    })}
  />
}

function BreakdownsTable({ rows, loading }: { rows: BreakdownReportRow[]; loading: boolean }) {
  return <ReportTable
    loading={loading}
    headers={['Vehicle No.', 'Type', 'Date', 'Location', 'Breakdown Type', 'Reason', 'Status', 'Days Lost', 'Reported By']}
    rows={rows.map(r => [
      <span className="font-medium">{r.registrationNumber}</span>,
      dash(r.vehicleType),
      r.breakdownDate ? r.breakdownDate.split('T')[0] : '—',
      dash(r.location), <Badge label={r.breakdownType} />,
      dash(r.reason), <Badge label={r.status} />,
      r.daysLost != null ? r.daysLost : <span className="text-amber-600 font-medium">Ongoing</span>,
      dash(r.reportedBy),
    ])}
    totals={totalsRow(9, {
      7: `${sum(rows.map(r => r.daysLost))} days`,
    })}
  />
}

function DocExpiryTable({ rows, loading }: { rows: DocumentExpiryRow[]; loading: boolean }) {
  return <ReportTable
    loading={loading}
    headers={['Vehicle No.', 'Type', 'Document', 'Doc No.', 'Issue Date', 'Expiry Date', 'Issuer', 'Renewal Cost', 'Days Left', 'Status']}
    rows={rows.map(r => [
      <span className="font-medium">{r.registrationNumber}</span>,
      dash(r.vehicleType), r.documentType,
      dash(r.documentNumber), dash(r.issueDate), r.expiryDate, dash(r.issuerName),
      fmtRupee(r.cost),
      <span className={r.daysLeft < 0 ? 'text-red-600 font-medium' : r.daysLeft <= AMBER_DAYS ? 'text-amber-600 font-medium' : 'text-gray-700'}>
        {r.daysLeft < 0 ? `${Math.abs(r.daysLeft)}d overdue` : `${r.daysLeft}d`}
      </span>,
      <ExpiryBadge status={docStatus(r.daysLeft)} />,
    ])}
    totals={totalsRow(10, {
      7: fmtRupee(sum(rows.map(r => r.cost))),
    })}
  />
}

const MAINT_HEADERS = ['Vehicle No.', 'Vehicle Type', 'Service No.', 'Service Date', 'Completed',
  'Service Type', 'Triggered By', 'Reported By', 'Technician', 'Reason', 'Tasks',
  'Service Cost', 'Parts Cost', 'Spare Parts', 'Total Cost', 'Status', 'Vendor',
  'Next Due KM', 'Raised At', 'Started At', 'Completed At', 'Duration']

function MaintenanceTable({ rows, loading }: { rows: MaintenanceServiceRow[]; loading: boolean }) {
  return <ReportTable
    loading={loading}
    headers={MAINT_HEADERS}
    rows={rows.map(r => [
      <span className="font-medium">{r.registrationNumber}</span>,
      dash(r.vehicleType), dash(r.serviceNumber), dash(r.serviceDate), dash(r.completedDate),
      <Badge label={r.serviceType} />, <Badge label={r.triggeredBy} />,
      dash(r.reportedBy),
      <span className="whitespace-normal max-w-[14rem] inline-block">{dash(r.technician)}</span>,
      <span className="whitespace-normal max-w-[16rem] inline-block">{dash(r.reason)}</span>,
      r.taskCount, fmtRupee(r.serviceCost), fmtRupee(r.sparePartsCost),
      <span className="whitespace-normal max-w-[18rem] inline-block">{dash(r.sparePartsList)}</span>,
      <span className="font-medium">{fmtRupee(r.totalCost)}</span>, <Badge label={r.status} />,
      dash(r.vendorName),
      r.nextServiceDueOdometer != null ? `${r.nextServiceDueOdometer.toLocaleString('en-IN')} km` : '—',
      fmtDt(r.raisedAt), fmtDt(r.startedAt), fmtDt(r.completedAt),
      <span className="font-medium tabular-nums">{dash(r.durationLabel)}</span>,
    ])}
    totals={totalsRow(MAINT_HEADERS.length, {
      10: sum(rows.map(r => r.taskCount)),
      11: fmtRupee(sum(rows.map(r => r.serviceCost))),
      12: fmtRupee(sum(rows.map(r => r.sparePartsCost))),
      14: fmtRupee(sum(rows.map(r => r.totalCost))),
    })}
  />
}


const STATUS_ORDER = ['AVAILABLE', 'ASSIGNED', 'ON_TRIP', 'IN_REPAIR', 'BREAKDOWN', 'ON_LEASE', 'OTHER']

const STATUS_CHIP_COLORS: Record<string, { base: string; active: string }> = {
  AVAILABLE:               { base: 'bg-green-50 text-green-700 border-green-200',    active: 'bg-green-700 text-white border-green-700' },
  ASSIGNED:                { base: 'bg-blue-50 text-blue-700 border-blue-200',       active: 'bg-blue-700 text-white border-blue-700' },
  ON_TRIP:                 { base: 'bg-orange-50 text-orange-700 border-orange-200', active: 'bg-orange-700 text-white border-orange-700' },
  IN_REPAIR_BREAKDOWN:     { base: 'bg-red-50 text-red-700 border-red-200',          active: 'bg-red-700 text-white border-red-700' },
  IN_REPAIR_MAINTENANCE:   { base: 'bg-yellow-50 text-yellow-700 border-yellow-200', active: 'bg-yellow-700 text-white border-yellow-700' },
  BREAKDOWN:               { base: 'bg-red-50 text-red-700 border-red-200',          active: 'bg-red-700 text-white border-red-700' },
  ON_LEASE:                { base: 'bg-purple-50 text-purple-700 border-purple-200', active: 'bg-purple-700 text-white border-purple-700' },
  OTHER:                   { base: 'bg-gray-50 text-gray-600 border-gray-200',       active: 'bg-gray-600 text-white border-gray-600' },
}

// ── Main Page ──────────────────────────────────────────────────────────────────
export default function VehicleReportsPage() {
  const [tab, setTab] = useState<TabKey>('vehicle-master')
  const [preset, setPreset] = useState<DatePreset>('this-month')
  const [startDate, setStartDate] = useState(thisMonthStart())
  const [endDate, setEndDate] = useState(todayStr())
  const [days, setDays] = useState(90)
  const [docTypeFilter, setDocTypeFilter] = useState<string[]>([])
  const [vehicleTypeFilter, setVehicleTypeFilter] = useState<string[]>([])
  const [expiryFrom, setExpiryFrom] = useState('')
  const [expiryTo, setExpiryTo] = useState('')
  const [downloading, setDownloading] = useState(false)
  const [fleetView, setFleetView] = useState<'detail' | 'summary'>('detail')
  const [fleetDate, setFleetDate] = useState(todayStr())
  const [summaryRange, setSummaryRange] = useState<SummaryRange>('today')
  const [summaryTypeFilter, setSummaryTypeFilter] = useState('ALL')
  const [statusFilter, setStatusFilter] = useState('ALL')        // Fleet/Doc chips — single
  const [vmStatus, setVmStatus] = useState<string[]>([])          // Vehicle Master status — multi
  const [scopeFilter, setScopeFilter] = useState('ALL')
  const [vehicleFilter, setVehicleFilter] = useState<string[]>([])
  const [brandFilter, setBrandFilter] = useState<string[]>([])
  const [fuelTypeFilter, setFuelTypeFilter] = useState<string[]>([])
  const [ownershipFilter, setOwnershipFilter] = useState<string[]>([])
  const [iotFilter, setIotFilter] = useState('ALL')
  const [financeFilter, setFinanceFilter] = useState('ALL')
  const [maintTrigger, setMaintTrigger] = useState<string[]>([])   // Maintenance — triggered by (breakdown/scheduled/…)
  const [maintStatus, setMaintStatus] = useState<string[]>([])     // Maintenance — service status
  const [maintTech, setMaintTech] = useState<string[]>([])         // Maintenance — technician

  function handleTabChange(key: TabKey) {
    setTab(key)
    setStatusFilter('ALL')
    setVmStatus([])
    setScopeFilter('ALL')
    setVehicleFilter([])
    setBrandFilter([])
    setFuelTypeFilter([])
    setOwnershipFilter([])
    setIotFilter('ALL')
    setFinanceFilter('ALL')
    setDocTypeFilter([])
    setVehicleTypeFilter([])
    setExpiryFrom('')
    setExpiryTo('')
    setFleetView('detail')
    setSummaryTypeFilter('ALL')
    setMaintTrigger([])
    setMaintStatus([])
    setMaintTech([])
  }

  function applyPreset(p: DatePreset) {
    setPreset(p)
    if (p === 'today')      { setStartDate(todayStr());      setEndDate(todayStr()) }
    if (p === 'this-week')  { setStartDate(thisWeekStart()); setEndDate(todayStr()) }
    if (p === 'this-month') { setStartDate(thisMonthStart()); setEndDate(todayStr()) }
  }

  // ── Queries (only active tab fetches) ──
  const vehicleMasterQuery = useQuery({
    queryKey: ['report-vehicle-master'],
    queryFn: () => reportsApi.getVehicleMaster(),
    enabled: tab === 'vehicle-master',
  })

  const fleetQuery = useQuery({
    queryKey: ['report-fleet-status', fleetDate],
    queryFn: () => reportsApi.getFleetStatus(fleetDate),
    enabled: tab === 'fleet-status',
  })
  const summaryDates = summaryRangeDates(summaryRange)
  const utilizationQuery = useQuery({
    queryKey: ['report-fleet-utilization', summaryDates.start, summaryDates.end],
    queryFn: () => reportsApi.getFleetUtilization(summaryDates.start, summaryDates.end),
    enabled: tab === 'fleet-status' && fleetView === 'summary',
  })
const fuelQuery = useQuery({
    queryKey: ['report-fuel-mileage', startDate, endDate],
    queryFn: () => reportsApi.getFuelMileage(startDate, endDate),
    enabled: tab === 'fuel-mileage',
  })
  const breakdownQuery = useQuery({
    queryKey: ['report-breakdowns', startDate, endDate],
    queryFn: () => reportsApi.getBreakdowns(startDate, endDate),
    enabled: tab === 'breakdowns',
  })
  const docExpiryQuery = useQuery({
    queryKey: ['report-doc-expiry', days],
    queryFn: () => reportsApi.getDocumentExpiry(days),
    enabled: tab === 'doc-expiry',
  })
  const maintenanceQuery = useQuery({
    queryKey: ['report-maintenance', startDate, endDate],
    queryFn: () => reportsApi.getMaintenanceService(startDate, endDate),
    enabled: tab === 'maintenance',
  })


  // ── Document Expiry — client-side filters (shared by chips, table, export) ──
  const docAllRows = docExpiryQuery.data?.data ?? []
  const docFilteredExceptStatus = docAllRows.filter(r =>
    inFilter(vehicleFilter, r.registrationNumber) &&
    inFilter(docTypeFilter, r.documentType) &&
    inFilter(vehicleTypeFilter, r.vehicleType) &&
    (!expiryFrom || r.expiryDate >= expiryFrom) &&
    (!expiryTo || r.expiryDate <= expiryTo) &&
    r.daysLeft <= days
  )
  const docCounts = {
    expired:  docFilteredExceptStatus.filter(r => docStatus(r.daysLeft) === 'RED').length,
    expiring: docFilteredExceptStatus.filter(r => docStatus(r.daysLeft) === 'AMBER').length,
    valid:    docFilteredExceptStatus.filter(r => docStatus(r.daysLeft) === 'GREEN').length,
  }
  const docRows = docFilteredExceptStatus.filter(r =>
    statusFilter === 'ALL' ||
    (statusFilter === 'EXPIRED'  && docStatus(r.daysLeft) === 'RED') ||
    (statusFilter === 'EXPIRING' && docStatus(r.daysLeft) === 'AMBER') ||
    (statusFilter === 'VALID'    && docStatus(r.daysLeft) === 'GREEN')
  )
  const docStatusLabel = (s: string) => s === 'RED' ? 'Expired' : s === 'AMBER' ? 'Expiring' : 'Valid'

  // ── Maintenance & Service — client-side filters (shared by table + export) ──
  const maintAllRows = maintenanceQuery.data?.data ?? []
  const maintRows = maintAllRows.filter(r =>
    inFilter(vehicleFilter, r.registrationNumber) &&
    inFilter(maintTrigger, r.triggeredBy) &&
    inFilter(maintStatus, r.status) &&
    (maintTech.length === 0 || maintTech.some(t => (r.technician ?? '').split(', ').includes(t)))
  )

  // ── Vehicle Master — client-side filters (shared by table + export) ──
  const vmRows = (vehicleMasterQuery.data?.data ?? []).filter(r =>
    inFilter(vmStatus, r.currentStatus) &&
    inFilter(brandFilter, r.brand) &&
    inFilter(fuelTypeFilter, r.fuelType) &&
    inFilter(ownershipFilter, r.ownershipType) &&
    (iotFilter === 'ALL' || (iotFilter === 'YES' ? r.isIot : !r.isIot)) &&
    (financeFilter === 'ALL' || (financeFilter === 'YES' ? r.isFinanced : !r.isFinanced))
  )

  async function handleDownload(format: 'csv' | 'pdf') {
    setDownloading(true)
    try {
      if (tab === 'vehicle-master') await reportsApi.exportVehicleMaster(format, {
        status: csv(vmStatus), brand: csv(brandFilter), fuelType: csv(fuelTypeFilter),
        ownership: csv(ownershipFilter), iot: iotFilter, finance: financeFilter,
      })
      else if (tab === 'fleet-status') {
        const allRows = (fleetQuery.data?.data ?? []).filter(r => scopeMatch(r, scopeFilter))
        const scopeSuffix = scopeFilter === 'ALL' ? '' : ` (${scopeFilter === 'INTER_STATE' ? 'Inter-State' : 'Intra-State'})`
        if (fleetView === 'summary') {
          const utilRows = utilizationQuery.data?.data ?? []
          const periodLabel = summaryRange === 'today'
            ? summaryDates.end
            : `${summaryDates.start} to ${summaryDates.end} (${summaryDates.days} days)`
          let header: string[]
          let dataRows: (string | number)[][]
          if (summaryTypeFilter !== 'ALL') {
            header = ['Vehicle No.', 'Vehicle Type', 'Body Type', 'Overall Days', ...BUCKET_HEADERS]
            dataRows = utilRows.filter(r => fleetTypeMatch(r, summaryTypeFilter))
              .sort((a, b) => (a.vehicleBodyType ?? '').localeCompare(b.vehicleBodyType ?? '')
                || tyreNum(a.vehicleType) - tyreNum(b.vehicleType)
                || a.registrationNumber.localeCompare(b.registrationNumber))
              .map(r => [r.registrationNumber, r.vehicleType ?? '—', r.vehicleBodyType ?? r.vehicleType ?? '—', r.totalDays,
                r.assignedDays, r.inTransitDays, r.breakdownDays, r.onLeaseDays, r.availableDays])
          } else {
            const totalDays = utilRows[0]?.totalDays ?? 0
            header = ['Vehicle Type', 'Body Type', 'Vehicles', 'Overall Days', ...BUCKET_HEADERS]
            dataRows = buildFleetUtilAgg(utilRows).map(s => [s.vehicleType, s.vehicleBodyType, s.vehicles, s.vehicles * totalDays,
              s.assigned, s.inTransit, s.breakdown, s.onLease, s.available])
          }
          const fname = `fleet-utilization-${summaryDates.start}-to-${summaryDates.end}`
          const numCols = summaryTypeFilter !== 'ALL' ? [3, 4, 5, 6, 7, 8] : [2, 3, 4, 5, 6, 7, 8]
          const colSum = (idx: number) => dataRows.reduce((a, row) => a + (Number(row[idx]) || 0), 0)
          const totalRow = header.map((_, i) => numCols.includes(i) ? colSum(i) : '')
          if (format === 'csv') {
            const content = [['S.No', ...header], ...dataRows.map((row, i) => [i + 1, ...row]), ['Total', ...totalRow]].map(row => row.map(v => `"${v}"`).join(',')).join('\n')
            const a = document.createElement('a')
            a.href = URL.createObjectURL(new Blob([content], { type: 'text/csv' }))
            a.download = `${fname}.csv`
            a.click()
          } else {
            await downloadTablePdf('Fleet Utilization', periodLabel, header, dataRows.map(row => row.map(String)), `${fname}.pdf`, totalRow.map(String))
          }
        } else {
          const filtered = allRows.filter(r => {
            if (statusFilter === 'ALL') return true
            if (statusFilter === 'IN_REPAIR_BREAKDOWN') return r.currentStatus === 'IN_REPAIR' && r.inRepairType === 'BREAKDOWN'
            if (statusFilter === 'IN_REPAIR_MAINTENANCE') return r.currentStatus === 'IN_REPAIR' && r.inRepairType !== 'BREAKDOWN'
            return r.currentStatus === statusFilter
          })
          const label = (statusFilter !== 'ALL' ? statusFilter.replace(/_/g, ' ') : 'ALL') + scopeSuffix
          if (format === 'csv') {
            const header = ['#', 'Vehicle No.', 'Tyre Type', 'Body Type', 'Scope', 'Status']
            const csvRows = filtered.map((r, i) => [i + 1, r.registrationNumber, r.vehicleType ?? '—', r.vehicleBodyType ?? r.vehicleType ?? '—', scopeLabel(r), fleetStatusLabel(r)])
            const content = [header, ...csvRows].map(row => row.map(v => `"${v}"`).join(',')).join('\n')
            const a = document.createElement('a')
            a.href = URL.createObjectURL(new Blob([content], { type: 'text/csv' }))
            a.download = `fleet-status-${fleetDate}-${label.toLowerCase().replace(/ /g, '-')}.csv`
            a.click()
          } else {
            await downloadFleetStatusPdf(filtered, label, fleetDate)
          }
        }
      }
      else if (tab === 'fuel-mileage') await reportsApi.exportFuelMileage(startDate, endDate, format, csv(vehicleFilter))
      else if (tab === 'breakdowns') await reportsApi.exportBreakdowns(startDate, endDate, format, csv(vehicleFilter), statusFilter === 'ALL' ? undefined : statusFilter)
      else if (tab === 'doc-expiry') {
        const header = ['Vehicle No.', 'Vehicle Type', 'Document', 'Doc No.', 'Issue Date', 'Expiry Date', 'Issuer', 'Renewal Cost', 'Days Left', 'Status']
        const dataRows = docRows.map(r => [
          r.registrationNumber, r.vehicleType ?? '—', r.documentType, r.documentNumber ?? '—',
          r.issueDate ?? '—', r.expiryDate, r.issuerName ?? '—',
          r.cost != null ? `₹${r.cost.toLocaleString('en-IN')}` : '—',
          r.daysLeft < 0 ? `${Math.abs(r.daysLeft)}d overdue` : `${r.daysLeft}d`,
          docStatusLabel(docStatus(r.daysLeft)),
        ])
        const totalCost = sum(docRows.map(r => r.cost))
        const totalRow = ['', '', '', '', '', '', '', `₹${totalCost.toLocaleString('en-IN')}`, '', '']
        if (format === 'csv') {
          const content = [['S.No', ...header], ...dataRows.map((row, i) => [i + 1, ...row]), ['Total', ...totalRow]].map(row => row.map(v => `"${v}"`).join(',')).join('\n')
          const a = document.createElement('a')
          a.href = URL.createObjectURL(new Blob([content], { type: 'text/csv' }))
          a.download = `document-expiry-${todayStr()}.csv`
          a.click()
        } else {
          await downloadTablePdf('Vehicle Document Expiry Report', `As on ${todayStr()}`, header, dataRows, `document-expiry-${todayStr()}.pdf`, totalRow)
        }
      }
      else if (tab === 'maintenance') {
        // client-side so the on-screen filters (vehicle / triggered-by / status / technician) are honored
        const header = MAINT_HEADERS
        const num = (n: number | null) => n != null ? n.toLocaleString('en-IN') : '0'
        const dataRows = maintRows.map(r => [
          r.registrationNumber, r.vehicleType ?? '—', r.serviceNumber ?? '—', r.serviceDate ?? '—', r.completedDate ?? '—',
          r.serviceType, r.triggeredBy, r.reportedBy ?? '—', r.technician ?? '—', r.reason ?? '—', String(r.taskCount),
          num(r.serviceCost), num(r.sparePartsCost), r.sparePartsList ?? '—', num(r.totalCost),
          r.status, r.vendorName ?? '—',
          r.nextServiceDueOdometer != null ? `${r.nextServiceDueOdometer.toLocaleString('en-IN')} km` : '—',
          fmtDt(r.raisedAt), fmtDt(r.startedAt), fmtDt(r.completedAt), r.durationLabel ?? '—',
        ])
        const totalRow = header.map(() => '')
        totalRow[10] = String(sum(maintRows.map(r => r.taskCount)))
        totalRow[11] = num(sum(maintRows.map(r => r.serviceCost)))
        totalRow[12] = num(sum(maintRows.map(r => r.sparePartsCost)))
        totalRow[14] = num(sum(maintRows.map(r => r.totalCost)))
        const title = `Maintenance & Service — ${startDate} to ${endDate}`
        if (format === 'csv') {
          const content = [['S.No', ...header], ...dataRows.map((row, i) => [i + 1, ...row]), ['Total', ...totalRow]]
            .map(row => row.map(v => `"${v}"`).join(',')).join('\n')
          const a = document.createElement('a')
          a.href = URL.createObjectURL(new Blob([content], { type: 'text/csv' }))
          a.download = `maintenance-service-${startDate}-${endDate}.csv`
          a.click()
        } else {
          await downloadTablePdf(title, '', header, dataRows, `maintenance-service-${startDate}-${endDate}.pdf`, totalRow)
        }
      }
    } catch {
      toast.error('Export failed')
    } finally {
      setDownloading(false)
    }
  }

  const usesDateRange = tab !== 'vehicle-master' && tab !== 'fleet-status' && tab !== 'doc-expiry'

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Vehicle Reports</h1>
        <p className="text-sm text-gray-500 mt-0.5">Fleet analytics and insights</p>
      </div>

      {/* Tab bar */}
      <div className="flex gap-1 flex-wrap bg-white border rounded-xl p-1.5">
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
        {/* Vehicle Master — multi-filter */}
        {tab === 'vehicle-master' && (() => {
          const allRows = vehicleMasterQuery.data?.data ?? []

          const uniqueOptions = (getter: (r: VehicleMasterRow) => string | null) =>
            Array.from(new Set(allRows.map(getter).filter(Boolean) as string[])).sort()
              .map(v => ({ value: v, label: v }))

          const statusCounts = allRows.reduce<Record<string, number>>((acc, r) => {
            if (r.currentStatus) acc[r.currentStatus] = (acc[r.currentStatus] ?? 0) + 1
            return acc
          }, {})
          const statusOptions = [...STATUS_ORDER, ...Object.keys(statusCounts).filter(s => !STATUS_ORDER.includes(s))]
            .filter(s => statusCounts[s] != null)
            .map(s => ({ value: s, label: `${s.replace(/_/g, ' ')} (${statusCounts[s]})` }))

          return (
            <>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Status</label>
                <MultiSelect values={vmStatus} onValuesChange={setVmStatus}
                  options={statusOptions} placeholder={`All (${allRows.length})`} className="w-44" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Brand</label>
                <MultiSelect values={brandFilter} onValuesChange={setBrandFilter}
                  options={uniqueOptions(r => r.brand)} placeholder={`All (${allRows.length})`} className="w-40" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Fuel Type</label>
                <MultiSelect values={fuelTypeFilter} onValuesChange={setFuelTypeFilter}
                  options={uniqueOptions(r => r.fuelType)} placeholder={`All (${allRows.length})`} className="w-36" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Ownership</label>
                <MultiSelect values={ownershipFilter} onValuesChange={setOwnershipFilter}
                  options={uniqueOptions(r => r.ownershipType)} placeholder={`All (${allRows.length})`} className="w-36" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">IoT</label>
                <SearchableSelect value={iotFilter} onValueChange={setIotFilter}
                  options={[{ value: 'ALL', label: 'All' }, { value: 'YES', label: 'Yes' }, { value: 'NO', label: 'No' }]}
                  showSearch={false} className="w-28" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Finance</label>
                <SearchableSelect value={financeFilter} onValueChange={setFinanceFilter}
                  options={[{ value: 'ALL', label: 'All' }, { value: 'YES', label: 'Financed' }, { value: 'NO', label: 'Owned' }]}
                  showSearch={false} className="w-32" />
              </div>
            </>
          )
        })()}

        {/* Fleet Status — Detail/Summary sub-tabs + chip filters */}
        {tab === 'fleet-status' && (() => {
          const allRows = (fleetQuery.data?.data ?? []).filter(r => scopeMatch(r, scopeFilter))
          const counts: Record<string, number> = {}
          for (const r of allRows) {
            if (r.currentStatus === 'IN_REPAIR') {
              const key = r.inRepairType === 'BREAKDOWN' ? 'IN_REPAIR_BREAKDOWN' : 'IN_REPAIR_MAINTENANCE'
              counts[key] = (counts[key] ?? 0) + 1
            } else {
              counts[r.currentStatus] = (counts[r.currentStatus] ?? 0) + 1
            }
          }
          const CHIP_ORDER = ['AVAILABLE', 'ASSIGNED', 'ON_TRIP', 'IN_REPAIR_BREAKDOWN', 'IN_REPAIR_MAINTENANCE', 'BREAKDOWN', 'ON_LEASE', 'OTHER']
          const CHIP_LABELS: Record<string, string> = {
            IN_REPAIR_BREAKDOWN:   'Breakdown In Repair',
            IN_REPAIR_MAINTENANCE: 'In Service',
          }
          const chips = [
            { value: 'ALL', label: 'All', count: allRows.length, colors: { base: 'bg-feros-navy/10 text-feros-navy border-feros-navy/20', active: 'bg-feros-navy text-white border-feros-navy' } },
            ...[...CHIP_ORDER, ...Object.keys(counts).filter(s => !CHIP_ORDER.includes(s))]
              .filter(s => counts[s] != null)
              .map(s => ({ value: s, label: CHIP_LABELS[s] ?? s.replace(/_/g, ' '), count: counts[s], colors: STATUS_CHIP_COLORS[s] ?? { base: 'bg-gray-50 text-gray-600 border-gray-200', active: 'bg-gray-600 text-white border-gray-600' } })),
          ]
          const utilRows = utilizationQuery.data?.data ?? []
          const typeVals = Array.from(new Set(
            utilRows.flatMap(r => [r.vehicleType, r.vehicleBodyType]).filter(Boolean) as string[]
          )).sort()
          const summaryTypeOptions = [
            { value: 'ALL', label: `All Types (${utilRows.length})` },
            ...typeVals.map(v => ({ value: v, label: v })),
          ]
          return (
            <div className="flex flex-col gap-3 w-full">
              {/* Detail / Summary sub-tabs + view-specific controls */}
              <div className="flex gap-4 items-center flex-wrap">
                <div className="flex gap-1">
                  {(['detail', 'summary'] as const).map(v => (
                    <button key={v} onClick={() => setFleetView(v)}
                      className={cn('px-4 py-1.5 rounded-lg text-sm font-medium border transition-colors',
                        fleetView === v ? 'bg-feros-navy text-white border-feros-navy' : 'bg-white text-gray-600 border-gray-300 hover:border-gray-400')}>
                      {v === 'detail' ? 'Detail' : 'Summary'}
                    </button>
                  ))}
                </div>
                {fleetView === 'detail' && <>
                  <div className="flex gap-1 items-center">
                    <span className="text-xs text-gray-500 mr-1">Scope:</span>
                    {([['ALL', 'All'], ['INTER_STATE', 'Inter-State'], ['INTRA_STATE', 'Intra-State']] as const).map(([val, lbl]) => (
                      <button key={val} onClick={() => setScopeFilter(val)}
                        className={cn('px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors',
                          scopeFilter === val ? 'bg-feros-navy text-white border-feros-navy' : 'bg-white text-gray-600 border-gray-300 hover:border-gray-400')}>
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-1 items-center">
                    <span className="text-xs text-gray-500 mr-1">As on:</span>
                    <Input type="date" value={fleetDate} max={todayStr()}
                      onChange={e => setFleetDate(e.target.value || todayStr())} className="w-36" />
                    {fleetDate !== todayStr() && (
                      <button onClick={() => setFleetDate(todayStr())}
                        className="text-xs text-feros-navy underline ml-1">Today</button>
                    )}
                  </div>
                </>}
                {fleetView === 'summary' && <>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">Period</label>
                    <SearchableSelect value={summaryRange} onValueChange={v => setSummaryRange(v as SummaryRange)}
                      options={SUMMARY_RANGES.map(o => ({ value: o.value, label: o.label }))} showSearch={false} className="w-40" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">Vehicle / Body Type</label>
                    <SearchableSelect value={summaryTypeFilter} onValueChange={setSummaryTypeFilter}
                      options={summaryTypeOptions} className="w-48" />
                  </div>
                </>}
              </div>
              {fleetView === 'detail' && fleetDate !== todayStr() && (
                <div className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-3 py-1.5">
                  Historical view — reconstructed from trips, leases, breakdowns &amp; services.
                  Vehicles booked to an order but not yet started that day show as <b>Available</b>.
                </div>
              )}
              {fleetView === 'summary' && (
                <div className="text-xs text-gray-600">
                  {summaryRange === 'today'
                    ? <>Showing <b>{summaryDates.end}</b></>
                    : <>Showing <b>{summaryDates.start}</b> → <b>{summaryDates.end}</b> ({summaryDates.days} days)</>}
                  {summaryTypeFilter !== 'ALL' && <> · per-vehicle for <b>{summaryTypeFilter}</b></>}
                </div>
              )}
              {/* Chip filter — only for detail view */}
              {fleetView === 'detail' && (
                <div className="flex flex-wrap gap-2">
                  {chips.map(c => (
                    <button key={c.value} onClick={() => setStatusFilter(c.value)}
                      className={cn('border rounded-lg px-3 py-1.5 text-center min-w-[80px] transition-colors',
                        statusFilter === c.value ? c.colors.active : c.colors.base)}>
                      <div className="text-xs font-medium opacity-80">{c.label}</div>
                      <div className="text-xl font-bold">{c.count}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        })()}

        {/* Vehicle filter — tabs with date range */}
        {tab !== 'vehicle-master' && tab !== 'fleet-status' && (() => {
          const allRows: { registrationNumber: string }[] =
            tab === 'fuel-mileage' ? (fuelQuery.data?.data ?? []) :
            tab === 'breakdowns'   ? (breakdownQuery.data?.data ?? []).filter(r => statusFilter === 'ALL' || r.status === statusFilter) :
            tab === 'doc-expiry'   ? (docExpiryQuery.data?.data ?? []) :
            (maintenanceQuery.data?.data ?? [])
          const vehicles = Array.from(new Set(allRows.map(r => r.registrationNumber))).sort()
          const vehicleOptions = vehicles.map(v => ({ value: v, label: v }))
          return (
            <>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Vehicle</label>
                <MultiSelect
                  values={vehicleFilter}
                  onValuesChange={setVehicleFilter}
                  options={vehicleOptions}
                  placeholder={`All Vehicles (${allRows.length})`}
                  className="w-52"
                />
              </div>
              {tab === 'breakdowns' && (
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Status</label>
                  <SearchableSelect value={statusFilter} onValueChange={setStatusFilter}
                    options={[
                      { value: 'ALL', label: 'All' },
                      { value: 'REPORTED', label: 'Reported' },
                      { value: 'IN_REPAIR', label: 'In Repair' },
                      { value: 'RESOLVED', label: 'Resolved' },
                      { value: 'VEHICLE_REPLACED', label: 'Vehicle Replaced' },
                    ]} showSearch={false} className="w-40" />
                </div>
              )}
            </>
          )
        })()}

        {/* Maintenance & Service — triggered-by / status / technician */}
        {tab === 'maintenance' && (() => {
          const techOptions = Array.from(new Set(
            maintAllRows.flatMap(r => (r.technician ?? '').split(', ').filter(Boolean))
          )).sort().map(v => ({ value: v, label: v }))
          return (
            <>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Triggered By</label>
                <MultiSelect values={maintTrigger} onValuesChange={setMaintTrigger}
                  options={['SCHEDULED', 'BREAKDOWN', 'ACCIDENT', 'COMPLIANCE', 'WARRANTY']
                    .map(v => ({ value: v, label: v.charAt(0) + v.slice(1).toLowerCase() }))}
                  placeholder="All Types" className="w-40" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Status</label>
                <MultiSelect values={maintStatus} onValuesChange={setMaintStatus}
                  options={[
                    { value: 'OPEN', label: 'Open' },
                    { value: 'IN_PROGRESS', label: 'In Progress' },
                    { value: 'COMPLETED', label: 'Completed' },
                  ]} placeholder="All Statuses" className="w-40" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Technician</label>
                <MultiSelect values={maintTech} onValuesChange={setMaintTech}
                  options={techOptions} placeholder={`All Technicians (${techOptions.length})`} className="w-48" />
              </div>
            </>
          )
        })()}

        {/* Document Expiry — doc-type / vehicle-type / status / due-date / days */}
        {tab === 'doc-expiry' && (() => {
          const uniq = (getter: (r: DocumentExpiryRow) => string | null) =>
            Array.from(new Set(docAllRows.map(getter).filter(Boolean) as string[])).sort()
          return (
            <>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Document Type</label>
                <MultiSelect values={docTypeFilter} onValuesChange={setDocTypeFilter}
                  options={uniq(r => r.documentType).map(v => ({ value: v, label: v }))}
                  placeholder="All Documents" className="w-44" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Vehicle Type</label>
                <MultiSelect values={vehicleTypeFilter} onValuesChange={setVehicleTypeFilter}
                  options={uniq(r => r.vehicleType).map(v => ({ value: v, label: v }))}
                  placeholder="All Types" className="w-36" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Status</label>
                <SearchableSelect value={statusFilter} onValueChange={setStatusFilter}
                  options={[
                    { value: 'ALL', label: 'All' },
                    { value: 'EXPIRED', label: 'Expired' },
                    { value: 'EXPIRING', label: 'Expiring' },
                    { value: 'VALID', label: 'Valid' },
                  ]} showSearch={false} className="w-32" />
              </div>
              <div className="flex items-end gap-2">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Expiry From</label>
                  <Input type="date" value={expiryFrom} onChange={e => setExpiryFrom(e.target.value)} className="w-36" />
                </div>
                <span className="pb-2 text-gray-400 text-sm">→</span>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Expiry To</label>
                  <Input type="date" value={expiryTo} onChange={e => setExpiryTo(e.target.value)} className="w-36" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Within (days)</label>
                <Input
                  type="number" min={1} max={3650} value={days}
                  onChange={e => setDays(Math.max(1, parseInt(e.target.value) || 90))}
                  className="w-24"
                />
              </div>
            </>
          )
        })()}

        {/* Date range reports */}
        {usesDateRange && (
          <>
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
                  <Input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="w-36" />
                </div>
                <span className="pb-2 text-gray-400 text-sm">→</span>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">To</label>
                  <Input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} className="w-36" />
                </div>
              </div>
            )}
            {preset !== 'custom' && (
              <div className="pb-1 text-xs text-gray-400">
                {startDate} → {endDate}
              </div>
            )}
          </>
        )}

        {/* Download buttons */}
        <div className="ml-auto flex items-end gap-2">
          <Button
            variant="outline" size="sm"
            disabled={downloading}
            onClick={() => handleDownload('csv')}
            className="gap-1.5"
          >
            <Download size={14} />
            CSV
          </Button>
          <Button
            variant="outline" size="sm"
            disabled={downloading}
            onClick={() => handleDownload('pdf')}
            className="gap-1.5"
          >
            <Download size={14} />
            PDF
          </Button>
        </div>
      </div>

      {/* Table */}
      {tab === 'vehicle-master' && <VehicleMasterTable
        rows={vmRows}
        loading={vehicleMasterQuery.isLoading}
      />}
      {tab === 'fleet-status' && fleetView === 'detail' && <FleetTable
        rows={(fleetQuery.data?.data ?? []).filter(r => scopeMatch(r, scopeFilter) && (() => {
          if (statusFilter === 'ALL') return true
          if (statusFilter === 'IN_REPAIR_BREAKDOWN') return r.currentStatus === 'IN_REPAIR' && r.inRepairType === 'BREAKDOWN'
          if (statusFilter === 'IN_REPAIR_MAINTENANCE') return r.currentStatus === 'IN_REPAIR' && r.inRepairType !== 'BREAKDOWN'
          return r.currentStatus === statusFilter
        })())}
        loading={fleetQuery.isLoading}
      />}
      {tab === 'fleet-status' && fleetView === 'summary' && <FleetUtilizationTable
        rows={utilizationQuery.data?.data ?? []}
        loading={utilizationQuery.isLoading}
        typeFilter={summaryTypeFilter}
      />}
{tab === 'fuel-mileage'  && <FuelMileageTable rows={(fuelQuery.data?.data ?? []).filter(r => inFilter(vehicleFilter, r.registrationNumber))}        loading={fuelQuery.isLoading} />}
      {tab === 'breakdowns'    && <BreakdownsTable  rows={(breakdownQuery.data?.data ?? []).filter(r => inFilter(vehicleFilter, r.registrationNumber) && (statusFilter === 'ALL' || r.status === statusFilter))}   loading={breakdownQuery.isLoading} />}
      {tab === 'doc-expiry'    && <>
        <div className="flex flex-wrap gap-2 mb-3">
          {([
            { key: 'ALL',      label: 'All',      count: docFilteredExceptStatus.length, base: 'bg-feros-navy/10 text-feros-navy border-feros-navy/20', active: 'bg-feros-navy text-white border-feros-navy' },
            { key: 'EXPIRED',  label: 'Expired',  count: docCounts.expired,  base: 'bg-red-50 text-red-700 border-red-200',       active: 'bg-red-700 text-white border-red-700' },
            { key: 'EXPIRING', label: 'Expiring', count: docCounts.expiring, base: 'bg-amber-50 text-amber-700 border-amber-200', active: 'bg-amber-600 text-white border-amber-600' },
            { key: 'VALID',    label: 'Valid',    count: docCounts.valid,    base: 'bg-green-50 text-green-700 border-green-200', active: 'bg-green-700 text-white border-green-700' },
          ]).map(c => (
            <button key={c.key} onClick={() => setStatusFilter(c.key)}
              className={cn('border rounded-lg px-3 py-1.5 text-center min-w-[84px] transition-colors', statusFilter === c.key ? c.active : c.base)}>
              <div className="text-xs font-medium opacity-80">{c.label}</div>
              <div className="text-xl font-bold">{c.count}</div>
            </button>
          ))}
        </div>
        <DocExpiryTable rows={docRows} loading={docExpiryQuery.isLoading} />
      </>}
      {tab === 'maintenance'   && <MaintenanceTable rows={maintRows} loading={maintenanceQuery.isLoading} />}
    </div>
  )
}
