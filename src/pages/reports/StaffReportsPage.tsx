import { Spinner } from '@/components/ui/loader'
import { useState } from 'react'
import { HScroll } from '@/components/ui/h-scroll'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Download, UserCheck, Users, Wrench, List, X, BarChart3 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { cn } from '@/lib/utils'
import { reportsApi } from '@/api/reports'
import type { DriverPerformanceRow, CleanerPerformanceRow, TechnicianPerformanceRow, StaffDirectoryRow, StaffRoleStatsResponse } from '@/types'

// ── Date helpers ───────────────────────────────────────────────────────────────
const todayStr = () => new Date().toISOString().split('T')[0]
const thisWeekStart = () => {
  const d = new Date(); const day = d.getDay()
  const diff = d.getDate() - day + (day === 0 ? -6 : 1)
  return new Date(new Date(d).setDate(diff)).toISOString().split('T')[0]
}
const thisMonthStart = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}

const TABS = [
  { key: 'drivers',   label: 'Driver Performance',   icon: UserCheck },
  { key: 'cleaners',  label: 'Cleaner Performance',  icon: Users },
  { key: 'mechanics', label: 'Technician Performance', icon: Wrench },
  { key: 'directory', label: 'Staff Directory',      icon: List },
  { key: 'rolestats', label: 'Role Statistics',      icon: BarChart3 },
] as const
type TabKey = typeof TABS[number]['key']
type DatePreset = 'today' | 'this-week' | 'this-month' | 'custom'

