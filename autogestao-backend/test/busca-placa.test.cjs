// Busca do estoque por placa (com/sem hífen), por várias palavras e por versão
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
require('reflect-metadata');
const { PrismaClient } = require('../dist/src/generated/prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { vehicleSearchTerms } = require('../dist/src/vehicles/vehicles.service');

let db, server, prisma, shop;
const PORT = 55481;

before(async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { PGLiteSocketServer } = await import('@electric-sql/pglite-socket');
  db = await PGlite.create();
  const dir = path.join(__dirname, '../prisma/migrations');
  for (const name of fs.readdirSync(dir).sort()) { const f = path.join(dir, name, 'migration.sql'); if (fs.existsSync(f)) await db.exec(fs.readFileSync(f, 'utf8')); }
  server = new PGLiteSocketServer({ db, port: PORT, host: '127.0.0.1', maxConnections: 10 }); await server.start();
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: `postgresql://postgres:postgres@127.0.0.1:${PORT}/postgres`, max: 1 }) }); await prisma.$connect();
  shop = await prisma.dealership.create({ data: { name: 'Loja', slug: 'loja-busca-placa' } });
  const v = (brand, model, version, plate, color) => prisma.vehicle.create({ data: { dealershipId: shop.id, brand, model, version, plate, color, year: 2024, type: 'moto', price: 10000, cost: 8000 } });
  await v('Honda', 'CG 160 Start', 'Start', 'SBG7D72', 'Preta');
  await v('Honda', 'CG 160 FAN', 'FAN', 'UUG6A87', 'Vermelha');
  await v('Ford', 'KA SE 1.0', 'HA', 'PMD-4869', 'Prata'); // placa antiga salva com hífen
});
after(async () => { if (prisma) await prisma.$disconnect(); if (server) await server.stop(); if (db) await db.close(); });

const find = async (q) => (await prisma.vehicle.findMany({ where: { dealershipId: shop.id, AND: vehicleSearchTerms(q) }, orderBy: { model: 'asc' } })).map((x) => x.model);

test('acha pela placa com ou sem hífen, minúscula e pedaço', async () => {
  assert.deepEqual(await find('SBG7D72'), ['CG 160 Start']);
  assert.deepEqual(await find('sbg-7d72'), ['CG 160 Start']);
  assert.deepEqual(await find('SBG 7D72'), ['CG 160 Start']);
  assert.deepEqual(await find('7d72'), ['CG 160 Start']);
  assert.deepEqual(await find('PMD4869'), ['KA SE 1.0']);
  assert.deepEqual(await find('pmd-4869'), ['KA SE 1.0']);
});

test('várias palavras: marca + modelo + versão/cor', async () => {
  assert.deepEqual(await find('honda cg'), ['CG 160 FAN', 'CG 160 Start']);
  assert.deepEqual(await find('honda fan'), ['CG 160 FAN']);
  assert.deepEqual(await find('cg vermelha'), ['CG 160 FAN']);
  assert.deepEqual(await find('yamaha'), []);
});
