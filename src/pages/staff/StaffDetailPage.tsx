import { Spinner } from '@/components/ui/loader'
import { useState, useEffect, useRef } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm, type Resolver } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { staffApi } from '@/api/staff'
import { globalMastersApi, tenantMastersApi } from '@/api/masters'
import { toast } from 'sonner'
import { format } from 'date-fns'
import {
  ArrowLeft, Eye, EyeOff, KeyRound, Copy, Plus,
  BadgeCheck, FileText, Pencil, Save, UserCheck, UserX, Users, ExternalLink, Paperclip,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { cn } from '@/lib/utils'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { useAuthStore } from '@/store/authStore'
import type { StaffDocument } from '@/types'

// ── schema ────────────────────────────────────────────────────────────────────
const optionalNum = z.preprocess(
  v => (v === '' || v === null || v === undefined ? undefined : Number(v)),
  z.number().positive().optional()
)

const profileSchema = z.object({
  designationId:         z.coerce.number().min(1, 'Select designation'),
  employmentTypeId:      optionalNum,
  dateOfBirth:           z.string().optional(),
  joiningDate:           z.string().optional(),
  address:               z.string().optional(),
  stateId:               optionalNum,
  cityId:                optionalNum,
  pincode:               z.string().optional(),
  emergencyContactName:  z.string().optional(),
  emergencyContactPhone: z.string().optional(),
  bankName:              z.string().optional(),
  accountNumber:         z.string().optional(),
  ifscCode:              z.string().optional(),
  accountHolderName:     z.string().optional(),
  bankBranchName:        z.string().optional(),
  aadharNumber:          z.string().optional(),
  aadharName:            z.string().optional(),
  // PAN is optional; when given it's normalised to uppercase and must be a valid PAN (ABCDE1234F).
  panNumber:             z.preprocess(
    v => (typeof v === 'string' ? v.trim().toUpperCase() : v),
    z.string().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'Invalid PAN (e.g. ABCDE1234F)').optional().or(z.literal('')),
  ),
  nomineeName:           z.string().optional(),
  nomineeRelation:       z.string().optional(),
  nomineeDateOfBirth:    z.string().optional(),
  nomineeAadharNumber:   z.string().optional(),
  licenseNumber:         z.string().optional(),
  licenseExpiryDate:     z.string().optional(),
  salaryType:            z.enum(['DAILY', 'MONTHLY']).optional(),
  monthlySalary:         z.preprocess(
    v => (v === '' || v === null || v === undefined ? undefined : Number(v)),
    z.number().positive('Must be a positive amount').optional()
  ),
  allowedOffDays:        z.preprocess(
    v => (v === '' || v === null || v === undefined ? undefined : Number(v)),
    z.number().int().min(0, 'Cannot be negative').max(31, 'Cannot exceed 31').optional()
  ),
  skipCalendar:          z.boolean().optional(),
  canAccessVehicles:     z.boolean().optional(),
  canAccessEquipment:    z.boolean().optional(),
  canAccessLeases:       z.boolean().optional(),
})
type ProfileFormData = z.infer<typeof profileSchema>

const docSchema = z.object({
  documentTypeId: z.coerce.number().min(1, 'Select document type'),
  documentNumber: z.string().optional(),
  issueDate:      z.string().optional(),
  expiryDate:     z.string().optional(),
  remarks:        z.string().optional(),
})
type DocFormData = z.infer<typeof docSchema>

// ── pin display ───────────────────────────────────────────────────────────────
function PinDisplay({ pin, onReset, resetting }: {
  pin: string | null
  onReset: () => void
  resetting: boolean
}) {
  const [visible, setVisible] = useState(false)
  return (
    <div className="flex items-center gap-3">
      <span className="font-mono text-lg font-bold text-feros-navy tracking-widest w-14">
        {visible ? (pin ?? '—') : '••••'}
      </span>
      <button
        type="button"
        onClick={() => setVisible(v => !v)}
        className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-feros-navy"
      >
        {visible ? <EyeOff size={15} /> : <Eye size={15} />}
      </button>
      {pin && visible && (
        <button
          type="button"
          onClick={() => { navigator.clipboard.writeText(pin); toast.success('PIN copied!') }}
          className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-feros-navy"
        >
          <Copy size={15} />
        </button>
      )}
      <button
        type="button"
        onClick={onReset}
        disabled={resetting}
        className="ml-1 text-xs text-feros-orange hover:underline flex items-center gap-1 disabled:opacity-50"
      >
        <KeyRound size={12} />
        {resetting ? 'Resetting…' : 'Reset PIN'}
      </button>
    </div>
  )
}

