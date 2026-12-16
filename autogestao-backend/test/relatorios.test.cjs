const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
require('reflect-metadata');
const { PrismaClient } = require('../dist/src/generated/prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { ReportsService, reportPeriod } = require('../dist/src/reports/reports.service');

let db, server, prisma, rep, shop, outra;
const d = (s) => new Date(s + 'T12:00:00Z');
before(async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { PGLiteSocketServer } = await import('@electric-sql/pglite-socket');
  db = await PGlite.create();
  const dir = path.join(__dirname, '../prisma/migrations');
  for (const name of fs.readdirSync(dir).sort()) { const f = path.join(dir, name, 'migration.sql'); if (fs.existsSync(f)) await db.exec(fs.readFileSync(f, 'utf8')); }
  server = new PGLiteSocketServer({ db, port: 55498, host: '127.0.0.1', maxConnections: 10 }); await server.start();
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:55498/postgres', max: 1 }) }); await prisma.$connect();
  shop = await prisma.dealership.create({ data: { name: 'MILTON MOTOS', slug: 'milton-motos' } });
  outra = await prisma.dealership.create({ data: { name: 'Outra', slug: 'outra' } });
  const u = (name) => prisma.user.create({ data: { dealershipId: shop.id, role: 'seller', name, email: `${name}@r.invalid`, passwordHash: 'x' } });
  const thiago = await u('Thiago'), gil = await u('Gil');
  const cli = await prisma.customer.create({ data: { dealershipId: shop.id, name: 'RAFAEL', phone: '85999' } });
  const veh = (model, plate, type, status, cost, price) => prisma.vehicle.create({ data: { dealershipId: shop.id, brand: 'Honda', model, year: 2022, type, price, cost, plate, status } });
  const v1 = await veh('CG 160', 'AAA1A11', 'moto', 'sold', 10000, 15000);
  const v2 = await veh('KA', 'BBB2B22', 'car', 'sold', 30000, 40000);
  const v3 = await veh('POP', 'CCC3C33', 'moto', 'sold', 5000, 8000);
  await prisma.vehicleExpense.create({ data: { dealershipId: shop.id, vehicleId: v1.id, kind: 'expense', description: 'Pneu', amount: 300, addToCost: true } });
  const sale = (v, seller, price, cost, profit, soldAt, extra = {}) => prisma.sale.create({ data: { dealershipId: shop.id, vehicleId: v.id, customerId: cli.id, sellerId: seller.id, price, cost, profit, soldAt: d(soldAt), commissionAmount: 100, paymentMethod: 'promissory', ...extra } });
  const s1 = await sale(v1, thiago, 15000, 10000, 4600, '2026-11-05');
  await sale(v2, gil, 40000, 30000, 9900, '2026-11-20', { paymentMethod: 'financing' });
  await sale(v3, gil, 8000, 5000, 2900, '2026-11-21', { status: 'canceled' });
  await sale(await veh('XRE', 'DDD4D44', 'moto', 'sold', 1, 1), thiago, 20000, 1, 1, '2026-10-30'); // fora do período
  // Promissórias da venda 1
  const note = (n, due, paid, paidAt) => prisma.promissoryNote.create({ data: { dealershipId: shop.id, saleId: s1.id, customerId: cli.id, installmentNumber: n, totalInstallments: 4, amount: 500, dueDate: d(due), paid, paidAt: paidAt ? d(paidAt) : null } });
  await note(1, '2026-11-10', true, '2026-11-10');
  await note(2, '2026-11-15', true, '2026-11-25'); // 10 dias de atraso
  await note(3, '2026-11-28', false, null);        // vencida
  await note(4, '2099-01-10', false, null);        // a vencer
  // Estoque
  const e1 = await veh('BROS', 'EEE5E55', 'moto', 'available', 18000, 23000);
  await prisma.vehicleAcquisition.create({ data: { dealershipId: shop.id, vehicleId: e1.id, entryDate: new Date(Date.now() - 100 * 864e5) } });
  await prisma.vehicleExpense.create({ data: { dealershipId: shop.id, vehicleId: e1.id, kind: 'expense', description: 'Revisão', amount: 500, addToCost: true } });
  await veh('ONIX', 'FFF6F66', 'car', 'reserved', 50000, 60000);
  await veh('CG SEM PRECO', 'GGG7G77', 'moto', 'available', 7000, 0);
  await prisma.vehicle.create({ data: { dealershipId: outra.id, brand: 'X', model: 'Y', year: 2020, type: 'moto', price: 1, cost: 1, status: 'available' } });
  // Financeiro
  const tx = (type, category, amount, date, paid = true) => prisma.financialTransaction.create({ data: { dealershipId: shop.id, type, category, amount, date: d(date), paid } });
  await tx('revenue', 'Venda de veículo', 15000, '2026-11-05');
  await tx('expense', 'Aluguel', 2000, '2026-11-01');
  await tx('expense', 'Energia', 400, '2026-11-15', false);
  await tx('expense', 'Aluguel', 2000, '2026-12-01');
  rep = new ReportsService(prisma);
});
after(async () => { if (prisma) await prisma.$disconnect(); if (server) await server.stop(); if (db) await db.close(); });

