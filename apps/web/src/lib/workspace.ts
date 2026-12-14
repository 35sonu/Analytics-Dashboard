export interface LineItem {
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
}

export interface Draft {
  invoiceNo: string;
  vendor: string;
  invoiceDate: string;
  dueDate: string | null;
  currency: string;
  subtotal: number | string | null;
  tax: number | string | null;
  total: number | string;
  category: string;
  lineItems: LineItem[];
  paid: boolean;
}

export interface Upload extends Omit<Draft, 'total' | 'vendor' | 'invoiceDate' | 'invoiceNo' | 'currency' | 'category'> {
  id: string;
  fileName: string;
  createdAt: string;
  stage: 'processing' | 'review' | 'failed' | 'confirmed' | 'imported';
  _count?: { imported: number };
  extracted: Partial<Draft> | null;
  invoiceNo: string | null;
  invoiceDate: string | null;
  vendor: string | null;
  currency: string | null;
  category: string | null;
  total: string | null;
}

export interface Filters {
  currency?: string;
  vendor?: string;
  from?: string;
  to?: string;
  status?: string;
}

export interface InvoiceRow {
  product: string | null;
  quantity: string | null;
  city: string | null;
  importId: string | null;
  id: string;
  invoiceNo: string;
  invoiceDate: string;
  dueDate: string | null;
  vendor: string;
  currency: string;
  total: string;
  paid: boolean;
  category: string;
}

export interface DashboardData {
  currencies: string[];
  rows: InvoiceRow[];
  today: string;
}

export interface SavedView {
  id: string;
  name: string;
  filters: Filters;
}

export class WorkspaceError extends Error {
  constructor(public status: number, message: string, public existingId?: string) {
    super(message);
  }
}

export async function workspaceRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch('/api/workspace' + path, { cache: 'no-store', ...init });
  if (response.status === 204) return undefined as T;
  const data = response.headers.get('content-type')?.includes('application/json')
    ? await response.json() : undefined;
  if (!response.ok) {
    throw new WorkspaceError(response.status, data?.error || 'The request failed. Try again.', data?.existingId);
  }
  if (data === undefined) throw new Error('The workspace API returned an unexpected response.');
  return data;
}

export function jsonRequest(body: unknown, method = 'POST'): RequestInit {
  return { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
}

let opening: Promise<void> | undefined;
export function openWorkspace() {
  opening ??= workspaceRequest<void>('/guest', { method: 'POST' }).finally(() => {
    opening = undefined;
  });
  return opening;
}