// ── expiry badge ──────────────────────────────────────────────────────────────
function expiryBadge(expiryDate?: string) {
  if (!expiryDate) return null
  const days = Math.ceil((new Date(expiryDate).getTime() - Date.now()) / 86400000)
  if (days < 0)   return <span className="text-xs px-2 py-0.5 rounded-full bg-red-50 text-red-600 font-medium">Expired</span>
  if (days <= 30) return <span className="text-xs px-2 py-0.5 rounded-full bg-orange-50 text-orange-600 font-medium">{days}d left</span>
  return <span className="text-xs px-2 py-0.5 rounded-full bg-green-50 text-green-600 font-medium">Valid</span>
}

// ── documents tab ─────────────────────────────────────────────────────────────
function DocumentsTab({ userId, role }: { userId: number; role: string }) {
  const qc = useQueryClient()
  const [addOpen, setAddOpen] = useState(false)
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const { data: docsRes, isLoading } = useQuery({
    queryKey: ['staff-docs', userId],
    queryFn: () => staffApi.getDocuments(userId),
  })
  const { data: docTypesRes } = useQuery({
    queryKey: ['document-types'],
    queryFn: globalMastersApi.getDocumentTypes,
  })

  const { register, handleSubmit, formState: { errors }, reset } = useForm<DocFormData>({
    resolver: zodResolver(docSchema) as Resolver<DocFormData>,
  })

  const addMutation = useMutation({
    mutationFn: (data: DocFormData & { fileUrl?: string }) => staffApi.addDocument(userId, data),
    onSuccess: () => {
      toast.success('Document added')
      qc.invalidateQueries({ queryKey: ['staff-docs', userId] })
      reset()
      if (fileRef.current) fileRef.current.value = ''
      setAddOpen(false)
    },
    onError: () => toast.error('Failed to add document'),
  })

  const verifyMutation = useMutation({
    mutationFn: (docId: number) => staffApi.verifyDocument(docId, { isVerified: true }),
    onSuccess: () => {
      toast.success('Document verified')
      qc.invalidateQueries({ queryKey: ['staff-docs', userId] })
    },
  })

  const docs: StaffDocument[] = docsRes?.data ?? []
  const staffDocTypes = (docTypesRes?.data ?? []).filter(t => {
    if (t.applicableFor === 'VEHICLE') return false
    if (!t.applicableRoles || t.applicableRoles.length === 0) return true
    return t.applicableRoles.includes(role)
  })

  async function handleSubmitDoc(data: DocFormData) {
    let fileUrl: string | undefined
    const file = fileRef.current?.files?.[0]
    if (file) {
      setUploading(true)
      try {
        const res = await staffApi.uploadDocFile(file)
        fileUrl = res.data?.publicUrl
      } catch {
        toast.error('File upload failed')
        setUploading(false)
        return
      }
      setUploading(false)
    }
    addMutation.mutate({ ...data, fileUrl })
  }

  function handleView(url: string) {
    window.open(url, '_blank')
  }

  function handleClose() {
    reset()
    if (fileRef.current) fileRef.current.value = ''
    setAddOpen(false)
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-gray-500">{docs.length} document{docs.length !== 1 ? 's' : ''}</p>
        <Button size="sm" variant="outline" onClick={() => setAddOpen(true)} className="gap-1 text-xs">
          <Plus size={13} /> Add Document
        </Button>
      </div>

      {isLoading ? (
        <div className="text-center py-10 text-gray-400"><Spinner /></div>
      ) : docs.length === 0 ? (
        <div className="text-center py-10 flex flex-col items-center gap-2 text-gray-400">
          <FileText size={32} className="text-gray-200" />
          <p className="text-sm">No documents added yet</p>
        </div>
      ) : (
        <div className="space-y-2">
          {docs.map(doc => (
            <div key={doc.id} className="flex items-center justify-between p-4 rounded-xl border border-gray-100 bg-gray-50 hover:bg-gray-100 transition-colors">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-white border border-gray-200 flex items-center justify-center">
                  <FileText size={16} className="text-gray-400" />
                </div>
                <div>
                  <p className="text-sm font-medium text-gray-800">{doc.documentTypeName}</p>
                  <p className="text-xs text-gray-500">
                    {doc.documentNumber ?? 'No number'}
                    {doc.expiryDate && ` · Exp: ${format(new Date(doc.expiryDate), 'dd MMM yyyy')}`}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {expiryBadge(doc.expiryDate)}
                {doc.fileUrl && (
                  <button
                    onClick={() => handleView(doc.fileUrl!)}
                    className="flex items-center gap-1 text-xs text-feros-navy hover:underline"
                  >
                    <ExternalLink size={13} /> View
                  </button>
                )}
                {doc.isVerified ? (
                  <span className="flex items-center gap-1 text-xs text-green-600">
                    <BadgeCheck size={14} /> Verified
                  </span>
                ) : (
                  <button
                    onClick={() => verifyMutation.mutate(doc.id)}
                    disabled={verifyMutation.isPending}
                    className="text-xs text-blue-600 hover:underline"
                  >
                    Verify
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add document dialog */}
      <Dialog open={addOpen} onOpenChange={v => !v && handleClose()}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Add Document</DialogTitle></DialogHeader>
          <form onSubmit={handleSubmit(handleSubmitDoc)} className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <Label>Document Type *</Label>
              <select {...register('documentTypeId')} className="w-full h-10 px-3 rounded-md border border-input bg-background text-sm">
                <option value="">Select type</option>
                {staffDocTypes.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              {errors.documentTypeId && <p className="text-red-500 text-xs">{errors.documentTypeId.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label>Document Number</Label>
              <Input placeholder="e.g. DL-1234567890" {...register('documentNumber')} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Issue Date</Label>
                <Input type="date" {...register('issueDate')} />
              </div>
              <div className="space-y-1.5">
                <Label>Expiry Date</Label>
                <Input type="date" {...register('expiryDate')} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Attach File <span className="text-gray-400 font-normal">(PDF, PNG, JPG — max 10 MB)</span></Label>
              <div className="flex items-center gap-2 h-10 px-3 rounded-md border border-input bg-background text-sm cursor-pointer hover:bg-gray-50"
                onClick={() => fileRef.current?.click()}>
                <Paperclip size={14} className="text-gray-400 shrink-0" />
                <span className="text-gray-400 text-xs truncate">Click to choose file…</span>
              </div>
              <input ref={fileRef} type="file" accept=".pdf,.png,.jpg,.jpeg" className="hidden" />
            </div>
            <div className="space-y-1.5">
              <Label>Remarks</Label>
              <Input placeholder="Optional notes" {...register('remarks')} />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="outline" onClick={handleClose}>Cancel</Button>
              <Button type="submit" disabled={addMutation.isPending || uploading} className="bg-feros-navy hover:bg-feros-navy/90 text-white">
                {uploading ? 'Uploading…' : addMutation.isPending ? 'Adding…' : 'Add Document'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ── main page ─────────────────────────────────────────────────────────────────
export function StaffDetailPage() {
  const { userId } = useParams<{ userId: string }>()
  const navigate   = useNavigate()
  const qc         = useQueryClient()
  const uid        = Number(userId)

  const logoUrl        = useAuthStore(s => s.logoUrl)
  const moduleType     = useAuthStore(s => s.moduleType)
  const authRole       = useAuthStore(s => s.role)
  const isSupervisor   = authRole === 'SUPERVISOR'
  const isAdminOrAbove = authRole === 'ADMIN' || authRole === 'SUPER_ADMIN'
  const [roleEdit, setRoleEdit]   = useState('')
  const [nameEdit, setNameEdit]   = useState('')
  const [phoneEdit, setPhoneEdit] = useState('')
  const [searchParams] = useSearchParams()
  const [tab, setTab]               = useState<'info' | 'docs'>(searchParams.get('tab') === 'docs' ? 'docs' : 'info')
  const [selectedState, setSelectedState] = useState<number | undefined>()
  const [currentPin, setCurrentPin] = useState<string | null>(null)
  const [dlg, setDlg]               = useState<{ title: string; desc: string; onOk: () => void } | null>(null)

  // Load this user from the cached users list
  const { data: usersRes } = useQuery({ queryKey: ['users'], queryFn: () => staffApi.getUsers() })
  const user = usersRes?.data?.find(u => u.id === uid)

  // Load profile
  const { data: profileRes, isLoading: profileLoading } = useQuery({
    queryKey: ['staff-profile', uid],
    queryFn: () => staffApi.getByUserId(uid),
    enabled: !!uid,
  })
  const profile = profileRes?.data

  // Masters
  const { data: rolesRes }           = useQuery({ queryKey: ['roles'], queryFn: globalMastersApi.getRoles, enabled: isAdminOrAbove })
  const { data: designationsRes }    = useQuery({ queryKey: ['designations'],     queryFn: tenantMastersApi.getDesignations })
  const { data: employmentTypesRes } = useQuery({ queryKey: ['employment-types'], queryFn: globalMastersApi.getEmploymentTypes })
  const { data: statesRes }          = useQuery({ queryKey: ['states'],           queryFn: globalMastersApi.getStates })
  const { data: citiesRes }          = useQuery({
    queryKey: ['cities', selectedState],
    queryFn: () => globalMastersApi.getCities(selectedState),
    enabled: !!selectedState,
  })

  const { register, handleSubmit, formState: { errors, isDirty }, reset, watch, setValue } = useForm<ProfileFormData>({
    resolver: zodResolver(profileSchema) as Resolver<ProfileFormData>,
  })

  // Seed form when profile loads
  useEffect(() => {
    if (profile) {
      setSelectedState(profile.stateId)
      reset({
        designationId:         profile.designationId ?? ('' as unknown as number),
        employmentTypeId:      profile.employmentTypeId,
        dateOfBirth:           profile.dateOfBirth?.split('T')[0] ?? '',
        joiningDate:           profile.joiningDate?.split('T')[0] ?? '',
        address:               profile.address ?? '',
        stateId:               profile.stateId,
        cityId:                profile.cityId,
        pincode:               profile.pincode ?? '',
        emergencyContactName:  profile.emergencyContactName ?? '',
        emergencyContactPhone: profile.emergencyContactPhone ?? '',
        bankName:              profile.bankName ?? '',
        accountNumber:         profile.accountNumber ?? '',
        ifscCode:              profile.ifscCode ?? '',
        accountHolderName:     profile.accountHolderName ?? '',
        bankBranchName:        profile.bankBranchName ?? '',
        aadharNumber:          profile.aadharNumber ?? '',
        aadharName:            profile.aadharName ?? '',
        panNumber:             profile.panNumber ?? '',
        nomineeName:           profile.nomineeName ?? '',
        nomineeRelation:       profile.nomineeRelation ?? '',
        nomineeDateOfBirth:    profile.nomineeDateOfBirth?.split('T')[0] ?? '',
        nomineeAadharNumber:   profile.nomineeAadharNumber ?? '',
        licenseNumber:         profile.licenseNumber ?? '',
        licenseExpiryDate:     profile.licenseExpiryDate?.split('T')[0] ?? '',
        salaryType:            profile.salaryType ?? 'DAILY',
        monthlySalary:         profile.monthlySalary,
        allowedOffDays:        profile.allowedOffDays,
        skipCalendar:          profile.skipCalendar ?? false,
        canAccessVehicles:     profile.canAccessVehicles ?? true,
        canAccessEquipment:    profile.canAccessEquipment ?? false,
        canAccessLeases:       profile.canAccessLeases ?? false,
      })
    }
  }, [profile, reset])

  // Set pin, role, name and phone edit from user data
  useEffect(() => {
    if (user) {
      setCurrentPin(user.generatedPin ?? null)
      setRoleEdit(user.role)
      setNameEdit(user.name)
      setPhoneEdit(user.phone)
    }
  }, [user])

  const saveMutation = useMutation({
    mutationFn: async (data: ProfileFormData) => {
      const saves: Promise<unknown>[] = [staffApi.upsert(uid, data)]
      const nameChanged  = nameEdit.trim() !== (user?.name ?? '')
      const phoneChanged = phoneEdit.trim() !== (user?.phone ?? '')
      const roleChanged  = isAdminOrAbove && roleEdit && roleEdit !== role
      if (isAdminOrAbove && (nameChanged || phoneChanged || roleChanged)) {
        saves.push(staffApi.updateUser(uid, { name: nameEdit.trim(), phone: phoneEdit.trim(), role: roleEdit || role }))
      }
      return Promise.all(saves)
    },
    onSuccess: () => {
      toast.success('Profile saved')
      qc.invalidateQueries({ queryKey: ['staff-profile', uid] })
      qc.invalidateQueries({ queryKey: ['staff'] })
      qc.invalidateQueries({ queryKey: ['users'] })
    },
    onError: () => toast.error('Failed to save profile'),
  })

  const resetPinMutation = useMutation({
    mutationFn: () => staffApi.resetPin(uid),
    onSuccess: (res) => {
      setCurrentPin(res.data?.pin ?? null)
      qc.invalidateQueries({ queryKey: ['users'] })
      toast.success('PIN reset — share the new PIN with the staff member')
    },
    onError: () => toast.error('Failed to reset PIN'),
  })

  const stateIdWatch = watch('stateId')
  useEffect(() => {
    const val = Number(stateIdWatch)
    if (val) setSelectedState(val)
  }, [stateIdWatch])

  if (!user && !profileLoading) {
    return (
      <div className="flex flex-col items-center justify-center h-64 gap-3 text-gray-400">
        <p>Staff member not found.</p>
        <Button variant="outline" onClick={() => navigate('/staff')}>Back to Staff</Button>
      </div>
    )
  }

  const name       = user?.name ?? profile?.userName ?? '…'
  const role       = user?.role ?? profile?.roleName ?? ''
  const active     = user?.isActive ?? profile?.isActive ?? true
  const isAssigned = user?.isAssigned ?? false

  const toggleStatusMutation = useMutation({
    mutationFn: (newActive: boolean) => staffApi.toggleStatus(uid, newActive),
    onSuccess: () => {
      toast.success(active ? 'Staff deactivated' : 'Staff activated')
      qc.invalidateQueries({ queryKey: ['users'] })
      qc.invalidateQueries({ queryKey: ['staff'] })
    },
    onError: (e: unknown) => {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(msg ?? 'Failed to update status')
    },
  })

  return (
    <div className="space-y-5">

      {/* ── Banner ── */}
      <div className="relative bg-gradient-to-br from-feros-navy via-feros-navy to-blue-900 rounded-xl overflow-hidden">
        <div className="absolute right-0 top-0 bottom-0 w-64 opacity-5 flex items-center justify-end pr-6 pointer-events-none">
          <Users size={180} />
        </div>
        <div className="relative px-6 py-6">
          <div className="flex items-start justify-between gap-4">
            <button
              onClick={() => navigate('/staff')}
              className="flex items-center gap-1.5 text-blue-300 hover:text-white text-sm transition-colors mt-0.5"
            >
              <ArrowLeft size={15} /> Staff
            </button>
            {!isSupervisor && (
              <button
                onClick={() => {
                  const desc = active
                    ? `Deactivate ${name}? They will no longer be able to log in.`
                    : `Activate ${name}?`
                  setDlg({ title: active ? 'Deactivate Staff' : 'Activate Staff', desc, onOk: () => toggleStatusMutation.mutate(!active) })
                }}
                disabled={toggleStatusMutation.isPending}
                className={cn(
                  'flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border transition-colors disabled:opacity-50',
                  active
                    ? 'bg-red-500/20 border-red-400/40 text-red-300 hover:bg-red-500/30'
                    : 'bg-green-500/20 border-green-400/40 text-green-300 hover:bg-green-500/30'
                )}
              >
                {active ? <UserX size={13} /> : <UserCheck size={13} />}
                {toggleStatusMutation.isPending ? '…' : active ? 'Deactivate' : 'Activate'}
              </button>
            )}
          </div>
          <div className="mt-5">
            <div className="flex items-center gap-3 flex-wrap">
              {logoUrl ? (
                <img src={logoUrl} alt="company logo" className="w-11 h-11 object-contain shrink-0" />
              ) : (
                <div className={cn(
                  'w-11 h-11 rounded-full flex items-center justify-center text-white font-bold text-lg shrink-0',
                  active ? 'bg-white/20' : 'bg-white/10'
                )}>
                  {name[0]}
                </div>
              )}
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-2xl font-bold text-white">{name}</h1>
                  <span className={cn(
                    'text-xs px-2 py-0.5 rounded-full font-medium',
                    active ? 'bg-green-500/20 text-green-300 border border-green-400/30' : 'bg-red-500/20 text-red-300 border border-red-400/30'
                  )}>
                    {active ? 'Active' : 'Inactive'}
                  </span>
                  {isAssigned && (
                    <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-orange-500/20 text-orange-300 border border-orange-400/30">
                      On Trip
                    </span>
                  )}
                </div>
                <p className="text-blue-200 text-sm mt-1">{role} · {user?.phone ?? '—'}</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Tabs ── */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="flex border-b border-gray-100">
          {(['info', 'docs'] as const).map(t => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={cn(
                'px-5 py-3.5 text-sm font-medium border-b-2 transition-colors',
                tab === t
                  ? 'border-feros-navy text-feros-navy'
                  : 'border-transparent text-gray-500 hover:text-gray-800 hover:border-gray-200'
              )}
            >
              {t === 'info' ? 'Basic Info' : 'Documents'}
            </button>
          ))}
        </div>

        {/* ── Tab content ── */}
        <div className="p-5">

        {/* ── Basic Info tab ── */}
        {tab === 'info' && (
          <form onSubmit={handleSubmit(d => saveMutation.mutate(d))} className="space-y-6">

          {/* PIN row — hidden for supervisors */}
          {!isSupervisor && (
            <div className="bg-gray-50 rounded-xl p-4 flex items-center justify-between">
              <div>
                <p className="text-xs text-gray-500 uppercase tracking-wide font-medium mb-1">Login PIN</p>
                <PinDisplay
                  pin={currentPin}
                  onReset={() => setDlg({ title: 'Reset PIN', desc: `Reset PIN for ${name}? The old PIN will stop working immediately.`, onOk: () => resetPinMutation.mutate() })}
                  resetting={resetPinMutation.isPending}
                />
              </div>
            </div>
          )}

          {/* Personal */}
          <div className="bg-white rounded-xl border border-gray-100 p-5 space-y-4">
            <p className="text-sm font-semibold text-gray-700 flex items-center gap-2">
              <Pencil size={14} className="text-gray-400" /> Personal Details
            </p>
            {isAdminOrAbove && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>Name</Label>
                  <Input value={nameEdit} onChange={e => setNameEdit(e.target.value)} placeholder="Full name" />
                </div>
                <div className="space-y-1.5">
                  <Label>Phone</Label>
                  <Input value={phoneEdit} onChange={e => setPhoneEdit(e.target.value)} placeholder="10-digit mobile" maxLength={10} />
                </div>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Designation *</Label>
                <select {...register('designationId')} disabled={isSupervisor} className="w-full h-10 px-3 rounded-md border border-input bg-background text-sm disabled:opacity-60 disabled:cursor-not-allowed">
                  <option value="">Select designation</option>
                  {designationsRes?.data?.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
                {errors.designationId && <p className="text-red-500 text-xs">{errors.designationId.message}</p>}
              </div>
              {isAdminOrAbove && (
                <div className="space-y-1.5">
                  <Label>Role</Label>
                  <select
                    value={roleEdit}
                    onChange={e => setRoleEdit(e.target.value)}
                    className="w-full h-10 px-3 rounded-md border border-input bg-background text-sm"
                  >
                    {(rolesRes?.data ?? [])
                      .filter(r => r.name !== 'SUPER_ADMIN' && (authRole === 'SUPER_ADMIN' || r.name !== 'ADMIN'))
                      .map(r => <option key={r.name} value={r.name}>{r.name}</option>)}
                  </select>
                </div>
              )}
              <div className="space-y-1.5">
                <Label>Employment Type</Label>
                <select {...register('employmentTypeId')} disabled={isSupervisor} className="w-full h-10 px-3 rounded-md border border-input bg-background text-sm disabled:opacity-60 disabled:cursor-not-allowed">
                  <option value="">Select type</option>
                  {employmentTypesRes?.data?.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label>Date of Birth</Label>
                <Input type="date" max={new Date().toISOString().split('T')[0]} {...register('dateOfBirth')} disabled={isSupervisor} />
              </div>
              <div className="space-y-1.5">
                <Label>Joining Date</Label>
                <Input type="date" {...register('joiningDate')} disabled={isSupervisor} />
              </div>
              {role === 'DRIVER' && (
                <>
                  <div className="space-y-1.5">
                    <Label>License Number</Label>
                    <Input placeholder="MH1234567890" {...register('licenseNumber')} disabled={isSupervisor} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>License Expiry</Label>
                    <Input type="date" {...register('licenseExpiryDate')} disabled={isSupervisor} />
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Address */}
          <div className="bg-white rounded-xl border border-gray-100 p-5 space-y-4">
            <p className="text-sm font-semibold text-gray-700">Address</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="col-span-2 space-y-1.5">
                <Label>Street Address</Label>
                <Input placeholder="123, Main Street" {...register('address')} disabled={isSupervisor} />
              </div>
              <div className="space-y-1.5">
                <Label>State</Label>
                <SearchableSelect
                  placeholder="Select state"
                  value={watch('stateId') ? String(watch('stateId')) : ''}
                  onValueChange={isSupervisor ? () => {} : v => setValue('stateId', v ? Number(v) : undefined, { shouldValidate: true })}
                  options={(statesRes?.data ?? []).map(s => ({ value: String(s.id), label: s.name }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>City</Label>
                <SearchableSelect
                  placeholder="Select city"
                  value={watch('cityId') ? String(watch('cityId')) : ''}
                  onValueChange={isSupervisor ? () => {} : v => setValue('cityId', v ? Number(v) : undefined, { shouldValidate: true })}
                  options={(citiesRes?.data ?? []).map(c => ({ value: String(c.id), label: c.name }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Pincode</Label>
                <Input placeholder="400001" {...register('pincode')} disabled={isSupervisor} />
              </div>
            </div>
          </div>

          {/* Emergency contact */}
          <div className="bg-white rounded-xl border border-gray-100 p-5 space-y-4">
            <p className="text-sm font-semibold text-gray-700">Emergency Contact</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Name</Label>
                <Input placeholder="Ramesh Kumar" {...register('emergencyContactName')} disabled={isSupervisor} />
              </div>
              <div className="space-y-1.5">
                <Label>Phone</Label>
                <Input placeholder="9876543210" {...register('emergencyContactPhone')} disabled={isSupervisor} />
              </div>
            </div>
          </div>

          {/* Bank */}
          <div className="bg-white rounded-xl border border-gray-100 p-5 space-y-4">
            <p className="text-sm font-semibold text-gray-700">Bank Details</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Bank Name</Label>
                <Input placeholder="SBI" {...register('bankName')} disabled={isSupervisor} />
              </div>
              <div className="space-y-1.5">
                <Label>Account Holder Name</Label>
                <Input {...register('accountHolderName')} disabled={isSupervisor} />
              </div>
              <div className="space-y-1.5">
                <Label>Account Number</Label>
                <Input {...register('accountNumber')} disabled={isSupervisor} />
              </div>
              <div className="space-y-1.5">
                <Label>IFSC Code</Label>
                <Input placeholder="SBIN0001234" {...register('ifscCode')} disabled={isSupervisor} />
              </div>
              <div className="space-y-1.5">
                <Label>Branch Name</Label>
                <Input placeholder="Hyderabad Main" {...register('bankBranchName')} disabled={isSupervisor} />
              </div>
            </div>
          </div>

          {/* Aadhar & Nominee */}
          <div className="bg-white rounded-xl border border-gray-100 p-5 space-y-4">
            <p className="text-sm font-semibold text-gray-700">Aadhar &amp; Nominee</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Aadhar Number</Label>
                <Input placeholder="1234 5678 9012" {...register('aadharNumber')} disabled={isSupervisor} />
              </div>
              <div className="space-y-1.5">
                <Label>Name as per Aadhar</Label>
                <Input {...register('aadharName')} disabled={isSupervisor} />
              </div>
              <div className="space-y-1.5">
                <Label>PAN Number</Label>
                <Input placeholder="ABCDE1234F" className="uppercase" {...register('panNumber')} disabled={isSupervisor} />
                {errors.panNumber && <p className="text-red-500 text-xs">{errors.panNumber.message}</p>}
              </div>
              <div className="space-y-1.5">
                <Label>Nominee Name</Label>
                <Input {...register('nomineeName')} disabled={isSupervisor} />
              </div>
              <div className="space-y-1.5">
                <Label>Nominee Relation</Label>
                <Input placeholder="Spouse" {...register('nomineeRelation')} disabled={isSupervisor} />
              </div>
              <div className="space-y-1.5">
                <Label>Nominee Date of Birth</Label>
                <Input type="date" max={new Date().toISOString().split('T')[0]} {...register('nomineeDateOfBirth')} disabled={isSupervisor} />
              </div>
              <div className="space-y-1.5">
                <Label>Nominee Aadhar Number</Label>
                <Input placeholder="1234 5678 9012" {...register('nomineeAadharNumber')} disabled={isSupervisor} />
              </div>
            </div>
          </div>

          {/* Payroll */}
          {!isSupervisor && <div className="bg-white rounded-xl border border-gray-100 p-5 space-y-4">
            <p className="text-sm font-semibold text-gray-700">Payroll</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Salary Type</Label>
                <div className="flex gap-2 h-10 items-center">
                  {(['DAILY', 'MONTHLY'] as const).map(type => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => {
                        setValue('salaryType', type, { shouldDirty: true })
                        if (type === 'DAILY') setValue('monthlySalary', undefined, { shouldDirty: true })
                      }}
                      className={cn(
                        'px-4 py-1.5 rounded-lg text-sm font-medium border transition-colors',
                        watch('salaryType') === type
                          ? 'bg-feros-navy text-white border-feros-navy'
                          : 'bg-white text-gray-600 border-gray-200 hover:border-gray-400'
                      )}
                    >
                      {type === 'DAILY' ? 'Daily Rate' : 'Monthly Salary'}
                    </button>
                  ))}
                </div>
              </div>
              {watch('salaryType') === 'MONTHLY' && (
                <div className="space-y-1.5">
                  <Label>Monthly Salary (₹)</Label>
                  <Input
                    type="number"
                    min={0}
                    step={1}
                    placeholder="e.g. 18000"
                    {...register('monthlySalary')}
                  />
                  {errors.monthlySalary && <p className="text-red-500 text-xs">{errors.monthlySalary.message}</p>}
                </div>
              )}
              {watch('salaryType') === 'MONTHLY' && (
                <div className="space-y-1.5">
                  <Label>Allowed Off Days / Month</Label>
                  <Input
                    type="number"
                    min={0}
                    max={31}
                    step={1}
                    placeholder="e.g. 4"
                    {...register('allowedOffDays')}
                  />
                  {errors.allowedOffDays && <p className="text-red-500 text-xs">{errors.allowedOffDays.message}</p>}
                </div>
              )}
              {watch('salaryType') === 'MONTHLY' && (
                <div className="flex items-center justify-between rounded-lg border border-gray-200 px-4 py-3 sm:col-span-2">
                  <div>
                    <p className="text-sm font-medium">Skip calendar (no weekly off)</p>
                    <p className="text-xs text-gray-400">On = works all days, Sundays &amp; holidays count. Off = Sundays free.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setValue('skipCalendar', !watch('skipCalendar'), { shouldDirty: true })}
                    className={cn(
                      'relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors',
                      watch('skipCalendar') ? 'bg-feros-navy' : 'bg-gray-200'
                    )}
                  >
                    <span className={cn(
                      'pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform',
                      watch('skipCalendar') ? 'translate-x-5' : 'translate-x-0'
                    )} />
                  </button>
                </div>
              )}
            </div>
            {watch('salaryType') === 'DAILY' && (
              <p className="text-xs text-gray-400">Daily rate is configured on the designation. Override it per-payroll when generating.</p>
            )}
            {watch('salaryType') === 'MONTHLY' && (
              <p className="text-xs text-gray-400">Full pay if offs stay within Allowed Off Days. Absent + leave count as offs; each extra off is deducted at monthly salary ÷ days in month. Skip calendar = Sundays also count.</p>
            )}
          </div>}

          {/* Module Access — BOTH tenants, staff roles that can log in */}
          {moduleType === 'BOTH' && ['ADMIN', 'OFFICE_STAFF', 'SUPERVISOR'].includes(user?.role ?? '') && !isSupervisor && (
            <div className="bg-white rounded-xl border border-gray-100 p-5 space-y-3">
              <p className="text-sm font-semibold text-gray-700">Module Access</p>
              <div className="flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50 px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-blue-900">Vehicle Access</p>
                  <p className="text-xs text-blue-700">Can manage vehicle operations</p>
                </div>
                <button
                  type="button"
                  onClick={() => setValue('canAccessVehicles', !watch('canAccessVehicles'), { shouldDirty: true })}
                  className={cn(
                    'relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors',
                    watch('canAccessVehicles') ? 'bg-feros-navy' : 'bg-gray-200'
                  )}
                >
                  <span className={cn(
                    'pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform',
                    watch('canAccessVehicles') ? 'translate-x-5' : 'translate-x-0'
                  )} />
                </button>
              </div>
              {user?.role === 'SUPERVISOR' && (
                <div className="flex items-center justify-between rounded-lg border border-green-200 bg-green-50 px-4 py-3">
                  <div>
                    <p className="text-sm font-medium text-green-900">Leases Access</p>
                    <p className="text-xs text-green-700">Can manage vehicle leases</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setValue('canAccessLeases', !watch('canAccessLeases'), { shouldDirty: true })}
                    className={cn(
                      'relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors',
                      watch('canAccessLeases') ? 'bg-green-600' : 'bg-gray-200'
                    )}
                  >
                    <span className={cn(
                      'pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform',
                      watch('canAccessLeases') ? 'translate-x-5' : 'translate-x-0'
                    )} />
                  </button>
                </div>
              )}
              <div className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-amber-900">Equipment Access</p>
                  <p className="text-xs text-amber-700">Can be assigned to equipment work orders</p>
                </div>
                <button
                  type="button"
                  onClick={() => setValue('canAccessEquipment', !watch('canAccessEquipment'), { shouldDirty: true })}
                  className={cn(
                    'relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors',
                    watch('canAccessEquipment') ? 'bg-feros-equip-sidebar' : 'bg-gray-200'
                  )}
                >
                  <span className={cn(
                    'pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform',
                    watch('canAccessEquipment') ? 'translate-x-5' : 'translate-x-0'
                  )} />
                </button>
              </div>
            </div>
          )}

          {/* Save button — hidden for supervisors */}
          {!isSupervisor && (
            <div className="flex justify-end pb-6">
              <Button
                type="submit"
                disabled={(!isDirty && roleEdit === role && nameEdit === (user?.name ?? '') && phoneEdit === (user?.phone ?? '')) || saveMutation.isPending}
                className="bg-feros-navy hover:bg-feros-navy/90 text-white gap-2 px-6"
              >
                <Save size={15} />
                {saveMutation.isPending ? 'Saving…' : 'Save Changes'}
              </Button>
            </div>
          )}
        </form>
      )}

        {/* ── Documents tab ── */}
        {tab === 'docs' && (
          <DocumentsTab userId={uid} role={role} />
        )}

        </div>{/* end tab content */}
      </div>{/* end white card */}
      <ConfirmDialog
        open={!!dlg}
        title={dlg?.title ?? ''}
        description={dlg?.desc ?? ''}
        confirmLabel="Confirm"
        variant={dlg?.title?.startsWith('Deactivate') ? 'destructive' : 'default'}
        onConfirm={() => { dlg?.onOk(); setDlg(null) }}
        onCancel={() => setDlg(null)}
      />
    </div>
  )
}