test('Período: padrão é o mês atual; datas inválidas são recusadas', () => {
  const p = reportPeriod();
  assert.equal(p.from.slice(8), '01');
  assert.throws(() => reportPeriod('2026-13', '2026-11-30'));
  assert.throws(() => reportPeriod('2026-12-01', '2026-11-30'));
});

test('Vendas do período: totais sem as canceladas, por vendedor e por pagamento', async () => {
  const r = await rep.sales(shop.id, '2026-11-01', '2026-11-30');
  assert.equal(r.rows.length, 3);
  assert.deepEqual([r.totals.count, r.totals.canceled, r.totals.revenue, r.totals.profit], [2, 1, 55000, 14500]);
  assert.equal(r.totals.vehicleExpenses, 300);
  assert.deepEqual(r.bySeller.map((s) => [s.key, s.total]), [['Gil', 40000], ['Thiago', 15000]]);
  assert.deepEqual(r.byPayment.map((s) => s.key).sort(), ['financing', 'promissory']);
  assert.deepEqual(r.byType.map((s) => s.key).sort(), ['car', 'moto']);
});

test('Promissórias: recebido no período, com atraso, vencidas por cliente', async () => {
  const r = await rep.promissory(shop.id, '2026-11-01', '2026-11-30');
  assert.deepEqual([r.totals.received, r.totals.receivedCount, r.totals.receivedLateCount], [1000, 2, 1]);
  assert.deepEqual([r.totals.dueInPeriodCount, r.totals.dueInPeriodPaid], [3, 1000]);
  assert.deepEqual([r.totals.open, r.totals.overdue, r.totals.overdueCustomers], [1000, 500, 1]);
  assert.equal(r.overdueByCustomer[0].customer, 'RAFAEL');
  assert.deepEqual([r.latePayers[0].late, r.latePayers[0].maxDays], [1, 10]);
  assert.equal(r.received.find((n) => n.installment === '2/4').daysLate, 10);
});

test('Estoque: só a loja, investido com gastos, dias parado', async () => {
  const r = await rep.stock(shop.id);
  assert.deepEqual([r.totals.count, r.totals.motos, r.totals.cars], [3, 2, 1]);
  // Sem preço: fica fora do lucro esperado e é contado à parte
  assert.equal(r.rows.find((x) => x.plate === 'GGG7G77').expectedProfit, null);
  assert.deepEqual([r.totals.expectedProfit, r.totals.withoutPrice, r.totals.investedWithoutPrice], [14500, 1, 7000]);
  const bros = r.rows.find((x) => x.plate === 'EEE5E55');
  assert.deepEqual([bros.invested, bros.expectedProfit, bros.days], [18500, 4500, 100]);
  assert.equal(r.rows[0].plate, 'EEE5E55');
  assert.equal(r.byAge.find((b) => b.key === '91 a 180 dias').count, 1);
});

test('Financeiro: entradas e saídas do período por categoria', async () => {
  const r = await rep.financial(shop.id, '2026-11-01', '2026-11-30');
  assert.deepEqual([r.totals.revenue, r.totals.expense, r.totals.balance, r.totals.expensePending], [15000, 2400, 12600, 400]);
  assert.deepEqual(r.expenseByCategory.map((c) => [c.key, c.total]), [['Aluguel', 2000], ['Energia', 400]]);
});

test('Filtro de tipo: só motos, só carros ou todos', async () => {
  const motos = await rep.sales(shop.id, '2026-11-01', '2026-11-30', 'moto');
  assert.deepEqual([motos.totals.count, motos.totals.revenue], [1, 15000]);
  const carros = await rep.sales(shop.id, '2026-11-01', '2026-11-30', 'car');
  assert.deepEqual([carros.totals.count, carros.totals.revenue], [1, 40000]);
  assert.equal((await rep.sales(shop.id, '2026-11-01', '2026-11-30', 'all')).totals.count, 2);
  assert.equal((await rep.stock(shop.id, 'car')).totals.count, 1);
  assert.equal((await rep.stock(shop.id, 'moto')).totals.count, 2);
  assert.equal((await rep.promissory(shop.id, '2026-11-01', '2026-11-30', 'car')).totals.receivedCount, 0);
  assert.equal((await rep.promissory(shop.id, '2026-11-01', '2026-11-30', 'moto')).totals.receivedCount, 2);
  assert.throws(() => require('../dist/src/reports/reports.service').typeFilter('barco'));
});
