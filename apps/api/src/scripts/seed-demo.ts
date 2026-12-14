import { PrismaClient } from '@prisma/client';
import { execFileSync } from 'node:child_process';

const categories = ['Software', 'Hardware', 'Services', 'Supplies', 'Utilities', 'Marketing'];
const vendors = ['Demo Software Co.', 'Demo Office Supply', 'Demo Cloud Services', 'Demo Equipment'];
const statuses = ['paid', 'pending', 'overdue', 'partial'];
const now = new Date();

function dateFromToday(days: number) {
  const date = new Date(now);
  date.setUTCHours(12, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + days);
  return date;
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (process.env.DEMO_MODE !== 'true' || !databaseUrl ||
      new URL(databaseUrl).pathname !== '/invoice_demo') {
    throw new Error('Set DEMO_MODE=true and connect to the dedicated invoice_demo database.');
  }

  if (process.argv.includes('--prepare')) {
    execFileSync(process.execPath, [require.resolve('prisma'), 'db', 'push', '--skip-generate'], {
      stdio: 'inherit',
    });
  }

  const prisma = new PrismaClient();
  try {
    const records = Array.from({ length: 60 }, (_, index) => {
      const vendorIndex = Math.floor(index / statuses.length) % vendors.length;
      const vendorId = `demo-vendor-${vendorIndex + 1}`;
      const invoiceNumber = `DEMO-${String(index + 1).padStart(3, '0')}`;
      const status = statuses[index % statuses.length];
      return {
        invoiceNumber,
        vendorId,
        invoiceDate: dateFromToday(-4 - Math.floor(index * 2.7)),
        dueDate: dateFromToday(
          status === 'pending' || status === 'partial' ? 7 + index : -2 - index
        ),
        totalAmount: 500 + 25 * index,
        status,
        category: categories[index % categories.length],
      };
    });

    await prisma.$transaction([
      ...vendors.map((name, index) => {
        const id = `demo-vendor-${index + 1}`;
        return prisma.vendor.upsert({ where: { id }, create: { id, name }, update: { name } });
      }),
      ...records.map(({ invoiceNumber, ...record }) =>
        prisma.invoice.upsert({
          where: { invoiceNumber },
          create: { invoiceNumber, ...record },
          update: record,
        })
      ),
    ]);
    console.log(`Seeded ${records.length} synthetic invoices.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
