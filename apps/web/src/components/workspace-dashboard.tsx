'use client';

import { Activity, CircleDollarSign, Layers3, Package, FileText } from "lucide-react";
import { useEffect, useState, type FormEvent } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';
import { InvoiceTrendsChart } from './charts/invoice-trends-chart';
import { VendorSpendChart } from './charts/vendor-spend-chart';
import { CategorySpendChart } from './charts/category-spend-chart';
import { CashOutflowChart } from './charts/cash-outflow-chart';
import { formatCurrency } from '@/lib/utils';
import { jsonRequest, workspaceRequest, type DashboardData, type Filters, type SavedView } from '@/lib/workspace';

const selector = 'h-10 rounded-md border border-input bg-background px-3 text-sm';

export function WorkspaceDashboard({ onUpload, onSample, sample }: { onUpload: () => void; onSample: () => void; sample: boolean }) {
  const [data, setData] = useState<DashboardData>();
  const [filters, setFilters] = useState<Filters>({});
  const [active, setActive] = useState<Filters>({});
  const [views, setViews] = useState<SavedView[]>([]);
  const [viewId, setViewId] = useState('');
  const [viewName, setViewName] = useState('');
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');

  useEffect(() => {
    workspaceRequest<SavedView[]>('/views').then(setViews).catch((error) => setError(error.message));
  }, []);
  useEffect(() => {
    const request = new AbortController();
    const params = new URLSearchParams(sample ? { dataset: "sample" } : undefined);
    for (const [key, value] of Object.entries(active)) if (value) params.set(key, value);
    setData(undefined);
    workspaceRequest<DashboardData>('/dashboard?' + params, { signal: request.signal }).then(setData).catch((error) => {
      if (!request.signal.aborted) setError(error.message);
    });
    return () => request.abort();
  }, [active, sample]);

  function apply(next: Filters) {
    setFilters(next);
    setActive(next);
    setPage(1);
    setError('');
  }

  async function saveView(event: FormEvent) {
    event.preventDefault();
    setError('');
    const name = viewName.trim();
    if (!name) return;
    try {
      const view = await workspaceRequest<SavedView>('/views', jsonRequest({ name, filters: active }));
      setViews((previous) => [...previous.filter((item) => item.id !== view.id), view].sort((a, b) => a.name.localeCompare(b.name)));
      setViewId(view.id);
      setViewName('');
    } catch (error) {
      setError((error as Error).message);
    }
  }

  async function deleteView() {
    try {
      await workspaceRequest('/views/' + viewId, { method: 'DELETE' });
      setViews((previous) => previous.filter((view) => view.id !== viewId));
      setViewId('');
    } catch (error) {
      setError((error as Error).message);
    }
  }

  const currency = active.currency || data?.currencies[0] || 'USD';
  const rows = data?.rows.filter((row) => row.currency === currency) || [];
  const today = data?.today || '';
  const months: Record<string, { month: string; count: number; total: number }> = {};
  const vendors = new Map<string, { id: string; name: string; total: number; invoiceCount: number }>();
  const categories = new Map<string, number>();
  const weeks = new Map<string, number>();
  const products = new Map<string, { id: string; name: string; total: number; invoiceCount: number }>();
  const cities = new Map<string, number>();
  let units = 0;
  let total = 0;
  let overdue = 0;
  for (const row of rows) {
    const cents = Math.round(Number(row.total) * 100);
    const month = row.invoiceDate.slice(0, 7);
    const trend = months[month] ||= { month, count: 0, total: 0 };
    trend.count += 1;
    trend.total += cents;
    const vendor = vendors.get(row.vendor) || { id: row.vendor, name: row.vendor, total: 0, invoiceCount: 0 };
    vendor.total += cents;
    vendor.invoiceCount += 1;
    if (row.vendor !== 'Unspecified') vendors.set(row.vendor, vendor);
    if (row.product) {
      const product = products.get(row.product) || { id: row.product, name: 'Product ' + row.product, total: 0, invoiceCount: 0 };
      product.total += cents;
      product.invoiceCount += 1;
      products.set(row.product, product);
    }
    if (row.city) cities.set(row.city, (cities.get(row.city) || 0) + cents);
    units += Number(row.quantity || 0);
    categories.set(row.category, (categories.get(row.category) || 0) + cents);
    total += cents;
    const due = row.dueDate?.slice(0, 10);
    if (!row.paid && due) {
      if (due < today) overdue += 1;
      else {
        const date = new Date(due);
        date.setUTCDate(date.getUTCDate() - date.getUTCDay());
        const week = date.toISOString().slice(0, 10);
        weeks.set(week, (weeks.get(week) || 0) + cents);
      }
    }
  }
  const pages = Math.max(1, Math.ceil(rows.length / 10));
  const currencyLabel = (code: string) => code === 'XXX' ? 'Unspecified currency' : code;
  const money = (cents: number) => formatCurrency(cents / 100, currency);
  const hasProducts = rows.some(row => row.product || row.quantity != null);
  const hasCities = cities.size > 0;
  const field = (name: keyof Filters, value: string) => setFilters((previous) => ({ ...previous, [name]: value || undefined }));

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-3xl font-semibold tracking-tight">{sample ? "Sample dashboard" : "Invoice dashboard"}</h2>
        <Button onClick={onUpload}>Upload CSV</Button>
      </header>
      {!sample && data?.rows.length === 0 && !Object.values(active).some(Boolean) && (
        <Card className="border-slate-800 bg-slate-900 text-white shadow-md">
          <CardContent className="space-y-4 p-6 sm:p-8">
            <h3 className="text-xl font-semibold">Start with a CSV</h3>
            <p className="max-w-lg text-sm text-slate-300">Upload invoice data to see trends and ask questions, or explore the sample dataset first.</p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={onUpload}>Upload your CSV</Button>
              <Button variant="outline" className="text-slate-950" onClick={onSample}>Explore sample data</Button>
            </div>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardContent className="space-y-4 p-4">
          <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); apply(filters); }}>
            <label className="grid text-sm">Currency
              <select className={selector} value={filters.currency || ''} onChange={(event) => field('currency', event.target.value)}>
                <option value="">Default currency</option>
                {[...new Set([...(data?.currencies || []), ...(filters.currency ? [filters.currency] : [])])].map((code) =>
                  <option key={code} value={code}>{currencyLabel(code)}</option>)}
              </select>
            </label>
            <label className="grid text-sm">From<Input type="date" value={filters.from || ''} onChange={(event) => field('from', event.target.value)} /></label>
            <label className="grid text-sm">To<Input type="date" value={filters.to || ''} onChange={(event) => field('to', event.target.value)} /></label>
            <label className="grid text-sm">Vendor<Input value={filters.vendor || ''} onChange={(event) => field('vendor', event.target.value)} /></label>
            <label className="grid text-sm">Payment status
              <select className={selector} value={filters.status || ''} onChange={(event) => field('status', event.target.value)}>
                <option value="">All</option><option value="paid">Paid</option>
                <option value="pending">Pending</option><option value="overdue">Overdue</option>
              </select>
            </label>
            <Button type="submit">Apply filters</Button>
          </form>
          <div className="flex flex-wrap items-end gap-3">
            <label className="grid text-sm">Saved views
              <select className={selector} value={viewId} onChange={(event) => {
                const id = event.target.value;
                setViewId(id);
                if (id) apply(views.find((view) => view.id === id)?.filters || {});
              }}>
                <option value="">Choose a view</option>
                {views.map((view) => <option key={view.id} value={view.id}>{view.name}</option>)}
              </select>
            </label>
            {viewId && <Button variant="ghost" onClick={deleteView}>Delete view</Button>}
            <form className="flex flex-wrap items-end gap-2" onSubmit={saveView}>
              <label className="grid text-sm">View name<Input value={viewName} maxLength={80} onChange={(event) => setViewName(event.target.value)} required /></label>
              <Button type="submit" variant="outline">Save current view</Button>
            </form>
          </div>
          {error && <p role="alert" className="text-red-700">{error}</p>}
        </CardContent>
      </Card>
      {!data && !error && <p role="status">Loading dashboard…</p>}
      {data && (
        <>
          <p className="text-sm text-muted-foreground">{currency === 'XXX' ? 'Currency was unspecified in the CSV.' : 'Showing amounts in ' + currency + '.'}</p>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[
              { label: 'Total amount', value: money(total), Icon: CircleDollarSign },
              { label: 'Invoice rows', value: rows.length.toLocaleString(), Icon: FileText },
              ...(hasProducts ? [{ label: 'Units', value: units.toLocaleString(), Icon: Package }] : []),
              { label: 'Overdue invoices', value: overdue, Icon: Activity },
              { label: 'Upcoming payments', value: money([...weeks.values()].reduce((sum, value) => sum + value, 0)), Icon: Layers3 },
            ].map(({ label, value, Icon }) => (
              <Card key={label}><CardContent className="relative p-5"><p className="pr-9 text-sm font-medium text-slate-600">{label}</p>
                <Icon className="absolute right-5 top-5 h-5 w-5 text-teal-700" aria-hidden />
                <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight">{value}</p></CardContent></Card>
            ))}
          </div>
          {!!rows.length && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card><CardHeader><CardTitle>Invoice trends</CardTitle></CardHeader><CardContent>
                <InvoiceTrendsChart currency={currency} data={Object.values(months).sort((a, b) => a.month.localeCompare(b.month))
                  .map((row) => ({ ...row, total: row.total / 100 }))} />
              </CardContent></Card>
              <Card><CardHeader><CardTitle>{products.size ? 'Top products by amount' : 'Vendor spend'}</CardTitle></CardHeader><CardContent>
                <VendorSpendChart currency={currency} data={[...(products.size ? products : vendors).values()].sort((a, b) => b.total - a.total).slice(0, 10)
                  .map((row) => ({ ...row, total: row.total / 100 }))} />
              </CardContent></Card>
              <Card><CardHeader><CardTitle>{hasCities ? 'Top cities by amount' : 'Spend by category'}</CardTitle></CardHeader><CardContent>
                <CategorySpendChart currency={currency} data={[...(hasCities ? cities : categories)].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([category, total]) => ({ category, total: total / 100 }))} />
              </CardContent></Card>
              <Card><CardHeader><CardTitle>Upcoming payments</CardTitle></CardHeader><CardContent>
                {weeks.size > 0 ? <CashOutflowChart currency={currency} data={[...weeks].sort(([a], [b]) => a.localeCompare(b))
                  .map(([week, total]) => ({ week, total: total / 100 }))} /> : <p>No upcoming payments.</p>}
              </CardContent></Card>
            </div>
          )}
          <Card><CardHeader><CardTitle>Confirmed invoices</CardTitle></CardHeader><CardContent className="space-y-3">
            {rows.length === 0 ? <p>No confirmed invoices match this view.</p> : (
              <Table>
                <TableHeader><TableRow>{['Invoice', 'Vendor', ...(hasProducts ? ['Product', 'Quantity'] : []), ...(hasCities ? ['City'] : []), 'Date', 'Due date', 'Total', 'Status'].map((label) =>
                  <TableHead key={label}>{label}</TableHead>)}</TableRow></TableHeader>
                <TableBody>{rows.slice((page - 1) * 10, page * 10).map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>{row.invoiceNo}</TableCell><TableCell>{row.vendor}</TableCell>
                    {hasProducts && <><TableCell>{row.product || "-"}</TableCell><TableCell>{row.quantity || "-"}</TableCell></>}
                    {hasCities && <TableCell>{row.city || "-"}</TableCell>}
                    <TableCell>{row.invoiceDate.slice(0, 10)}</TableCell><TableCell>{row.dueDate?.slice(0, 10) || '—'}</TableCell>
                    <TableCell>{formatCurrency(Number(row.total), currency)}</TableCell>
                    <TableCell>{row.paid ? 'Paid' : row.dueDate && row.dueDate.slice(0, 10) < today ? 'Overdue' : row.importId && !row.dueDate ? 'Unspecified' : 'Pending'}</TableCell>
                  </TableRow>
                ))}</TableBody>
              </Table>
            )}
            {pages > 1 && <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm">Page {page} of {pages}</p>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
                <Button size="sm" variant="outline" disabled={page === pages} onClick={() => setPage(page + 1)}>Next</Button>
              </div>
            </div>}
          </CardContent></Card>
        </>
      )}
    </div>
  );
}
