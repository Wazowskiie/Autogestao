const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
require('reflect-metadata');
const { PrismaClient } = require('../dist/src/generated/prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { InterestRatesService } = require('../dist/src/interest-rates/interest-rates.service');

let db, server, prisma, svc, shop;
before(async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { PGLiteSocketServer } = await import('@electric-sql/pglite-socket');
  db = await PGlite.create();
  const dir = path.join(__dirname, '../prisma/migrations');
  for (const name of fs.readdirSync(dir).sort()) { const f = path.join(dir, name, 'migration.sql'); if (fs.existsSync(f)) await db.exec(fs.readFileSync(f, 'utf8')); }
  server = new PGLiteSocketServer({ db, port: 55481, host: '127.0.0.1', maxConnections: 10 }); await server.start();
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:55481/postgres', max: 1 }) }); await prisma.$connect();
  svc = new InterestRatesService(prisma);
  shop = await prisma.dealership.create({ data: { name: 'Mundo das Motos', slug: 'mdm-sim', minDownPaymentPercent: 65 } });
});
after(async () => { if (prisma) await prisma.$disconnect(); if (server) await server.stop(); if (db) await db.close(); });

test('Caso do relatório: moto de R$ 23.900, entrada mínima 65% arredondada', async () => {
  const r = await svc.simulate(shop.id, { vehiclePrice: 23900 });
  assert.equal(r.minDownPayment, 15600); assert.equal(r.downPayment, 15600); assert.equal(r.financed, 8300);
  const o18 = r.options.find((o) => o.installments === 18);
  assert.equal(o18.installmentValue, 860); assert.equal(o18.total, 15480); // mesma conta de "Gerar promissórias"
  assert.equal(r.best, null); // sem parcela alvo, não escolhe
});

test('Cliente quer pagar R$ 600: não cabe em 18x e mostra a entrada necessária', async () => {
  const r = await svc.simulate(shop.id, { vehiclePrice: 23900, targetInstallment: 600 });
  assert.equal(r.best, null);
  assert.ok(r.neededDownPayment > 15600 && r.neededDownPayment % 100 === 0);
  // com a entrada sugerida, 18x cabe em R$ 600
  const r2 = await svc.simulate(shop.id, { vehiclePrice: 23900, downPayment: r.neededDownPayment, targetInstallment: 600 });
  assert.equal(r2.best.installments, 18); assert.ok(r2.best.installmentValue <= 600);
  // R$ 100 a menos de entrada já não cabe
  const r3 = await svc.simulate(shop.id, { vehiclePrice: 23900, downPayment: r.neededDownPayment - 100, targetInstallment: 600 });
  assert.equal(r3.best, null);
});

test('Escolhe o menor prazo em que a parcela cabe', async () => {
  const r = await svc.simulate(shop.id, { vehiclePrice: 23900, targetInstallment: 1000 });
  assert.ok(r.best);
  const before = r.options.find((o) => o.installments === r.best.installments - 1);
  assert.ok(r.best.installmentValue <= 1000);
  if (before) assert.ok(before.installmentValue > 1000);
});

test('Entrada abaixo do mínimo é sinalizada; entrada inválida é recusada', async () => {
  const r = await svc.simulate(shop.id, { vehiclePrice: 23900, downPayment: 10000, targetInstallment: 1500 });
  assert.equal(r.belowMinimum, true);
  await assert.rejects(svc.simulate(shop.id, { vehiclePrice: 23900, downPayment: 23900 }), /menor que o preço/);
  await assert.rejects(svc.simulate(shop.id, { vehiclePrice: 0 }), /preço/);
});