function ReportTable({ headers, rows, loading }: {
  headers: string[]; rows: React.ReactNode[][]; loading: boolean
}) {
  if (loading) return <div className="text-center py-16 text-gray-400 text-sm"><Spinner /></div>
  if (rows.length === 0) return <div className="text-center py-16 text-gray-400 text-sm">No records found for this period</div>
  return (
    <div className="rounded-lg border overflow-hidden">
      <HScroll className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead>
            <tr><th className="px-4 py-3 text-left text-xs font-semibold text-white whitespace-nowrap bg-feros-navy">S.No.</th>{headers.map(h => <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-white whitespace-nowrap bg-feros-navy">{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i} className={i % 2 === 0 ? 'bg-white' : 'bg-slate-50'}>
                <td className="px-4 py-2.5 text-gray-700 whitespace-nowrap">{i + 1}</td>{row.map((cell, j) => <td key={j} className="px-4 py-2.5 text-gray-700 whitespace-nowrap">{cell}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="px-4 py-2 border-t bg-gray-50 text-xs text-gray-500">
          {rows.length} record{rows.length !== 1 ? 's' : ''}
        </div>
      </HScroll>
    </div>
  )
}

const dash = (v: unknown) => (v != null && v !== '' ? String(v) : '—')

function PctBadge({ pct }: { pct?: number }) {
  if (pct == null) return <span className="text-gray-400">—</span>
  const color = pct >= 80 ? 'text-green-700' : pct >= 60 ? 'text-amber-700' : 'text-red-700'
  return <span className={`font-medium ${color}`}>{pct}%</span>
}

function DriverTable({ rows, loading }: { rows: DriverPerformanceRow[]; loading: boolean }) {
  return (
    <ReportTable loading={loading}
      headers={['Driver', 'Trips', 'Weight (T)', 'Delivered', 'On Time', 'On-Time %', 'Present Days', 'Attendance Days', 'Attendance %']}
      rows={rows.map(r => [
        <span className="font-medium text-feros-navy">{r.driverName}</span>,
        <span className="font-medium">{r.totalTrips}</span>,
        dash(r.totalWeight),
        r.deliveredTrips,
        r.onTimeDeliveries,
        <PctBadge pct={r.onTimePct} />,
        r.presentDays,
        r.totalAttendanceDays,
        <PctBadge pct={r.attendancePct} />,
      ])}
    />
  )
}

function CleanerTable({ rows, loading }: { rows: CleanerPerformanceRow[]; loading: boolean }) {
  return (
    <ReportTable loading={loading}
      headers={['Cleaner', 'Trips', 'Weight (T)', 'Present Days', 'Attendance Days', 'Attendance %']}
      rows={rows.map(r => [
        <span className="font-medium text-feros-navy">{r.cleanerName}</span>,
        <span className="font-medium">{r.totalTrips}</span>,
        dash(r.totalWeight),
        r.presentDays,
        r.totalAttendanceDays,
        <PctBadge pct={r.attendancePct} />,
      ])}
    />
  )
}

function MechanicTable({ rows, loading }: { rows: TechnicianPerformanceRow[]; loading: boolean }) {
  return (
    <ReportTable loading={loading}
      headers={['Mechanic', 'Designation', 'Tasks Assigned', 'Completed', 'Mech. Closed', 'In Progress', 'Services', 'Avg Duration']}
      rows={rows.map(r => [
        <span className="font-medium text-feros-navy">{r.technicianName}</span>,
        dash(r.designation),
        <span className="font-medium">{r.tasksAssigned}</span>,
        <span className="text-green-700 font-medium">{r.tasksCompleted}</span>,
        <span className="text-purple-700">{r.tasksTechnicianClosed}</span>,
        <span className="text-orange-600">{r.tasksInProgress}</span>,
        r.servicesWorkedOn,
        r.avgDurationMinutes != null
          ? <span className="text-xs bg-gray-100 text-gray-700 px-1.5 py-0.5 rounded font-medium">{r.avgDurationMinutes} min</span>
          : <span className="text-gray-400">—</span>,
      ])}
    />
  )
}

// Long free-text values (address, photo URL) wrap within a capped width instead of
// stretching the row; everything else relies on the table's horizontal scroll.
const wrap = (v: unknown) =>
  v != null && v !== ''
    ? <span className="inline-block max-w-[220px] whitespace-normal break-words align-top">{String(v)}</span>
    : '—'

function DirectoryTable({ rows, loading }: { rows: StaffDirectoryRow[]; loading: boolean }) {
  return (
    <ReportTable loading={loading}
      headers={[
        'Name', 'Staff No.', 'Role', 'Designation', 'Employment Type', 'Status',
        'Phone', 'Date of Birth', 'Joining Date',
        'Address', 'City', 'State', 'Pincode',
        'Emergency Contact', 'Emergency Phone',
        'Bank Name', 'Bank Branch', 'Account Holder', 'Account Number', 'IFSC Code',
        'Aadhaar Number', 'Aadhaar Name', 'PAN Number',
        'License Number', 'License Expiry',
        'Nominee Name', 'Nominee Relation', 'Nominee DOB', 'Nominee Aadhaar',
        'Salary Type', 'Monthly Salary', 'Allowed Off Days', 'Skip Calendar',
        'Vehicles Access', 'Equipment Access', 'Leases Access',
        'Profile Photo',
      ]}
      rows={rows.map(r => [
        <span className="font-medium text-feros-navy">{r.name}</span>,
        dash(r.staffNo),
        dash(r.role),
        dash(r.designation),
        dash(r.employmentType),
        dash(r.status),
        dash(r.phone),
        dash(r.dateOfBirth),
        dash(r.joiningDate),
        wrap(r.address),
        dash(r.city),
        dash(r.state),
        dash(r.pincode),
        dash(r.emergencyContactName),
        dash(r.emergencyContactPhone),
        dash(r.bankName),
        dash(r.bankBranchName),
        dash(r.accountHolderName),
        dash(r.accountNumber),
        dash(r.ifscCode),
        dash(r.aadharNumber),
        dash(r.aadharName),
        dash(r.panNumber),
        dash(r.licenseNumber),
        dash(r.licenseExpiryDate),
        dash(r.nomineeName),
        dash(r.nomineeRelation),
        dash(r.nomineeDateOfBirth),
        dash(r.nomineeAadharNumber),
        dash(r.salaryType),
        dash(r.monthlySalary),
        dash(r.allowedOffDays),
        dash(r.skipCalendar),
        dash(r.canAccessVehicles),
        dash(r.canAccessEquipment),
        dash(r.canAccessLeases),
        wrap(r.profilePhotoUrl),
      ])}
    />
  )
}

function RoleStatsView({ data, loading }: { data?: StaffRoleStatsResponse; loading: boolean }) {
  const stats = data?.roleStats ?? []
  const joiners = data?.newJoiners ?? []
  const totals = stats.reduce((a, r) => ({
    added: a.added + r.addedThisMonth,
    deactivated: a.deactivated + r.deactivatedThisMonth,
    prev: a.prev + r.totalPreviousMonth,
  }), { added: 0, deactivated: 0, prev: 0 })

  return (
    <div className="space-y-6">
      <ReportTable loading={loading}
        headers={['Role', `Added (${data?.currentMonthLabel ?? ''})`, `Deactivated (${data?.currentMonthLabel ?? ''})`, `Total (${data?.previousMonthLabel ?? ''})`]}
        rows={[
          ...stats.map(r => [
            <span className="font-medium text-feros-navy">{r.role}</span>,
            <span className="text-green-700 font-medium">{r.addedThisMonth}</span>,
            <span className="text-red-700 font-medium">{r.deactivatedThisMonth}</span>,
            <span className="font-medium">{r.totalPreviousMonth}</span>,
          ]),
          ...(stats.length ? [[
            <span className="font-bold text-gray-900">Total</span>,
            <span className="font-bold text-green-700">{totals.added}</span>,
            <span className="font-bold text-red-700">{totals.deactivated}</span>,
            <span className="font-bold text-gray-900">{totals.prev}</span>,
          ]] : []),
        ]}
      />
      <div>
        <h2 className="text-sm font-semibold text-gray-900 mb-2">New Joiners ({data?.currentMonthLabel ?? ''})</h2>
        <DirectoryTable rows={joiners} loading={loading} />
      </div>
    </div>
  )
}

export default function StaffReportsPage() {
  const [tab, setTab]         = useState<TabKey>('drivers')
  const [preset, setPreset]   = useState<DatePreset>('this-month')
  const [startDate, setStartDate] = useState(thisMonthStart())
  const [endDate,   setEndDate]   = useState(todayStr())
  const [downloading, setDownloading] = useState(false)
  const [roleFilter, setRoleFilter] = useState('all')
  const [monthFilter, setMonthFilter] = useState('')   // '' = all, else 'YYYY-MM'
  const [nameSearch, setNameSearch] = useState('')

  function applyPreset(p: DatePreset) {
    setPreset(p)
    if (p === 'today')      { setStartDate(todayStr());       setEndDate(todayStr()) }
    if (p === 'this-week')  { setStartDate(thisWeekStart());  setEndDate(todayStr()) }
    if (p === 'this-month') { setStartDate(thisMonthStart()); setEndDate(todayStr()) }
  }

  const driverQuery = useQuery({
    queryKey: ['report-driver-performance', startDate, endDate],
    queryFn: () => reportsApi.getDriverPerformance(startDate, endDate),
    enabled: tab === 'drivers',
  })
  const cleanerQuery = useQuery({
    queryKey: ['report-cleaner-performance', startDate, endDate],
    queryFn: () => reportsApi.getCleanerPerformance(startDate, endDate),
    enabled: tab === 'cleaners',
  })
  const mechanicQuery = useQuery({
    queryKey: ['report-mechanic-performance', startDate, endDate],
    queryFn: () => reportsApi.getTechnicianPerformance(startDate, endDate),
    enabled: tab === 'mechanics',
  })
  const directoryQuery = useQuery({
    queryKey: ['report-staff-directory'],
    queryFn: () => reportsApi.getStaffDirectory(),
    enabled: tab === 'directory',
  })
  const roleStatsQuery = useQuery({
    queryKey: ['report-staff-role-stats'],
    queryFn: () => reportsApi.getStaffRoleStats(),
    enabled: tab === 'rolestats',
  })

  const driverRows   = driverQuery.data?.data   ?? []
  const cleanerRows  = cleanerQuery.data?.data  ?? []
  const mechanicRows = mechanicQuery.data?.data ?? []
  const directoryRows = directoryQuery.data?.data ?? []
  const roleStatsRows = roleStatsQuery.data?.data

  const roleOptions = [
    { value: 'all', label: 'All Roles' },
    ...Array.from(new Set(directoryRows.map(r => r.role))).sort().map(role => ({ value: role, label: role })),
  ]
  const nameQuery = nameSearch.trim().toLowerCase()
  const filteredDirectoryRows = directoryRows.filter(r => {
    if (roleFilter !== 'all' && r.role !== roleFilter) return false
    if (monthFilter && !(r.joiningDate ?? '').startsWith(monthFilter)) return false
    if (nameQuery) {
      // search name + common identifiers (staff no, phone, account, Aadhaar, IFSC)
      const haystack = [r.name, r.staffNo, r.phone, r.accountNumber, r.aadharNumber, r.panNumber, r.ifscCode]
        .filter(Boolean).join(' ').toLowerCase()
      if (!haystack.includes(nameQuery)) return false
    }
    return true
  })
  const directoryFiltered = roleFilter !== 'all' || monthFilter !== '' || nameSearch !== ''
  const clearDirectoryFilters = () => { setRoleFilter('all'); setMonthFilter(''); setNameSearch('') }

  async function handleDownload(format: 'csv' | 'pdf') {
    setDownloading(true)
    try {
      if (tab === 'drivers')        await reportsApi.exportDriverPerformance(startDate, endDate, format)
      else if (tab === 'cleaners')  await reportsApi.exportCleanerPerformance(startDate, endDate, format)
      else if (tab === 'mechanics') await reportsApi.exportTechnicianPerformance(startDate, endDate, format)
      else if (tab === 'rolestats') await reportsApi.exportStaffRoleStats(format)
      else                          await reportsApi.exportStaffDirectory(format)
    } catch { toast.error('Export failed') }
    finally  { setDownloading(false) }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Staff Performance</h1>
        <p className="text-sm text-gray-500 mt-0.5">Driver and cleaner performance by trip activity and attendance</p>
      </div>

      <div className="flex flex-wrap gap-1 bg-white border rounded-xl p-1.5">
        {TABS.map(({ key, label, icon: Icon }) => (
          <button key={key} onClick={() => setTab(key)}
            className={cn('flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors',
              tab === key ? 'bg-feros-navy text-white shadow-sm' : 'text-gray-600 hover:bg-gray-100'
            )}
          >
            <Icon size={15} />{label}
          </button>
        ))}
      </div>

      <div className="bg-white border rounded-xl p-4 flex flex-wrap items-end gap-4">
        {tab === 'directory' ? (
          <>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Role</label>
              <SearchableSelect value={roleFilter} onValueChange={setRoleFilter}
                options={roleOptions} triggerClassName="w-52 h-9" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Joined Month</label>
              <input type="month" value={monthFilter} onChange={e => setMonthFilter(e.target.value)}
                className="w-44 h-9 border rounded-md px-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Search</label>
              <input type="text" value={nameSearch} onChange={e => setNameSearch(e.target.value)}
                placeholder="Name, staff no, phone, A/C, Aadhaar, PAN…" className="w-64 h-9 border rounded-md px-2 text-sm" />
            </div>
            {directoryFiltered && (
              <Button variant="ghost" size="sm" onClick={clearDirectoryFilters} className="gap-1.5 text-gray-500">
                <X size={14} />Clear
              </Button>
            )}
          </>
        ) : tab === 'rolestats' ? (
          <div className="pb-1 text-xs text-gray-500">
            Added & deactivated for <span className="font-medium">{roleStatsRows?.currentMonthLabel ?? '—'}</span>,
            {' '}headcount as of <span className="font-medium">{roleStatsRows?.previousMonthLabel ?? '—'}</span>
          </div>
        ) : (
          <>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Period</label>
              <div className="flex gap-1">
                {(['today', 'this-week', 'this-month', 'custom'] as DatePreset[]).map(p => (
                  <button key={p} onClick={() => applyPreset(p)}
                    className={cn('px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border',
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
          </>
        )}

        <div className="ml-auto flex items-end gap-2">
          <Button variant="outline" size="sm" disabled={downloading} onClick={() => handleDownload('csv')} className="gap-1.5">
            <Download size={14} />CSV
          </Button>
          <Button variant="outline" size="sm" disabled={downloading} onClick={() => handleDownload('pdf')} className="gap-1.5">
            <Download size={14} />PDF
          </Button>
        </div>
      </div>

      {tab === 'drivers'   && <DriverTable   rows={driverRows}   loading={driverQuery.isLoading} />}
      {tab === 'cleaners'  && <CleanerTable  rows={cleanerRows}  loading={cleanerQuery.isLoading} />}
      {tab === 'mechanics' && <MechanicTable rows={mechanicRows} loading={mechanicQuery.isLoading} />}
      {tab === 'directory' && <DirectoryTable rows={filteredDirectoryRows} loading={directoryQuery.isLoading} />}
      {tab === 'rolestats' && <RoleStatsView data={roleStatsRows} loading={roleStatsQuery.isLoading} />}
    </div>
  )
}
