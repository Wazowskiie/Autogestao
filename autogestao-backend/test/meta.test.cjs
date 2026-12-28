const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
const { createHmac } = require('node:crypto');
require('reflect-metadata');
const { PrismaClient } = require('../dist/src/generated/prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { MetaService, parseLeadFields, localPhone } = require('../dist/src/meta/meta.service');
const { TokenEncryptionService } = require('../dist/src/common/crypto/token-encryption.service');
const { pageAllows } = require('../dist/src/common/page-access');

let db, server, prisma, meta, shop, owner, ana, calls = [];
const SECRET = 'segredo-do-app';
const as = (u) => ({ userId: u.id, dealershipId: shop.id, role: u.role });
const sign = (body) => { const raw = Buffer.from(JSON.stringify(body)); return [raw, 'sha256=' + createHmac('sha256', SECRET).update(raw).digest('hex')]; };
const graph = {
  '123456?fields=name,instagram_business_account': { name: 'Milton Motos', instagram_business_account: { id: '1789', username: 'miltonmotos' } },
  '123456/subscribed_apps': { success: true },
  '555?fields=created_time': { created_time: '2026-12-28T10:00:00+0000', ad_name: 'CG 160 oferta', form_id: 'f1', platform: 'ig',
    field_data: [{ name: 'full_name', values: ['Maria Souza'] }, { name: 'phone_number', values: ['+5585999990000'] }, { name: 'email', values: ['MARIA@X.COM'] }, { name: 'qual_moto_procura?', values: ['CG 160'] }] },
  'PSID1?fields=first_name': { first_name: 'João', last_name: 'Lima', name: 'João Lima' },
  'IGSID1?fields=name,username': { name: '', username: 'carlos.moto' },
};
before(async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { PGLiteSocketServer } = await import('@electric-sql/pglite-socket');
  db = await PGlite.create();
  const dir = path.join(__dirname, '../prisma/migrations');
  for (const name of fs.readdirSync(dir).sort()) { const f = path.join(dir, name, 'migration.sql'); if (fs.existsSync(f)) await db.exec(fs.readFileSync(f, 'utf8')); }
  server = new PGLiteSocketServer({ db, port: 55501, host: '127.0.0.1', maxConnections: 10 }); await server.start();
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:55501/postgres', max: 1 }) }); await prisma.$connect();
  meta = new MetaService(prisma, new TokenEncryptionService({ get: () => 'chave-de-teste-bem-longa' }));
  meta.fetchImpl = async (url, init) => {
    calls.push([init?.method ?? 'GET', url]);
    const key = Object.keys(graph).find((k) => url.includes(`/${k}`));
    return { ok: !!key, status: key ? 200 : 404, json: async () => (key ? graph[key] : { error: { code: 100, message: 'not found' } }) };
  };
  shop = await prisma.dealership.create({ data: { name: 'MILTON', slug: 'milton-meta', crmSettings: { roundRobin: true } } });
  owner = await prisma.user.create({ data: { dealershipId: shop.id, role: 'owner', name: 'Dono', email: 'd@m.invalid', passwordHash: 'x' } });
  ana = await prisma.user.create({ data: { dealershipId: shop.id, role: 'seller', name: 'Ana', email: 'a@m.invalid', passwordHash: 'x' } });
  process.env.META_APP_SECRET = SECRET;
});
after(async () => { delete process.env.META_APP_SECRET; if (prisma) await prisma.$disconnect(); if (server) await server.stop(); if (db) await db.close(); });

test('Lê nome, telefone, e-mail e as outras respostas do formulário', () => {
  const r = parseLeadFields([{ name: 'first_name', values: ['Ana'] }, { name: 'last_name', values: ['Paula'] }, { name: 'telefone', values: ['(85) 9 9999-0000'] }, { name: 'entrada', values: ['R$ 2 mil'] }]);
  assert.deepEqual([r.name, r.phone, r.email, r.answers], ['Ana Paula', '(85) 9 9999-0000', null, ['entrada: R$ 2 mil']]);
  assert.equal(localPhone('+55 85 99999-0000'), '85999990000');
  assert.equal(localPhone('123'), null);
});

test('Conectar a página: confere na Meta, acha o Instagram e assina os avisos; vendedor não pode', async () => {
  await assert.rejects(meta.connect(as(ana), { pageId: '123456', accessToken: 'tok' }), /dono ou o administrador/);
  const r = await meta.connect(as(owner), { pageId: '123456', accessToken: 'tok-da-pagina' });
  assert.deepEqual([r.connected, r.pageName, r.instagramUsername], [true, 'Milton Motos', 'miltonmotos']);
  assert.ok(calls.some(([m, u]) => m === 'POST' && u.includes('123456/subscribed_apps?subscribed_fields=leadgen,messages')));
  const stored = await prisma.metaPage.findUnique({ where: { dealershipId: shop.id } });
  assert.notEqual(stored.accessTokenEnc, 'tok-da-pagina', 'token guardado criptografado');
  assert.equal(await meta.verify('subscribe', stored.verifyToken, 'abc'), 'abc');
});

