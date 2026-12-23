const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
require('reflect-metadata');
const { PrismaClient } = require('../dist/src/generated/prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { SalesService } = require('../dist/src/sales/sales.service');
const { PromissoryNotesService } = require('../dist/src/promissory-notes/promissory-notes.service');
const { ReportsService } = require('../dist/src/reports/reports.service');
const { VehiclesService } = require('../dist/src/vehicles/vehicles.service');

let db, server, prisma, sales, notes, reports, shop, owner, seller, cust;
const as = (u) => ({ userId: u.id, dealershipId: shop.id, role: u.role });
const moto = (plate) => prisma.vehicle.create({ data: { dealershipId: shop.id, brand: 'Honda', model: 'CG 160', year: 2024, type: 'moto', price: 20000, cost: 15000, plate } });
const trade = { type: 'moto', brand: 'Yamaha', model: 'Factor', year: 2018, plate: 'TRD1A11', value: 5000, chassis: '9C6KE0910J0000001', renavam: '01122334455', documentOwnerName: 'José da Silva', notes: 'Documento com a mãe' };

before(async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { PGLiteSocketServer } = await import('@electric-sql/pglite-socket');
  db = await PGlite.create();
  const dir = path.join(__dirname, '../prisma/migrations');
  for (const name of fs.readdirSync(dir).sort()) { const f = path.join(dir, name, 'migration.sql'); if (fs.existsSync(f)) await db.exec(fs.readFileSync(f, 'utf8')); }
  server = new PGLiteSocketServer({ db, port: 55499, host: '127.0.0.1', maxConnections: 10 }); await server.start();
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:55499/postgres', max: 1 }) }); await prisma.$connect();
  sales = new SalesService(prisma); notes = new PromissoryNotesService(prisma); reports = new ReportsService(prisma);
  shop = await prisma.dealership.create({ data: { name: 'MILTON MOTOS', slug: 'milton-pv', presaleDeadlineDays: 3 } });
  owner = await prisma.user.create({ data: { dealershipId: shop.id, role: 'owner', name: 'Dono', email: 'dono@pv.invalid', passwordHash: 'x' } });
  seller = await prisma.user.create({ data: { dealershipId: shop.id, role: 'seller', name: 'Thiago', email: 'th@pv.invalid', passwordHash: 'x', commissionRate: 10 } });
  cust = await prisma.customer.create({ data: { dealershipId: shop.id, name: 'RAFAEL', createdById: seller.id } });
});
after(async () => { if (prisma) await prisma.$disconnect(); if (server) await server.stop(); if (db) await db.close(); });

test('Troca exige chassi, renavam e em nome de quem está o documento', async () => {
  const v = await moto('REQ1A11');
  const base = { vehicleId: v.id, customerId: cust.id, price: 20000, cost: 15000, payments: [{ method: 'pix', amount: 15000 }] };
  await assert.rejects(sales.create(shop.id, owner.id, { ...base, tradeIns: [{ ...trade, chassis: '' }] }, as(owner)), /chassi/);
  await assert.rejects(sales.create(shop.id, owner.id, { ...base, tradeIns: [{ ...trade, renavam: '' }] }, as(owner)), /renavam/);
  await assert.rejects(sales.create(shop.id, owner.id, { ...base, tradeIns: [{ ...trade, documentOwnerName: ' ' }] }, as(owner)), /nome de quem/);
});

