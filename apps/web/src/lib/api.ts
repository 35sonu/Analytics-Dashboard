import axios from 'axios';
import snapshot from './demo-snapshot.json';
import type {
  Stats,
  InvoiceTrend,
  VendorSpend,
  CategorySpend,
  CashOutflow,
  InvoicesResponse,
} from '@/types';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || '';
const VANNA_URL = process.env.NEXT_PUBLIC_VANNA_URL || 'http://localhost:8000';
const staticDemo = process.env.NEXT_PUBLIC_STATIC_DEMO === 'true';

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

const vannaApi = axios.create({
  baseURL: VANNA_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

export const analyticsApi = {
  // Get overview statistics
  getStats: async (): Promise<Stats> => {
    if (staticDemo) return snapshot.stats;
    const { data } = await api.get('/api/stats');
    return data;
  },

  // Get invoice trends
  getInvoiceTrends: async (): Promise<InvoiceTrend[]> => {
    if (staticDemo) return snapshot.invoiceTrends;
    const { data } = await api.get('/api/invoice-trends');
    return data;
  },

  // Get top 10 vendors by spend
  getTopVendors: async (): Promise<VendorSpend[]> => {
    if (staticDemo) return snapshot.vendors;
    const { data } = await api.get('/api/vendors/top10');
    return data;
  },

  // Get spend by category
  getCategorySpend: async (): Promise<CategorySpend[]> => {
    if (staticDemo) return snapshot.categorySpend;
    const { data } = await api.get('/api/invoice-trends/category');
    return data;
  },

  // Get cash outflow forecast
  getCashOutflow: async (): Promise<CashOutflow[]> => {
    if (staticDemo) return snapshot.cashOutflow;
    const { data } = await api.get('/api/invoice-trends/cash-outflow');
    return data;
  },

  // Get invoices with filters
  getInvoices: async (params?: {
    search?: string;
    status?: string;
    page?: number;
    limit?: number;
  }, signal?: AbortSignal): Promise<InvoicesResponse> => {
    if (staticDemo) {
      const { search = '', status, page = 1, limit = 50 } = params || {};
      const query = search.toLowerCase();
      const matches = snapshot.invoices.filter((invoice) =>
        (!status || invoice.status === status) &&
        (invoice.invoiceNumber.toLowerCase().includes(query) ||
          invoice.vendor.name.toLowerCase().includes(query))
      );
      return {
        data: matches.slice((page - 1) * limit, page * limit),
        total: matches.length,
        page,
        limit,
        totalPages: Math.ceil(matches.length / limit),
      };
    }
    const { data } = await api.get('/api/invoices', { params, signal });
    return data;
  },

  // Chat with data
  chatWithData: async (query: string) => {
    const { data } = await vannaApi.post('/api/query', { question: query });
    return data;
  },
};