test('Webhook sem assinatura certa é recusado', async () => {
  const body = { object: 'page', entry: [{ id: '123456', changes: [{ field: 'leadgen', value: { leadgen_id: '555' } }] }] };
  await assert.rejects(meta.receive(Buffer.from(JSON.stringify(body)), 'sha256=' + '0'.repeat(64), body), /Assinatura inválida/);
  await assert.rejects(meta.receive(Buffer.from(JSON.stringify(body)), undefined, body), /Assinatura ausente/);
});

test('Lead do anúncio vira lead no CRM (com vendedor do rodízio e tarefa), sem duplicar', async () => {
  const body = { object: 'page', entry: [{ id: '123456', changes: [{ field: 'leadgen', value: { leadgen_id: '555', page_id: '123456' } }] }] };
  const [raw, sig] = sign(body);
  assert.equal((await meta.receive(raw, sig, body)).received, 1);
  assert.equal((await meta.receive(raw, sig, body)).received, 0, 'a Meta reenvia: não duplica');
  const lead = await prisma.lead.findFirst({ where: { dealershipId: shop.id }, include: { customer: true, tasks: true } });
  assert.deepEqual([lead.source, lead.assignedSellerId, lead.customer.name, lead.customer.phone, lead.customer.email], ['instagram', ana.id, 'Maria Souza', '85999990000', 'maria@x.com']);
  assert.match(lead.notes, /CG 160 oferta/); assert.match(lead.notes, /qual moto procura\?: CG 160/);
  assert.equal(lead.tasks[0].assignedUserId, ana.id);
});

test('Direct do Messenger e do Instagram: primeira mensagem cria o lead, as próximas entram no histórico', async () => {
  const fb = { object: 'page', entry: [{ id: '123456', messaging: [{ sender: { id: 'PSID1' }, recipient: { id: '123456' }, timestamp: 1798460000000, message: { mid: 'm1', text: 'Tem CG 160?' } }] }] };
  let [raw, sig] = sign(fb);
  assert.equal((await meta.receive(raw, sig, fb)).received, 1);
  const fb2 = { object: 'page', entry: [{ id: '123456', messaging: [
    { sender: { id: 'PSID1' }, recipient: { id: '123456' }, message: { mid: 'm2', text: 'Aceita troca?' } },
    { sender: { id: '123456' }, recipient: { id: 'PSID1' }, message: { mid: 'm3', text: 'Aceitamos', is_echo: true } },
  ] }] };
  [raw, sig] = sign(fb2);
  assert.equal((await meta.receive(raw, sig, fb2)).received, 1, 'eco da própria página não conta');
  const joao = await prisma.customer.findFirst({ where: { dealershipId: shop.id, name: 'João Lima' } });
  const leads = await prisma.lead.findMany({ where: { customerId: joao.id } });
  assert.equal(leads.length, 1); assert.equal(leads[0].source, 'facebook');
  const acts = await prisma.crmActivity.findMany({ where: { leadId: leads[0].id, kind: 'messenger_in' }, orderBy: { occurredAt: 'asc' } });
  assert.deepEqual(acts.map((a) => a.content), ['Facebook: Tem CG 160?', 'Facebook: Aceita troca?']);
  assert.equal(await prisma.crmTask.count({ where: { leadId: leads[0].id, status: 'open' } }), 1, 'uma tarefa de responder');

  const ig = { object: 'instagram', entry: [{ id: '1789', messaging: [{ sender: { id: 'IGSID1' }, recipient: { id: '1789' }, message: { mid: 'ig1', attachments: [{ type: 'image' }] } }] }] };
  [raw, sig] = sign(ig);
  assert.equal((await meta.receive(raw, sig, ig)).received, 1);
  const carlos = await prisma.customer.findFirst({ where: { dealershipId: shop.id, name: '@carlos.moto' } });
  const l = await prisma.lead.findFirst({ where: { customerId: carlos.id } });
  assert.equal(l.source, 'instagram');
});

test('Permissões por tela: configurar o Meta e os relatórios exigem a tela Configurações', () => {
  assert.equal(pageAllows(['settings'], 'POST', '/api/v1/meta/page'), true);
  assert.equal(pageAllows(['leads'], 'POST', '/api/v1/meta/page'), false);
  assert.equal(pageAllows(['settings'], 'GET', '/api/v1/reports/sales'), true);
});
