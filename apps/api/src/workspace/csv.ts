const utf8 = new TextDecoder('utf-8', { fatal: true });

export function readCsv(bytes: Buffer): string[][] | null {
  let text: string;
  try {
    text = utf8.decode(bytes).trimEnd();
  } catch {
    return null;
  }
  if (!text || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) return null;
  const rows: string[][] = [];
  let row: string[] = [];
  // A field may contain commas and line breaks when quoted. Doubled quotes escape a quote.
  const field = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|\n|\r|$)/y;
  while (field.lastIndex < text.length) {
    const match = field.exec(text);
    if (!match) return null;
    const [, quoted, plain, separator] = match;
    row.push(quoted === undefined ? plain.trim() : quoted.replace(/""/g, '"').trim());
    if (separator !== ',' || field.lastIndex === text.length) {
      if (separator === ',') row.push('');
      if (row.some(Boolean)) rows.push(row);
      row = [];
    }
  }
  return rows.length >= 2 && rows[0].length >= 2 ? rows : null;
}

export function extractCsvInvoice(bytes: Buffer) {
  const rows = readCsv(bytes);
  if (!rows) return null;
  const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
  const [header, ...records] = rows;
  const columns = header.map(normalize);
  const byField = ['field', 'key'].includes(columns[0]) && columns[1] === 'value';
  const values = new Map(records.map(([key, value]) => [normalize(key), value]));
  const read = (row: string[], ...names: string[]) => {
    const keys = names.map(normalize);
    return keys.map(key => byField ? values.get(key) : row[columns.indexOf(key)]).find(Boolean);
  };
  const readFirst = (...names: string[]) => records.map(row => read(row, ...names)).find(Boolean);
  const invoiceNumbers = new Set(records.map(row => read(row, 'invoice_number', 'invoice_no', 'invoice_id', 'invoice #')).filter(Boolean));
  if (invoiceNumbers.size > 1) return null;

  const number = (value?: string) => {
    if (!value) return undefined;
    const trimmed = value.replace(/^(?:[A-Z]{3}\s*|[$???]\s*)/, '').replace(/,/g, '');
    if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return undefined;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : undefined;
  };
  const subtotal = number(readFirst('subtotal', 'net_amount'));
  const tax = number(readFirst('tax', 'vat', 'gst', 'tax_amount'));
  const lineItems = byField ? [] : records.flatMap(row => {
    const description = read(row, 'description', 'item', 'item_description', 'product');
    const quantity = number(read(row, 'quantity', 'qty'));
    const unitPrice = number(read(row, 'unit_price', 'rate', 'price'));
    const total = number(read(row, 'line_total', 'line_amount')) ??
      (quantity !== undefined && unitPrice !== undefined ? Math.round(quantity * unitPrice * 100) / 100 : undefined);
    return description && quantity && unitPrice !== undefined && total !== undefined
      ? [{ description, quantity, unitPrice, total }] : [];
  }).slice(0, 100);
  const draft = {
    invoiceNo: readFirst('invoice_number', 'invoice_no', 'invoice_id', 'invoice #'),
    vendor: readFirst('vendor', 'vendor_name', 'supplier', 'seller', 'company'),
    invoiceDate: readFirst('invoice_date', 'date'),
    dueDate: readFirst('due_date', 'payment_due'),
    currency: readFirst('currency', 'currency_code')?.toUpperCase(),
    subtotal,
    tax,
    total: number(readFirst('invoice_total', 'grand_total', 'amount_due', 'total', 'amount')),
    category: readFirst('category'),
  };
  const fields = Object.entries(draft).filter(([, value]) => value !== undefined);
  return fields.length || lineItems.length ? { ...Object.fromEntries(fields), lineItems } : null;
}
