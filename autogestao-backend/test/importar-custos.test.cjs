// Script de importação dos gastos da planilha de carros
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
require('reflect-metadata');
const { PrismaClient } = require('../dist/src/generated/prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { importCosts } = require('../scripts/importar-custos-carros.cjs');

let db, server, prisma, shop;
const PORT = 55501;
before(async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { PGLiteSocketServer } = await import('@electric-sql/pglite-socket');
  db = await PGlite.create();
  const dir = path.join(__dirname, '../prisma/migrations');
  for (const name of fs.readdirSync(dir).sort()) { const f = path.join(dir, name, 'migration.sql'); if (fs.existsSync(f)) await db.exec(fs.readFileSync(f, 'utf8')); }
  server = new PGLiteSocketServer({ db, port: PORT, host: '127.0.0.1', maxConnections: 10 }); await server.start();
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: `postgresql://postgres:postgres@127.0.0.1:${PORT}/postgres`, max: 1 }) }); await prisma.$connect();
  shop = await prisma.dealership.create({ data: { name: 'Loja', slug: 'loja-importa' } });
});
after(async () => { if (prisma) await prisma.$disconnect(); if (server) await server.stop(); if (db) await db.close(); });

const car = (model, plate, extra = {}) => prisma.vehicle.create({ data: { dealershipId: shop.id, brand: 'VW', model, plate, year: 2015, type: 'car', price: 30000, cost: 20000, ...extra } });
const sheets = [
  { sheet: 'ETIOS 2013 OSV5G33', plate: 'OSV5G33', total: 300, rows: [{ date: '2026-11-01', desc: 'PINTURA', amount: 200 }, { date: null, desc: 'TAXAS DETRAN', amount: 100 }] },
  { sheet: 'ETIOS 2013 OSV-5G33 (antiga)', plate: 'OSV5G33', total: 999, rows: [{ date: '2026-06-01', desc: 'VELHO', amount: 999 }] },
  { sheet: 'GOL PNA7298', plate: 'PNA7298', total: 50, rows: [{ date: '2026-01-01', desc: 'GASOLINA', amount: 50 }] },
  { sheet: 'FOX ABC1D23', plate: 'ABC1D23', total: 10, rows: [{ date: null, desc: 'X', amount: 10 }] },
];
const quiet = () => {};

test('simulação não grava; aplicar usa só a entrada mais recente e não duplica', async () => {
  const etios = await car('Etios', 'OSV-5G33');
  const gol = await car('Gol', 'PNA7298');
  await prisma.vehicleExpense.create({ data: { dealershipId: shop.id, vehicleId: gol.id, kind: 'expense', description: 'manual', amount: 30, status: 'paid' } });

  let r = await importCosts(prisma, sheets, { log: quiet });
  assert.equal(r.imported.length, 1);
  assert.equal(await prisma.vehicleExpense.count({ where: { vehicleId: etios.id } }), 0);
  assert.equal(r.notFound.length, 1);
  assert.match(r.skipped.find((s) => s.plate === 'PNA7298').why, /já tem 1 gasto/);

  r = await importCosts(prisma, sheets, { apply: true, log: quiet });
  const ex = await prisma.vehicleExpense.findMany({ where: { vehicleId: etios.id }, orderBy: { amount: 'asc' } });
  assert.deepEqual(ex.map((e) => Number(e.amount)), [100, 200]);
  assert.ok(ex.every((e) => e.status === 'paid' && e.addToCost && !e.financialTransactionId));

  r = await importCosts(prisma, sheets, { apply: true, log: quiet });
  assert.equal(r.imported.length, 0);
  assert.equal(await prisma.vehicleExpense.count({ where: { vehicleId: etios.id } }), 2);

  r = await importCosts(prisma, sheets, { apply: true, includeWithExpenses: true, log: quiet });
  assert.equal(await prisma.vehicleExpense.count({ where: { vehicleId: gol.id } }), 2);
});
