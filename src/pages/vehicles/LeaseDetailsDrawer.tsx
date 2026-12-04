import type { ReactNode } from 'react'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Badge } from '@/components/ui/badge'
import type { LeaseStatus, VehicleLease } from '@/types'
import { cn } from '@/lib/utils'

const STATUS_COLORS: Record<LeaseStatus, string> = {
  DRAFT:  'bg-gray-100 text-gray-600',
  ACTIVE: 'bg-green-50 text-green-700',
  CLOSED: 'bg-slate-100 text-slate-500',
}
const STATUS_LABELS: Record<LeaseStatus, string> = {
  DRAFT: 'Draft', ACTIVE: 'Active', CLOSED: 'Closed',
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-2 border-b border-gray-50 last:border-0">
      <span className="text-sm text-gray-500 shrink-0">{label}</span>
      <span className="text-sm text-gray-900 text-right">{value ?? '—'}</span>
    </div>
  )
}

export default function LeaseDetailsDrawer({ lease, onClose }: { lease: VehicleLease | null; onClose: () => void }) {
  return (
    <Sheet open={!!lease} onOpenChange={v => !v && onClose()}>
      <SheetContent className="w-full sm:max-w-md overflow-y-auto">
        {lease && (
          <>
            <SheetHeader>
              <SheetTitle className="font-mono">{lease.leaseNumber}</SheetTitle>
            </SheetHeader>
            <div className="px-6 py-4 space-y-5">
              <div className="flex items-center gap-2">
                <Badge className={cn('text-xs', STATUS_COLORS[lease.status])}>{STATUS_LABELS[lease.status]}</Badge>
                <span className="text-xs text-gray-400">
                  Created {new Date(lease.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                </span>
              </div>

              <div>
                <Row label="Client" value={lease.clientName} />
                <Row label="Site / Location" value={lease.site} />
                <Row label="Start Date" value={lease.startDate} />
                <Row label="End Date" value={lease.endDate} />
                <Row label="Rate Type" value={lease.rateType === 'MONTHLY' ? 'Per Month' : 'Per Day'} />
                <Row label="Vehicles" value={lease.vehicleCount} />
                <Row label="Shift Duty" value={lease.shiftDuty ? 'Yes' : 'No'} />
                <Row label="Notes" value={lease.notes} />
              </div>

              {lease.shiftDuty && lease.shifts && lease.shifts.length > 0 && (
                <div>
                  <h4 className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-2">Shifts &amp; Crew Cost</h4>
                  <div className="space-y-2">
                    {lease.shifts.map(s => (
                      <div key={s.id} className="rounded-lg border border-gray-100 px-3 py-2 text-sm">
                        <div className="font-medium text-gray-800">Shift {s.shiftNumber}: {s.startTime}–{s.endTime}</div>
                        <div className="flex gap-4 text-xs text-gray-500 mt-1">
                          <span>Driver cost: <span className="font-medium text-gray-700">₹{s.driverPay}</span></span>
                          <span>Cleaner cost: <span className="font-medium text-gray-700">{s.cleanerPay != null ? `₹${s.cleanerPay}` : '—'}</span></span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
