'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { jsonRequest, workspaceRequest, WorkspaceError, type Draft, type LineItem, type Upload } from '@/lib/workspace';

const labels = { processing: 'Processing', review: 'Needs review', failed: 'Manual review needed', confirmed: 'Confirmed', imported: 'Imported' };
const moneyValue = (value: FormDataEntryValue | null) => value === '' || value === null ? null : Number(value);

export function WorkspaceUploads({ onImport }: { onImport: (count: number) => void }) {
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [selected, setSelected] = useState<Upload>();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  async function refresh() {
    const rows = await workspaceRequest<Upload[]>('/invoices');
    setUploads(rows);
    return rows;
  }

  useEffect(() => {
    refresh().catch((error) => setError(error.message));
  }, []);

  const isProcessing = uploads.some((upload) => upload.stage === 'processing');
  useEffect(() => {
    if (!isProcessing) return;
    const timer = window.setInterval(() => void refresh().catch((error) => setError(error.message)), 4000);
    return () => window.clearInterval(timer);
  }, [isProcessing]);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = new FormData(form).get('invoice');
    if (!(file instanceof File) || !file.size) { setError('Choose an invoice file.'); return; }
    if (file.size > 4 * 1024 * 1024) { setError('Files must be 4 MB or smaller.'); return; }
    setBusy('Processing upload…');
    setError('');
    try {
      const row = await workspaceRequest<Upload | { stage: 'imported'; importedCount: number }>('/invoices', {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream', 'x-invoice-filename': encodeURIComponent(file.name) },
        body: file,
      });
      form.reset();
      if ('importedCount' in row) {
        onImport(row.importedCount);
        return;
      }
      await refresh();
      setSelected(row);
    } catch (error) {
      setError((error as Error).message);
      if (error instanceof WorkspaceError && error.existingId) {
        setSelected(uploads.find((row) => row.id === error.existingId));
      }
    } finally {
      setBusy('');
    }
  }

  async function changeUpload(row: Upload, action: 'retry' | 'delete') {
    if (action === 'delete' && !window.confirm('Delete this file and its invoice data?')) return;
    setBusy(action === 'retry' ? 'Processing upload…' : 'Deleting invoice…');
    setError('');
    try {
      if (action === 'retry') {
        setSelected(await workspaceRequest<Upload>('/invoices/' + row.id + '/retry', { method: 'POST' }));
      } else {
        await workspaceRequest('/invoices/' + row.id, { method: 'DELETE' });
        if (selected?.id === row.id) setSelected(undefined);
      }
      await refresh();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="space-y-5">
      <h2 className="text-3xl font-semibold tracking-tight">Import invoices</h2>
      <Card>
        <CardHeader><CardTitle>Upload a file</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={upload} className="flex flex-wrap items-end gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4">
            <label className="min-w-0 flex-1 text-sm">Invoice file (CSV, PDF, JPG, PNG, up to 4 MB)
              <Input type="file" name="invoice" accept=".csv,.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png,text/csv" required />
            </label>
            <Button type="submit" disabled={Boolean(busy)}>Upload</Button>
          </form>
          <p className="text-sm text-muted-foreground">CSV files import directly into the dashboard.</p>
          {busy && <p role="status">{busy}</p>}
          {error && <p role="alert" className="text-red-700">{error}</p>}
        </CardContent>
      </Card>
      {selected && (
        <InvoiceReview key={selected.id + selected.stage} row={selected} close={() => setSelected(undefined)}
          saved={async () => { setSelected(undefined); await refresh(); }} />
      )}
      <Card>
        <CardHeader><CardTitle>Upload history</CardTitle></CardHeader>
        <CardContent>
          {!uploads.length && <p className="text-sm text-muted-foreground">No invoices uploaded yet.</p>}
          <ul className="divide-y">
            {uploads.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0 break-all">
                  <p className="font-medium">{row.fileName}</p>
                  <p className="text-sm text-muted-foreground">{row.stage === 'imported' ? (row._count?.imported || 0).toLocaleString() + ' rows imported' : /\.csv$/i.test(row.fileName) ? 'Upload again to import' : labels[row.stage]} · {row.createdAt.slice(0, 10)}</p>
                </div>
                <div className="flex flex-wrap gap-1">
                  {row.stage !== 'processing' && !/\.csv$/i.test(row.fileName) && <Button size="sm" variant="outline" onClick={() => setSelected(row)}>
                    {row.stage === 'confirmed' ? 'Edit' : 'Review'}
                  </Button>}
                  {!/\.csv$/i.test(row.fileName) && (row.stage === 'failed' || row.stage === 'processing') &&
                    <Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => changeUpload(row, 'retry')}>Retry</Button>}
                  <a className="rounded-md px-2 py-2 text-sm underline" href={'/api/workspace/invoices/' + row.id + '/document'} download>Download</a>
                  <Button size="sm" variant="ghost" disabled={Boolean(busy)} onClick={() => changeUpload(row, 'delete')}>Delete</Button>
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}

function InvoiceReview({ row, close, saved }: { row: Upload; close: () => void; saved: () => Promise<void> }) {
  const draft = row.stage === 'confirmed' ? row : row.extracted || {};
  const [lineItems, setLineItems] = useState<LineItem[]>(draft.lineItems || []);
  const [busy, setBusy] = useState(false);
  const [duplicate, setDuplicate] = useState(false);
  const [error, setError] = useState('');

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const payload = {
      ...Object.fromEntries(form),
      dueDate: form.get('dueDate') || null,
      currency: String(form.get('currency')).trim().toUpperCase(),
      subtotal: moneyValue(form.get('subtotal')), tax: moneyValue(form.get('tax')), total: moneyValue(form.get('total')),
      paid: form.get('paid') === 'on', lineItems, acceptDuplicate: form.get('acceptDuplicate') === 'on',
    };
    setBusy(true);
    setError('');
    try {
      await workspaceRequest('/invoices/' + row.id, jsonRequest(payload, 'PUT'));
      await saved();
    } catch (error) {
      if (error instanceof WorkspaceError && error.status === 409 && error.message.startsWith('An invoice with')) setDuplicate(true);
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const fields = [
    { name: 'invoiceNo', label: 'Invoice number', required: true },
    { name: 'vendor', label: 'Vendor', required: true },
    { name: 'invoiceDate', label: 'Invoice date', type: 'date', required: true },
    { name: 'dueDate', label: 'Due date', type: 'date' },
    { name: 'currency', label: 'Currency code (USD, INR, EUR)', required: true },
    { name: 'category', label: 'Category', required: true },
    { name: 'subtotal', label: 'Subtotal', type: 'number' },
    { name: 'tax', label: 'Tax', type: 'number' },
    { name: 'total', label: 'Total', type: 'number', required: true },
  ] as const;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{row.stage === 'confirmed' ? 'Edit invoice' : 'Review invoice'} · {row.fileName}</CardTitle>
        {row.stage !== 'confirmed' && <p className="text-sm text-muted-foreground">
          {row.stage === 'failed' ? 'Automatic extraction could not read this document. Enter its details below.' :
            'Check all extracted fields against the original. Fill in any missing required values.'}
        </p>}
      </CardHeader>
      <CardContent>
        <form onSubmit={save} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {fields.map((field) => {
              const { name, label } = field;
              const required = 'required' in field;
              const type = 'type' in field ? field.type : 'text';
              const raw = draft[name as keyof Draft];
              const value = typeof raw === 'string' || typeof raw === 'number' ? String(raw) : '';
              const missing = required && !value && name !== 'category';
              return <label className="block text-sm" key={name}>{label}
                {missing && <span className="ml-1 text-amber-700">Missing</span>}
                <Input name={name} type={type} required={required} maxLength={name === 'currency' ? 3 : 120}
                  min={type === 'number' ? 0 : undefined} step={type === 'number' ? '0.01' : undefined}
                  defaultValue={type === 'date' ? value.slice(0, 10) : value || (name === 'category' ? 'Uncategorized' : '')} />
              </label>;
            })}
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Line items</legend>
            {lineItems.map((item, index) => (
              <div className="grid gap-2 sm:grid-cols-5" key={index}>
                {(['description', 'quantity', 'unitPrice', 'total'] as const).map((field) => (
                  <label className="text-sm" key={field}>{({ description: 'Description', quantity: 'Quantity', unitPrice: 'Unit price', total: 'Line total' })[field]}
                    <Input type={field === 'description' ? 'text' : 'number'} required value={item[field]}
                      min={field === 'quantity' ? 0.01 : 0} step="0.01" onChange={(event) =>
                        setLineItems((rows) => rows.map((line, position) => position === index
                          ? { ...line, [field]: field === 'description' ? event.target.value : Number(event.target.value) } : line))} />
                  </label>
                ))}
                <Button type="button" variant="ghost" className="self-end" onClick={() => setLineItems((rows) => rows.filter((_, i) => i !== index))}>Remove</Button>
              </div>
            ))}
            <Button type="button" size="sm" variant="outline" disabled={lineItems.length >= 100}
              onClick={() => setLineItems((rows) => [...rows, { description: '', quantity: 1, unitPrice: 0, total: 0 }])}>Add line item</Button>
          </fieldset>
          <label className="flex items-center gap-2 text-sm"><input name="paid" type="checkbox" defaultChecked={draft.paid} /> Paid</label>
          {duplicate && <label className="flex items-center gap-2 text-sm"><input name="acceptDuplicate" type="checkbox" /> Save as a separate invoice anyway</label>}
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>Save invoice</Button>
            <Button type="button" variant="outline" onClick={close}>Cancel</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
