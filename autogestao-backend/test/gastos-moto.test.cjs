// Gastos lançados na moto (oficina e ficha do veículo) saem do lucro da venda
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
require('reflect-metadata');
const { PrismaClient } = require('../dist/src/generated/prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { SalesService } = require('../dist/src/sales/sales.service');
const { WorkshopService } = require('../dist/src/workshop/workshop.service');
const { VehicleDetailsService } = require('../dist/src/vehicle-details/vehicle-details.service');

let db, server, prisma, sales, ws, vd, shop, owner, cliente;
const PORT = 55473;
const fakeData = { sessions: [], orders: [] };
const today = new Date();

before(async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { PGLiteSocketServer } = await import('@electric-sql/pglite-socket');
  db = await PGlite.create();
  const dir = path.join(__dirname, '../prisma/migrations');
  for (const name of fs.readdirSync(dir).sort()) { const f = path.join(dir, name, 'migration.sql'); if (fs.existsSync(f)) await db.exec(fs.readFileSync(f, 'utf8')); }
  server = new PGLiteSocketServer({ db, port: PORT, host: '127.0.0.1', maxConnections: 10 }); await server.start();
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: `postgresql://postgres:postgres@127.0.0.1:${PORT}/postgres`, max: 1 }) }); await prisma.$connect();
  sales = new SalesService(prisma);
  vd = new VehicleDetailsService(prisma, {});
  shop = await prisma.dealership.create({ data: { name: 'MILTON MOTOS', slug: 'milton-gastos' } });
  owner = await prisma.user.create({ data: { dealershipId: shop.id, role: 'owner', name: 'dono', email: 'dono-gm@x.invalid', passwordHash: 'x' } });
  cliente = await prisma.customer.create({ data: { dealershipId: shop.id, name: 'Cliente' } });
  process.env.OFICINA_LOJA = 'milton-gastos';
  ws = new WorkshopService(prisma); ws.sourceFactory = () => ({ closedSessions: async () => fakeData.sessions, workOrders: async () => fakeData.orders, close: async () => {} });
});
after(async () => { delete process.env.OFICINA_LOJA; if (prisma) await prisma.$disconnect(); if (server) await server.stop(); if (db) await db.close(); });

const actor = () => ({ userId: owner.id, dealershipId: shop.id, role: 'owner' });
const moto = (plate) => prisma.vehicle.create({ data: { dealershipId: shop.id, brand: 'Honda', model: 'CG', year: 2020, type: 'moto', price: 10000, cost: 7000, plate } });
const sell = (v) => sales.create(shop.id, owner.id, { vehicleId: v.id, customerId: cliente.id, price: 10000, cost: 7000, commissionAmount: 0, payments: [{ method: 'pix', amount: 10000 }] }, actor());
const profitOf = async (id) => Number((await prisma.sale.findUnique({ where: { id } })).profit);
const os = (id, plate, total) => ({ id, code: id.toUpperCase(), status: 'completed', finishedAt: today, plate, parts: [], services: [{ description: 'Revisão', total, status: 'done' }] });

test('OS da oficina antes da venda: o gasto sai do lucro e aparece na venda', async () => {
  const v = await moto('AAA1A11');
  fakeData.orders = [os('wo-a', 'AAA1A11', 600)];
  await ws.sync();
  const sale = await sell(v);
  assert.equal(Number(sale.profit), 2400, '10.000 − 7.000 − 600');
  assert.equal(sale.vehicle.expenses.length, 1);
  assert.equal(Number(sale.vehicle.expenses[0].amount), 600);
});

test('OS concluída depois da venda recalcula o lucro; cancelada, volta', async () => {
  const v = await moto('BBB2B22');
  const sale = await sell(v);
  assert.equal(await profitOf(sale.id), 3000);
  fakeData.orders = [os('wo-b', 'BBB2B22', 250)];
  await ws.sync();
  assert.equal(await profitOf(sale.id), 2750);
  fakeData.orders = [{ ...os('wo-b', 'BBB2B22', 250), status: 'cancelled' }];
  await ws.sync();
  assert.equal(await profitOf(sale.id), 3000);
});

test('lançamento na ficha da moto vendida: entra, muda e sai do lucro; "não somar ao custo" fica de fora', async () => {
  const v = await moto('CCC3C33');
  const sale = await sell(v);
  const r = await vd.createExpense(shop.id, v.id, owner.id, { kind: 'expense', description: 'Pneu', amount: 300, status: 'paid' });
  assert.equal(await profitOf(sale.id), 2700);
  const id = r.entries.find((e) => e.description === 'Pneu').id;
  await vd.updateExpense(shop.id, v.id, id, { amount: 350 });
  assert.equal(await profitOf(sale.id), 2650);
  await vd.updateExpense(shop.id, v.id, id, { addToCost: false });
  assert.equal(await profitOf(sale.id), 3000);
  await vd.updateExpense(shop.id, v.id, id, { addToCost: true });
  await vd.deleteExpense(shop.id, v.id, id);
  assert.equal(await profitOf(sale.id), 3000);
});

