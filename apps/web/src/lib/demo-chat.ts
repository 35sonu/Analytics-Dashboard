import snapshot from './demo-snapshot.json';
import { formatCurrency } from './utils';

const statuses = ['overdue', 'pending', 'partial', 'paid'];
const categories = [...new Set(snapshot.invoices.map((invoice) => invoice.category))];
const vendors = [...new Set(snapshot.invoices.map((invoice) => invoice.vendor.name))];

export function answerDemoQuestion(question: string): string {
  const query = question.toLowerCase().replace(/[^a-z0-9 -]/g, ' ');
  const words = new Set(query.split(/\s+/));
  const match = snapshot.invoices.find((invoice) => words.has(invoice.invoiceNumber.toLowerCase()));
  if (match) {
    return `${match.invoiceNumber} · ${match.vendor.name} · ${formatCurrency(match.totalAmount)} · ${match.status}`;
  }

  const help = 'Try asking for an invoice count, total spend, average invoice amount, top vendors, an invoice status, or an invoice number such as DEMO-003.';
  if (/\b(today|yesterday|last|since|between|before|after|ytd)\b/.test(query)) return help;

  const status = statuses.find((value) => words.has(value));
  const category = categories.find((value) => words.has(value.toLowerCase()));
  const vendor = vendors.find((value) => query.includes(value.toLowerCase().replace(/[^a-z0-9 -]/g, ' ').trim()));
  const invoices = snapshot.invoices.filter((invoice) =>
    (!status || invoice.status === status) &&
    (!category || invoice.category === category) &&
    (!vendor || invoice.vendor.name === vendor)
  );
  const count = invoices.length;
  const total = invoices.reduce((sum, invoice) => sum + invoice.totalAmount, 0);
  const filters = [status, category, vendor].filter(Boolean).join(', ');
  const scope = filters ? `matching ${filters}` : 'in the demo';

  if (words.has('vendors') && /\b(top|highest|most)\b/.test(query)) {
    const spend = new Map<string, number>();
    for (const invoice of invoices) {
      const name = invoice.vendor.name;
      spend.set(name, (spend.get(name) || 0) + invoice.totalAmount);
    }
    const limit = Number(query.match(/\btop\s+(\d+)\b/)?.[1] || 5);
    const ranked = [...spend.entries()].sort((a, b) => b[1] - a[1]).slice(0, Math.max(1, limit));
    return ranked.length ? ranked.map(([name, amount]) => `${name} · ${formatCurrency(amount)}`).join('\n') : 'No invoices match those filters.';
  }
  if (/\b(average|mean)\b/.test(query)) {
    return count ? `Average invoice amount ${scope}: ${formatCurrency(total / count)}.` : 'No invoices match those filters.';
  }
  if (/\b(how\s+many|count|number\s+of)\b/.test(query) && /\binvoices?\b/.test(query)) {
    return `${count} invoice${count === 1 ? '' : 's'} ${scope}.`;
  }
  if (/\b(spend|spent|sum|total\s+(amount|value))\b/.test(query)) {
    return `Total invoice spend ${scope}: ${formatCurrency(total)}.`;
  }
  if (/\b(show|list|which)\b/.test(query) && /\binvoices?\b/.test(query)) {
    if (!count) return 'No invoices match those filters.';
    const rows = invoices.slice(0, 8).map((invoice) =>
      `${invoice.invoiceNumber} · ${invoice.vendor.name} · ${formatCurrency(invoice.totalAmount)} · ${invoice.status}`
    );
    return [`Showing ${rows.length} of ${count} invoices ${scope}.`, ...rows].join('\n');
  }
  return help;
}
