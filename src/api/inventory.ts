import apiClient from './client'
import type { ApiResponse, SparePart, StockItem, ServicePart, SparePartsTransaction } from '@/types'

export const sparePartsApi = {
  getAll:      () => apiClient.get<ApiResponse<SparePart[]>>('/inventory/spare-parts').then(r => r.data),
  getById:     (id: number) => apiClient.get<ApiResponse<SparePart>>(`/inventory/spare-parts/${id}`).then(r => r.data),
  create:      (data: Partial<SparePart>) => apiClient.post<ApiResponse<SparePart>>('/inventory/spare-parts', data).then(r => r.data),
  update:      (id: number, data: Partial<SparePart>) => apiClient.put<ApiResponse<SparePart>>(`/inventory/spare-parts/${id}`, data).then(r => r.data),
  delete:      (id: number) => apiClient.delete<ApiResponse<void>>(`/inventory/spare-parts/${id}`).then(r => r.data),
  bulkUpload:  (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return apiClient.post<ApiResponse<import('@/types').BulkUploadResult>>('/inventory/spare-parts/bulk-upload', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then(r => r.data)
  },
}

export type BulkInvoiceLineItem = {
  sparePartId: number
  quantity: number
  unitCost?: number
  itemNotes?: string
}

export type BulkInvoiceStockInRequest = {
  supplierName?: string
  invoiceNo?: string
  invoiceDate?: string
  receivedDate?: string
  notes?: string
  items: BulkInvoiceLineItem[]
}

export type BulkInvoiceStockInResponse = {
  totalItems: number
  savedCount: number
  failedCount: number
  saved: { sparePartId: number; partName: string; quantity: number }[]
  failed: { lineIndex: number; sparePartId: number; reason: string }[]
}

export const stockApi = {
  getStock:             () => apiClient.get<ApiResponse<StockItem[]>>('/inventory/stock').then(r => r.data),
  stockIn:              (data: { sparePartId: number; quantity: number; unitCost?: number; supplierName?: string; invoiceNo?: string; invoiceDate?: string; notes?: string }) =>
    apiClient.post<ApiResponse<void>>('/inventory/stock-in', data).then(r => r.data),
  editStockIn:          (transactionId: number, data: { quantity: number; unitCost?: number; supplierName?: string; invoiceNo?: string; invoiceDate?: string; receivedDate?: string; notes?: string }) =>
    apiClient.put<ApiResponse<void>>(`/inventory/transactions/${transactionId}`, data).then(r => r.data),
  stockOut:             (data: { sparePartId: number; quantity: number; type: 'DAMAGE' | 'ADJUSTMENT'; notes?: string }) =>
    apiClient.post<ApiResponse<void>>('/inventory/stock-out', data).then(r => r.data),
  adjustStock:          (sparePartId: number, data: { newQuantity: number; unitCost?: number; reason?: string }) =>
    apiClient.put<ApiResponse<void>>(`/inventory/stock/${sparePartId}/adjust`, data).then(r => r.data),
  bulkInvoiceStockIn:   (data: BulkInvoiceStockInRequest) =>
    apiClient.post<ApiResponse<BulkInvoiceStockInResponse>>('/inventory/stock-in/bulk-invoice', data).then(r => r.data),
  bulkStockIn:          (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return apiClient.post<ApiResponse<import('@/types').BulkUploadResult>>('/inventory/stock-in/bulk-upload', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then(r => r.data)
  },
}

export const servicePartsApi = {
  getPending:       () => apiClient.get<ApiResponse<ServicePart[]>>('/inventory/service-parts/pending').then(r => r.data),
  getByService:     (serviceId: number) => apiClient.get<ApiResponse<ServicePart[]>>(`/inventory/service-parts/service/${serviceId}`).then(r => r.data),
  request:          (serviceId: number, data: { sparePartId: number; quantityRequested: number; taskId?: number }) =>
    apiClient.post<ApiResponse<ServicePart>>(`/inventory/service-parts/service/${serviceId}`, data).then(r => r.data),
  getByTask:        (taskId: number) => apiClient.get<ApiResponse<ServicePart[]>>(`/inventory/service-parts/task/${taskId}`).then(r => r.data),
  approve:          (servicePartId: number, data: { status: string; quantityApproved?: number; rejectionReason?: string }) =>
    apiClient.put<ApiResponse<ServicePart>>(`/inventory/service-parts/${servicePartId}/approve`, data).then(r => r.data),
  remove:           (servicePartId: number) => apiClient.delete<ApiResponse<void>>(`/inventory/service-parts/${servicePartId}`).then(r => r.data),
}

export const inventoryTransactionsApi = {
  getAll:    () => apiClient.get<ApiResponse<SparePartsTransaction[]>>('/inventory/transactions').then(r => r.data),
  getByPart: (sparePartId: number) => apiClient.get<ApiResponse<SparePartsTransaction[]>>(`/inventory/transactions/part/${sparePartId}`).then(r => r.data),
}

// DEF / consumable issue requests — supervisor requests (vehicle only), store-keeper issues the item + qty.
export interface ConsumableRequestItem {
  id: number
  vehicleId: number
  vehicleRegistrationNumber: string
  sparePartId?: number
  sparePartName?: string
  quantityIssued?: number
  requestedById: number
  requestedByName: string
  approvedById?: number
  approvedByName?: string
  status: 'PENDING' | 'ISSUED' | 'REJECTED'
  rejectionReason?: string
  notes?: string
  approvedAt?: string
  createdAt?: string
}

export const consumableRequestsApi = {
  getPending: () =>
    apiClient.get<ApiResponse<ConsumableRequestItem[]>>('/consumable-requests/pending').then(r => r.data),
  getAll: () =>
    apiClient.get<ApiResponse<ConsumableRequestItem[]>>('/consumable-requests').then(r => r.data),
  issue: (id: number, data: { sparePartId: number; quantity: number; notes?: string }) =>
    apiClient.patch<ApiResponse<ConsumableRequestItem>>(`/consumable-requests/${id}/issue`, data).then(r => r.data),
  reject: (id: number, data: { rejectionReason: string }) =>
    apiClient.patch<ApiResponse<ConsumableRequestItem>>(`/consumable-requests/${id}/reject`, data).then(r => r.data),
}
