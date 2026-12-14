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
    const trimmed = value.replace(/^(?:[A-Z]{3}\s*|[$\u20ac\u00a3\u20b9]\s*)/, '').replace(/,/g, '');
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
  return fields.length || lineItems.length ? { ...draft, lineItems } : null;
}

const columnNames = {
  invoiceNo: ['invoicenumber', 'invoiceno', 'invoiceid', 'invoice'],
  invoiceDate: ['invoicedate', 'date', 'transactiondate'],
  dueDate: ['duedate', 'paymentdue'],
  total: ['invoicetotal', 'grandtotal', 'amountdue', 'total', 'amount', 'linetotal'],
  vendor: ['vendor', 'vendorname', 'supplier', 'seller'],
  currency: ['currency', 'currencycode'],
  product: ['productid', 'product', 'item', 'stockcode'],
  quantity: ['quantity', 'qty'],
  city: ['city'],
  category: ['category'],
  status: ['paymentstatus', 'paid', 'status'],
};

function parseDate(value: string) {
  const dmy = value.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  const iso = dmy
    ? [dmy[3], dmy[2].padStart(2, '0'), dmy[1].padStart(2, '0')].join('-')
    : value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const date = new Date(iso);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === iso ? date : null;
}

function parseAmount(value: string) {
  const cleaned = value.replace(/^(?:[A-Z]{3}\s*|[$\u20ac\u00a3\u20b9]\s*)/, '').replace(/,/g, '');
  return /^-?\d{1,12}(?:\.\d{1,2})?$/.test(cleaned) ? cleaned : null;
}

export function parseCsvImport(bytes: Buffer) {
  const table = readCsv(bytes);
  if (!table) return { error: 'Choose a UTF-8 CSV with a header and at least one data row.' } as const;
  const [header, ...records] = table;
  const columns = header.map(value => value.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const byField = ['field', 'key'].includes(columns[0]) && columns[1] === 'value';
  const positions = new Map(columns.map((name, index) => [name, index]));
  const position = (key: keyof typeof columnNames) => columnNames[key].map(name => positions.get(name)).find(index => index !== undefined);
  const read = (row: string[], key: keyof typeof columnNames) => row[position(key) ?? -1] || '';
  const validCurrencies = new Set(Intl.supportedValuesOf('currency'));

  if (byField || (position('invoiceNo') !== undefined && position('invoiceDate') !== undefined)) {
    const numbers = new Set(records.map(row => read(row, 'invoiceNo')).filter(Boolean));
    if (byField || (numbers.size === 1 && records.every(row => read(row, 'invoiceNo')))) {
      const single = extractCsvInvoice(bytes);
      const invoiceDate = parseDate(String(single?.invoiceDate || ''));
      const total = typeof single?.total === 'number' ? parseAmount(String(single.total)) : null;
      if (single && invoiceDate && total !== null) {
        const currency = String(single.currency || 'XXX');
        return { rows: [{
          invoiceNo: String(single.invoiceNo || 'Row 1').slice(0, 120), invoiceDate, total,
          currency: validCurrencies.has(currency) ? currency : 'XXX',
          vendor: String(single.vendor || 'Unspecified').slice(0, 120),
          dueDate: parseDate(String(single.dueDate || '')), category: String(single.category || 'Uncategorized').slice(0, 80),
          paid: false, product: null, quantity: null, city: null,
        }] } as const;
      }
      if (byField) return { error: 'The CSV needs a valid invoice date and total.' } as const;
    }
  }
  if (position('invoiceDate') === undefined || position('total') === undefined) {
    return { error: 'The CSV needs invoice_date and amount columns, or equivalent headers.' } as const;
  }

  const parsed = records.map((row, index) => {
    const invoiceDate = parseDate(read(row, 'invoiceDate'));
    const total = parseAmount(read(row, 'total'));
    if (!invoiceDate || total === null) return null;
    const currency = read(row, 'currency').toUpperCase();
    const quantity = read(row, 'quantity');
    return {
      invoiceNo: (read(row, 'invoiceNo') || 'Row ' + (index + 1)).slice(0, 120),
      invoiceDate, total, currency: validCurrencies.has(currency) ? currency : 'XXX',
      vendor: (read(row, 'vendor') || 'Unspecified').slice(0, 120),
      dueDate: parseDate(read(row, 'dueDate')),
      category: (read(row, 'category') || 'Uncategorized').slice(0, 80),
      paid: /^(paid|true|yes|1)$/i.test(read(row, 'status')),
      product: read(row, 'product').slice(0, 120) || null,
      quantity: /^\d{1,10}(?:\.\d{1,3})?$/.test(quantity) ? quantity : null,
      city: read(row, 'city').slice(0, 120) || null,
    };
  });
  const invalid = parsed.findIndex(row => row === null);
  if (invalid >= 0) return { error: 'CSV data row ' + (invalid + 1) + ' needs a valid invoice date and amount.' } as const;
  return { rows: parsed.filter(row => row !== null) } as const;
}
