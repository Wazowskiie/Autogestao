// Restante de entrada: parte da entrada paga depois, a receber no vencimento, com promissória própria
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
require('reflect-metadata');
const { PrismaClient } = require('../dist/src/generated/prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { SalesService } = require('../dist/src/sales/sales.service');

let db, server, prisma, sales, shop, owner, cliente;
const PORT = 55491;

before(async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { PGLiteSocketServer } = await import('@electric-sql/pglite-socket');
  db = await PGlite.create();
  const dir = path.join(__dirname, '../prisma/migrations');
  for (const name of fs.readdirSync(dir).sort()) { const f = path.join(dir, name, 'migration.sql'); if (fs.existsSync(f)) await db.exec(fs.readFileSync(f, 'utf8')); }
  server = new PGLiteSocketServer({ db, port: PORT, host: '127.0.0.1', maxConnections: 10 }); await server.start();
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: `postgresql://postgres:postgres@127.0.0.1:${PORT}/postgres`, max: 1 }) }); await prisma.$connect();
  sales = new SalesService(prisma);
  shop = await prisma.dealership.create({ data: { name: 'Loja', slug: 'loja-restante-entrada' } });
  owner = await prisma.user.create({ data: { dealershipId: shop.id, role: 'owner', name: 'dono', email: 'dono-re@x.invalid', passwordHash: 'x' } });
  cliente = await prisma.customer.create({ data: { dealershipId: shop.id, name: 'Joana Cliente' } });
});
after(async () => { if (prisma) await prisma.$disconnect(); if (server) await server.stop(); if (db) await db.close(); });

const moto = (model) => prisma.vehicle.create({ data: { dealershipId: shop.id, brand: 'Honda', model, year: 2025, type: 'moto', price: 20000, cost: 15000 } });
const actor = () => ({ userId: owner.id, dealershipId: shop.id, role: 'owner' });

test('restante de entrada fica a receber no vencimento e sai nos documentos', async () => {
  const v = await moto('CG 160');
  const sale = await sales.create(shop.id, owner.id, {
    vehicleId: v.id, customerId: cliente.id, price: 20000, cost: 15000, soldAt: '2026-12-10',
    payments: [{ method: 'pix', amount: 18000 }, { method: 'down_rest', amount: 2000, paymentDate: '2027-01-10' }],
  }, actor());
  const tx = await prisma.financialTransaction.findFirst({ where: { saleId: sale.id, category: 'Venda de veículo - Restante de entrada' } });
  assert.equal(Number(tx.amount), 2000);
  assert.equal(tx.paid, false);
  assert.equal(tx.date.toISOString().slice(0, 10), '2027-01-10');

  let docs = await sales.documents(shop.id, sale.id);
  const rest = docs.payments.find((p) => p.method === 'down_rest');
  assert.equal(rest.amount, 2000);
  assert.equal(rest.paid, false);

  await prisma.financialTransaction.update({ where: { id: tx.id }, data: { paid: true, paidAt: new Date() } });
  docs = await sales.documents(shop.id, sale.id);
  assert.equal(docs.payments.find((p) => p.method === 'down_rest').paid, true);
});

test('restante de entrada sem vencimento é recusado', async () => {
  const v = await moto('Biz');
  await assert.rejects(
    sales.create(shop.id, owner.id, {
      vehicleId: v.id, customerId: cliente.id, price: 20000, cost: 15000,
      payments: [{ method: 'pix', amount: 18000 }, { method: 'down_rest', amount: 2000 }],
    }, actor()),
    /vencimento do restante/,
  );
});

test('resumo das vendas filtra por vendedor e lista quem vendeu', async () => {
  const all = await sales.summary(shop.id, {}, actor());
  assert.ok(all.count >= 1);
  assert.deepEqual(all.sellers.map((s) => s.id), [owner.id]);
  const mine = await sales.summary(shop.id, {}, actor(), owner.id);
  assert.equal(mine.count, all.count);
  const other = await sales.summary(shop.id, {}, actor(), '00000000-0000-0000-0000-000000000000');
  assert.equal(other.count, 0);
  assert.equal(other.sellers.length, 1);
});

test('1ª parcela tem que ser no mês seguinte ao da alienação', async () => {
  const { PromissoryNotesService } = require('../dist/src/promissory-notes/promissory-notes.service');
  const notes = new PromissoryNotesService(prisma);
  const v = await moto('Pop 110');
  const sale = await sales.create(shop.id, owner.id, {
    vehicleId: v.id, customerId: cliente.id, price: 20000, cost: 15000, soldAt: '2026-12-10',
    alienationFee: 750, alienationDueDate: '2027-01-14',
    payments: [{ method: 'pix', amount: 8000 }, { method: 'promissory', amount: 12000, installments: 10 }],
  }, actor());
  await assert.rejects(notes.create(shop.id, { saleId: sale.id, customerId: cliente.id, totalInstallments: 10, totalAmount: 15000, firstDueDate: '2027-01-14' }, actor()), /mês seguinte ao da alienação \(a partir de 02\/2027\)/);
  await notes.create(shop.id, { saleId: sale.id, customerId: cliente.id, totalInstallments: 10, totalAmount: 15000, firstDueDate: '2027-02-14' }, actor());
  assert.equal(await prisma.promissoryNote.count({ where: { saleId: sale.id } }), 10);
});
