const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
require('reflect-metadata');
const { PrismaClient } = require('../dist/src/generated/prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { pageAllows } = require('../dist/src/common/page-access');
const { PageAccessGuard } = require('../dist/src/common/guards/page-access.guard');
const { SettingsService } = require('../dist/src/settings/settings.service');

const KASSIANA = ['dashboard', 'inventory', 'closing', 'renave', 'ads', 'site'];
let db, server, prisma, svc, shop, owner, admin, kass;
before(async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { PGLiteSocketServer } = await import('@electric-sql/pglite-socket');
  db = await PGlite.create();
  const dir = path.join(__dirname, '../prisma/migrations');
  for (const name of fs.readdirSync(dir).sort()) { const f = path.join(dir, name, 'migration.sql'); if (fs.existsSync(f)) await db.exec(fs.readFileSync(f, 'utf8')); }
  server = new PGLiteSocketServer({ db, port: 55491, host: '127.0.0.1', maxConnections: 10 }); await server.start();
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:55491/postgres', max: 1 }) }); await prisma.$connect();
  svc = new SettingsService(prisma, {}, { get: () => undefined, getOrThrow: () => 'x' }, undefined);
  shop = await prisma.dealership.create({ data: { name: 'Loja', slug: 'loja-telas' } });
  owner = await prisma.user.create({ data: { dealershipId: shop.id, role: 'owner', name: 'Dona', email: 'd@x.invalid', passwordHash: 'x' } });
  admin = await prisma.user.create({ data: { dealershipId: shop.id, role: 'admin', name: 'Adm', email: 'a@x.invalid', passwordHash: 'x' } });
  kass = await prisma.user.create({ data: { dealershipId: shop.id, role: 'seller', name: 'Kassiana', email: 'k@x.invalid', passwordHash: 'x' } });
});
after(async () => { if (prisma) await prisma.$disconnect(); if (server) await server.stop(); if (db) await db.close(); });

test('Telas da Kassiana: libera estoque, fechamento, renave e anúncios; bloqueia vendas, CRM e financeiro', () => {
  const ok = (m, p) => pageAllows(KASSIANA, m, `/api/v1/${p}`);
  for (const p of ['vehicles?page=1', 'vehicles/abc/media', 'financial/closing?month=12', 'financial/summary', 'renave/x', 'ads', 'fiscal/nfe/ref', 'sales/summary', 'auth/me', 'plans/current'])
    assert.equal(ok('GET', p), true, p);
  assert.equal(ok('GET', 'leads'), true);   // o Dashboard mostra os leads (só leitura)
  assert.equal(ok('POST', 'leads'), false);
  assert.equal(ok('POST', 'sales'), false);  // não registra venda
  assert.equal(ok('POST', 'financial'), false);
  assert.equal(ok('POST', 'vehicles'), true); // cadastra veículo
  for (const p of ['crm/leads', 'chat/conversations', 'promissory-notes', 'parts', 'sellers', 'assistant/ask', 'whatsapp/account', 'billing/status', 'novidade'])
    assert.equal(ok('GET', p), false, p);
  assert.equal(ok('GET', 'settings'), true);          // leitura das configurações
  assert.equal(ok('PATCH', 'settings/me'), true);     // minha conta
  assert.equal(ok('POST', 'settings/me/password'), true);
  assert.equal(ok('PATCH', 'settings/dealership'), false);
  assert.equal(ok('GET', 'settings/users'), false);
  assert.equal(ok('PATCH', 'settings/users/1'), false);
});

test('Guarda só age em quem tem telas escolhidas', () => {
  const g = new PageAccessGuard();
  const ctx = (user, url) => ({ switchToHttp: () => ({ getRequest: () => ({ user, method: 'GET', originalUrl: url, url }) }) });
  assert.equal(g.canActivate(ctx(undefined, '/api/v1/leads')), true);
  assert.equal(g.canActivate(ctx({ role: 'admin', pages: null }, '/api/v1/leads')), true);
  assert.throws(() => g.canActivate(ctx({ role: 'admin', pages: KASSIANA }, '/api/v1/chat/conversations')), /não inclui/);
});

test('Só o dono escolhe as telas; lista vazia volta ao padrão', async () => {
  const U = (u) => ({ userId: u.id, dealershipId: shop.id, role: u.role });
  await assert.rejects(svc.updateUser(U(admin), kass.id, { pages: KASSIANA }), /Só o dono/);
  const r = await svc.updateUser(U(owner), kass.id, { role: 'admin', pages: KASSIANA });
  const k = r.users.find((x) => x.id === kass.id);
  assert.equal(k.role, 'admin'); assert.deepEqual(k.pages, KASSIANA);
  await svc.updateUser(U(owner), kass.id, { pages: [] });
  assert.equal((await prisma.user.findUnique({ where: { id: kass.id } })).pages, null);
  await assert.rejects(svc.updateUser(U(owner), kass.id, { pages: KASSIANA }).then(() => svc.updateUser({ ...U(kass), role: 'admin' }, kass.id, { pages: ['financial'] })), /próprio acesso|Só o dono/);
});