test('Pré-venda: moto em pré-venda, sem financeiro, comissão nem promissórias nas listas; data em cada pagamento', async () => {
  const v = await moto('PRE1A11');
  const s = await sales.create(shop.id, seller.id, {
    vehicleId: v.id, customerId: cust.id, price: 20000, cost: 0,
    tradeIns: [trade],
    payments: [{ method: 'pix', amount: 3000, paymentDate: '2026-12-20' }, { method: 'promissory', amount: 12000 }],
  }, as(seller));
  const stored = await prisma.sale.findUnique({ where: { id: s.id }, include: { payments: true, tradeIns: true } });
  assert.equal(stored.status, 'presale');
  assert.ok(stored.contractNumber, 'tem contrato para imprimir');
  assert.equal(stored.payments.find((p) => p.method === 'pix').paymentDate.toISOString().slice(0, 10), '2026-12-20');
  assert.equal((await prisma.vehicle.findUnique({ where: { id: v.id } })).status, 'presale');
  // Veículo da troca guardado com os dados do documento, reservado até confirmar
  const t = stored.tradeIns[0];
  assert.deepEqual([t.status, t.chassis, t.renavam, t.documentOwnerName, t.tradeInNotes], ['reserved', '9C6KE0910J0000001', '01122334455', 'José da Silva', 'Documento com a mãe']);
  assert.equal(await prisma.financialTransaction.count({ where: { saleId: s.id } }), 0);
  // Promissórias impressas (para assinar), mas fora da lista e do relatório até confirmar
  await notes.create(shop.id, { saleId: s.id, customerId: cust.id, totalAmount: 12000, totalInstallments: 4, firstDueDate: '2027-01-10' }, as(seller));
  assert.equal((await notes.findAll(shop.id, { saleId: s.id }, as(owner))).items.length, 4);
  assert.equal((await notes.findAll(shop.id, {}, as(owner))).items.length, 0);
  const first = (await prisma.promissoryNote.findMany({ where: { saleId: s.id } }))[0];
  await assert.rejects(notes.pay(shop.id, first.id), /pré-venda/);
  assert.equal((await sales.summary(shop.id, undefined, as(owner))).count, 0);
  assert.equal((await sales.summary(shop.id, undefined, as(owner))).presaleCount, 1);
  assert.equal((await reports.sales(shop.id, '2000-01-01', '2100-12-31')).rows.length, 0);
  // Ficha do veículo (aba Saída) mostra a pré-venda, para o escritório e o vendedor verem o contrato
  const ficha = await new VehiclesService(prisma).findOne(shop.id, v.id);
  assert.deepEqual([ficha.sales[0].id, ficha.sales[0].status], [s.id, 'presale']);
  // Outro vendedor não consegue vender a mesma moto
  await assert.rejects(sales.create(shop.id, owner.id, { vehicleId: v.id, customerId: cust.id, price: 20000, cost: 15000, payments: [{ method: 'pix', amount: 20000 }] }, as(owner)), /pré-venda/);
  // Lista de pré-vendas com prazo
  await prisma.sale.update({ where: { id: s.id }, data: { createdAt: new Date(Date.now() - 5 * 864e5) } });
  const list = await sales.presales(shop.id, as(owner));
  assert.deepEqual([list.count, list.overdue, list.deadlineDays, list.items[0].days], [1, 1, 3, 5]);
  assert.equal((await sales.presales(shop.id, as(seller))).count, 1);
  // Vendedor não confirma (rota é só dono/admin); dono confirma
  const ok = await sales.confirm(shop.id, s.id, as(owner));
  assert.equal(ok.status, 'active');
  const after = await prisma.sale.findUnique({ where: { id: s.id }, include: { tradeIns: true, promissoryNotes: true } });
  assert.ok(after.confirmedAt); assert.equal(after.confirmedById, owner.id); assert.equal(after.presaleData, null);
  assert.equal(Number(after.commissionAmount), 500); // 10% de (20.000 − 15.000)
  assert.equal(after.tradeIns.length, 1); assert.equal(after.tradeIns[0].id, t.id); assert.equal(after.tradeIns[0].status, 'available');
  assert.equal(after.promissoryNotes.length, 4, 'promissórias impressas continuam as mesmas');
  assert.equal(after.promissoryNotes[0].id, first.id);
  assert.equal((await prisma.vehicle.findUnique({ where: { id: v.id } })).status, 'sold');
  const fin = await prisma.financialTransaction.findMany({ where: { saleId: s.id } });
  assert.ok(fin.some((f) => f.category === 'Comissão de vendedor'));
  const pixTx = fin.find((f) => f.category === 'Venda de veículo - PIX');
  assert.equal(pixTx.date.toISOString().slice(0, 10), '2026-12-20', 'a data da forma de pagamento vai para o Financeiro');
  assert.equal((await notes.findAll(shop.id, {}, as(owner))).items.length, 4);
  assert.equal((await sales.summary(shop.id, undefined, as(owner))).count, 1);
  await assert.rejects(sales.confirm(shop.id, s.id, as(owner)), /já foi confirmada/);
});

test('Cancelar pré-venda: moto volta a ficar disponível e a troca sai', async () => {
  const v = await moto('CAN1A11');
  const s = await sales.create(shop.id, owner.id, { presale: true, vehicleId: v.id, customerId: cust.id, price: 20000, cost: 15000, tradeIns: [{ ...trade, plate: 'TRD2B22' }], payments: [{ method: 'pix', amount: 15000 }] }, as(owner));
  assert.equal(s.status, 'presale');
  await sales.cancel(shop.id, s.id, { reason: 'Cliente desistiu' });
  assert.equal((await prisma.vehicle.findUnique({ where: { id: v.id } })).status, 'available');
  assert.equal(await prisma.vehicle.count({ where: { tradeInSaleId: s.id } }), 0);
  assert.equal((await prisma.sale.findUnique({ where: { id: s.id } })).status, 'canceled');
});

test('Dono/admin pode registrar direto como venda (contrato já entregue)', async () => {
  const v = await moto('DIR1A11');
  const s = await sales.create(shop.id, owner.id, { presale: false, vehicleId: v.id, customerId: cust.id, price: 20000, cost: 15000, payments: [{ method: 'pix', amount: 20000 }] }, as(owner));
  assert.equal(s.status, 'active');
  assert.equal((await prisma.vehicle.findUnique({ where: { id: v.id } })).status, 'sold');
});
