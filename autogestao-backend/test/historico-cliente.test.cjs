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
  for (const [n, due, paid] of [[1, new Date('2025-04-10'), true], [2, past, false], [3, fut, false]])
    await prisma.promissoryNote.create({ data: { dealershipId: shop.id, saleId: s1.id, customerId: cli.id, installmentNumber: n, totalInstallments: 3, amount: 500, dueDate: due, paid } });
  await prisma.lead.create({ data: { dealershipId: shop.id, customerId: cli.id, stage: 'won', assignedSellerId: sellerA.id, vehicleId: v1.id } });
  svc = new CustomersService(prisma);
});
after(async () => { if (prisma) await prisma.$disconnect(); if (server) await server.stop(); if (db) await db.close(); });

test('Dono vê todas as compras, promissórias em aberto e vencidas, sem custo', async () => {
  const h = await svc.history(shop.id, cli.id, { userId: owner.id, role: 'owner', dealershipId: shop.id });
  assert.equal(h.summary.purchases, 2);
  assert.equal(h.summary.totalSpent, 39000);
  assert.equal(h.summary.openPromissory, 1000);
  assert.equal(h.summary.overduePromissory, 500);
  assert.equal(h.sales[0].vehicle.plate, 'BBB2B22');
  const p = h.sales[1].promissory;
  assert.deepEqual([p.total, p.paid, p.overdueCount], [3, 1, 1]);
  assert.equal(JSON.stringify(h).includes('"cost"'), false);
  assert.equal(h.leads.length, 1);
});

test('Vendedor vê só as vendas dele', async () => {
  const h = await svc.history(shop.id, cli.id, { userId: sellerA.id, role: 'seller', dealershipId: shop.id });
  assert.deepEqual(h.sales.map((x) => x.vehicle.plate), ['AAA1A11']);
  await assert.rejects(() => svc.history(shop.id, cli.id, { userId: 'ninguem', role: 'seller', dealershipId: shop.id }));
});