test('Nº da OS fica no gasto, no orçamento aprovado e no Financeiro', async () => {
  const v = await moto('OSS1A23');
  const r = await vd.createExpense(shop.id, v.id, owner.id, { kind: 'expense', description: 'Revisão', amount: 200, status: 'pending', orderNumber: ' 1234 ' });
  const e = r.entries.find((x) => x.description === 'Revisão');
  assert.equal(e.orderNumber, '1234');
  const tx = await prisma.financialTransaction.findUnique({ where: { id: e.financialTransactionId } });
  assert.match(tx.description, /Revisão \(OS 1234\)/);
  await vd.updateExpense(shop.id, v.id, e.id, { orderNumber: '5678' });
  assert.match((await prisma.financialTransaction.findUnique({ where: { id: e.financialTransactionId } })).description, /OS 5678/);
  await vd.updateExpense(shop.id, v.id, e.id, { orderNumber: '' });
  // Editar depois de lançado: descrição, valor, data e fornecedor (vazio limpa)
  await vd.updateExpense(shop.id, v.id, e.id, { description: 'Revisão + pneu', amount: 380, date: '2026-12-21', supplier: 'Oficina' });
  await vd.updateExpense(shop.id, v.id, e.id, { supplier: '' });
  const ed = await prisma.vehicleExpense.findUnique({ where: { id: e.id } });
  assert.deepEqual([ed.description, Number(ed.amount), ed.date.toISOString().slice(0, 10), ed.supplier], ['Revisão + pneu', 380, '2026-12-21', null]);
  const edTx = await prisma.financialTransaction.findUnique({ where: { id: e.financialTransactionId } });
  assert.equal(Number(edTx.amount), 380);
  assert.equal((await prisma.vehicleExpense.findUnique({ where: { id: e.id } })).orderNumber, null);
  // Orçamento com OS: ao aprovar, a despesa leva o número
  const b = await vd.createExpense(shop.id, v.id, owner.id, { kind: 'budget', description: 'Pintura', amount: 500, orderNumber: '900' });
  const budget = b.budgets?.find((x) => x.description === 'Pintura') ?? (await prisma.vehicleExpense.findFirst({ where: { vehicleId: v.id, kind: 'budget' } }));
  await vd.approveBudget(shop.id, v.id, budget.id);
  const approved = await prisma.vehicleExpense.findFirst({ where: { vehicleId: v.id, kind: 'expense', description: 'Pintura' } });
  assert.equal(approved.orderNumber, '900');
});

test('vendedor não recebe os gastos da moto', async () => {
  const v = await moto('DDD4D44');
  await vd.createExpense(shop.id, v.id, owner.id, { kind: 'expense', description: 'Peça', amount: 100, status: 'paid' });
  const sale = await sell(v);
  const seller = await prisma.user.create({ data: { dealershipId: shop.id, role: 'seller', name: 'Vend', email: 'v-gm@x.invalid', passwordHash: 'x' } });
  await prisma.sale.update({ where: { id: sale.id }, data: { sellerId: seller.id } });
  const view = await sales.findOne(shop.id, sale.id, { userId: seller.id, dealershipId: shop.id, role: 'seller' });
  assert.deepEqual(view.vehicle.expenses, []);
  assert.equal(view.profit, null);
});

test('migração corrige o lucro das vendas que já existiam', async () => {
  const v = await moto('EEE5E55');
  const sale = await sell(v);
  // gasto gravado direto no banco, como se fosse antes desta mudança (lucro ainda sem ele)
  await prisma.vehicleExpense.create({ data: { dealershipId: shop.id, vehicleId: v.id, kind: 'expense', description: 'OS antiga', amount: 450, status: 'paid', addToCost: true } });
  assert.equal(await profitOf(sale.id), 3000);
  await db.exec(fs.readFileSync(path.join(__dirname, '../prisma/migrations/20261208210000_gastos_moto_no_lucro/migration.sql'), 'utf8'));
  const s = await prisma.sale.findUnique({ where: { id: sale.id } });
  assert.equal(Number(s.profit), 2550);
  assert.equal(Number(s.margin).toFixed(2), ((2550 / 7000) * 100).toFixed(2));
});
