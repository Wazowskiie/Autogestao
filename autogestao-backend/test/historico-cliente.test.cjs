const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
require('reflect-metadata');
const { PrismaClient } = require('../dist/src/generated/prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { CustomersService } = require('../dist/src/customers/customers.service');

let db, server, prisma, svc, shop, owner, sellerA, sellerB, cli;
before(async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { PGLiteSocketServer } = await import('@electric-sql/pglite-socket');
  db = await PGlite.create();
  const dir = path.join(__dirname, '../prisma/migrations');
  for (const name of fs.readdirSync(dir).sort()) { const f = path.join(dir, name, 'migration.sql'); if (fs.existsSync(f)) await db.exec(fs.readFileSync(f, 'utf8')); }
  server = new PGLiteSocketServer({ db, port: 55497, host: '127.0.0.1', maxConnections: 10 }); await server.start();
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:55497/postgres', max: 1 }) }); await prisma.$connect();
  shop = await prisma.dealership.create({ data: { name: 'MILTON MOTOS', slug: 'milton-motos' } });
  const u = (role, email) => prisma.user.create({ data: { dealershipId: shop.id, role, name: email, email, passwordHash: 'unused' } });
  owner = await u('owner', 'dono@h.invalid'); sellerA = await u('seller', 'a@h.invalid'); sellerB = await u('seller', 'b@h.invalid');
  cli = await prisma.customer.create({ data: { dealershipId: shop.id, name: 'RAFAEL DA SILVA' } });
  const v1 = await prisma.vehicle.create({ data: { dealershipId: shop.id, brand: 'Honda', model: 'CG 160', year: 2022, type: 'moto', price: 15000, cost: 11000, plate: 'AAA1A11', status: 'sold' } });
  const v2 = await prisma.vehicle.create({ data: { dealershipId: shop.id, brand: 'Honda', model: 'BROS', year: 2024, type: 'moto', price: 24000, cost: 19000, plate: 'BBB2B22', status: 'sold' } });
  const s1 = await prisma.sale.create({ data: { dealershipId: shop.id, vehicleId: v1.id, customerId: cli.id, sellerId: sellerA.id, price: 15000, cost: 11000, soldAt: new Date('2025-03-10') } });
  await prisma.sale.create({ data: { dealershipId: shop.id, vehicleId: v2.id, customerId: cli.id, sellerId: sellerB.id, price: 24000, cost: 19000, soldAt: new Date('2026-11-01') } });
  const past = new Date(Date.now() - 20 * 864e5), fut = new Date(Date.now() + 20 * 864e5);
  for (const [n, due, paid, paidAt] of [[1, new Date('2025-04-10T12:00:00Z'), true, new Date('2025-04-25T15:00:00Z')], [2, past, false, null], [3, fut, false, null]])
    await prisma.promissoryNote.create({ data: { dealershipId: shop.id, saleId: s1.id, customerId: cli.id, installmentNumber: n, totalInstallments: 3, amount: 500, dueDate: due, paid, paidAt } });
  // Venda antiga quitada bem depois do previsto: última parcela em 2024, quitou em 2026
  const v3 = await prisma.vehicle.create({ data: { dealershipId: shop.id, brand: 'Honda', model: 'POP 110', year: 2020, type: 'moto', price: 8000, cost: 6000, plate: 'CCC3C33', status: 'sold' } });
  const s3 = await prisma.sale.create({ data: { dealershipId: shop.id, vehicleId: v3.id, customerId: cli.id, sellerId: sellerB.id, price: 8000, cost: 6000, soldAt: new Date('2023-12-01') } });
  for (const [n, due, paidAt] of [[1, '2024-06-10', '2024-06-10'], [2, '2024-12-10', '2026-11-30']])
    await prisma.promissoryNote.create({ data: { dealershipId: shop.id, saleId: s3.id, customerId: cli.id, installmentNumber: n, totalInstallments: 2, amount: 1000, dueDate: new Date(due + 'T12:00:00Z'), paid: true, paidAt: new Date(paidAt + 'T15:00:00Z') } });
  await prisma.lead.create({ data: { dealershipId: shop.id, customerId: cli.id, stage: 'won', assignedSellerId: sellerA.id, vehicleId: v1.id } });
  svc = new CustomersService(prisma);
});
after(async () => { if (prisma) await prisma.$disconnect(); if (server) await server.stop(); if (db) await db.close(); });

test('Dono vê todas as compras, promissórias em aberto e vencidas, sem custo', async () => {
  const h = await svc.history(shop.id, cli.id, { userId: owner.id, role: 'owner', dealershipId: shop.id });
  assert.equal(h.summary.purchases, 3);
  assert.equal(h.summary.totalSpent, 47000);
  assert.equal(h.summary.openPromissory, 1000);
  assert.equal(h.summary.overduePromissory, 500);
  assert.equal(h.sales[0].vehicle.plate, 'BBB2B22');
  const p = h.sales[1].promissory;
  assert.deepEqual([p.total, p.paid, p.overdueCount], [3, 1, 1]);
  assert.deepEqual([p.lateCount, p.maxDaysLate, p.payoffDelayDays], [1, 15, null]);
  assert.ok(p.currentDaysOverdue >= 19);
  const antiga = h.sales[2].promissory;
  assert.equal(antiga.expectedEnd.toISOString().slice(0, 10), '2024-12-10');
  assert.equal(antiga.paidOffAt.toISOString().slice(0, 10), '2026-11-30');
  assert.equal(antiga.payoffDelayDays, 720);
  assert.equal(antiga.maxDaysLate, 720);
  assert.deepEqual([h.summary.paidNotes, h.summary.lateNotes, h.summary.maxDaysLate], [3, 2, 720]);
  assert.equal(JSON.stringify(h).includes('"cost"'), false);
  assert.equal(h.leads.length, 1);
});

test('Vendedor vê só as vendas dele', async () => {
  const h = await svc.history(shop.id, cli.id, { userId: sellerA.id, role: 'seller', dealershipId: shop.id });
  assert.deepEqual(h.sales.map((x) => x.vehicle.plate), ['AAA1A11']);
  assert.equal(h.summary.lateNotes, 1);
  await assert.rejects(() => svc.history(shop.id, cli.id, { userId: 'ninguem', role: 'seller', dealershipId: shop.id }));
});
