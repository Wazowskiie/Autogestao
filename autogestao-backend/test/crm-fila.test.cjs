const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
require('reflect-metadata');
const { PrismaClient } = require('../dist/src/generated/prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { CrmService } = require('../dist/src/crm/crm.service');

let db, server, prisma, crm, shop, owner, ana, beto, cli;
const as = (u) => ({ userId: u.id, dealershipId: shop.id, role: u.role });
before(async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { PGLiteSocketServer } = await import('@electric-sql/pglite-socket');
  db = await PGlite.create();
  const dir = path.join(__dirname, '../prisma/migrations');
  for (const name of fs.readdirSync(dir).sort()) { const f = path.join(dir, name, 'migration.sql'); if (fs.existsSync(f)) await db.exec(fs.readFileSync(f, 'utf8')); }
  server = new PGLiteSocketServer({ db, port: 55500, host: '127.0.0.1', maxConnections: 10 }); await server.start();
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:55500/postgres', max: 1 }) }); await prisma.$connect();
  crm = new CrmService(prisma);
  shop = await prisma.dealership.create({ data: { name: 'MILTON', slug: 'milton-fila' } });
  owner = await prisma.user.create({ data: { dealershipId: shop.id, role: 'owner', name: 'Dono', email: 'd@f.invalid', passwordHash: 'x' } });
  ana = await prisma.user.create({ data: { dealershipId: shop.id, role: 'seller', name: 'Ana', email: 'a@f.invalid', passwordHash: 'x', createdAt: new Date(Date.now() - 2000) } });
  beto = await prisma.user.create({ data: { dealershipId: shop.id, role: 'seller', name: 'Beto', email: 'b@f.invalid', passwordHash: 'x', createdAt: new Date(Date.now() - 1000) } });
  cli = await prisma.customer.create({ data: { dealershipId: shop.id, name: 'Cliente' } });
});
after(async () => { if (prisma) await prisma.$disconnect(); if (server) await server.stop(); if (db) await db.close(); });

const lead = (data = {}) => prisma.lead.create({ data: { dealershipId: shop.id, customerId: cli.id, stage: 'new', source: 'whatsapp', ...data } });

test('Fila: vendedor vê os leads sem responsável e pega um; o outro não consegue pegar o mesmo', async () => {
  const l1 = await lead(); const l2 = await lead();
  await lead({ stage: 'won' }); await lead({ archivedAt: new Date() }); await lead({ assignedSellerId: beto.id });
  await prisma.crmTask.create({ data: { dealershipId: shop.id, leadId: l1.id, title: 'Responder Cliente (WhatsApp)', dueAt: new Date() } });
  assert.equal((await crm.list(as(ana), {})).items?.length ?? (await crm.list(as(ana), {})).length, 0, 'sem a fila, Ana não vê nada');
  const fila = await crm.list(as(ana), { queue: true });
  const ids = (fila.items ?? fila).map((x) => x.id).sort();
  assert.deepEqual(ids, [l1.id, l2.id].sort());
  assert.equal((await crm.summary(as(ana), {})).queue, 2);
  await crm.claim(as(ana), l1.id);
  assert.equal((await prisma.lead.findUnique({ where: { id: l1.id } })).assignedSellerId, ana.id);
  assert.equal((await prisma.crmTask.findFirst({ where: { leadId: l1.id } })).assignedUserId, ana.id, 'a tarefa vai junto');
  await assert.rejects(crm.claim(as(beto), l1.id), /Ana já pegou/);
  assert.equal((await crm.summary(as(beto), {})).queue, 1);
});

test('Dividir sem responsável: rodízio entre os vendedores ativos (só dono/admin)', async () => {
  for (let i = 0; i < 4; i++) await lead();
  await assert.rejects(crm.distribute(as(ana)), /gestores/);
  const r = await crm.distribute(as(owner));
  assert.equal(r.distributed, 5);
  assert.deepEqual(r.sellers.map((s) => s.count).sort(), [2, 3]);
  assert.equal(await prisma.lead.count({ where: { dealershipId: shop.id, assignedSellerId: null, archivedAt: null, stage: 'new' } }), 0);
  assert.equal((await crm.summary(as(owner), {})).queue, 0);
});
