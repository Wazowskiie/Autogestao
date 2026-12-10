const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path'); const crypto = require('node:crypto');
require('reflect-metadata');
const { PrismaClient } = require('../dist/src/generated/prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { WhatsappService, phoneVariants, messageText } = require('../dist/src/whatsapp/whatsapp.service');
const { TokenEncryptionService } = require('../dist/src/common/crypto/token-encryption.service');
const { normalizeSocialLinks, socialUrls } = require('../dist/src/settings/social-links');
const { StorefrontService } = require('../dist/src/storefront/storefront.service');
let db, server, prisma, wa, shop, owner, seller, U, calls = [];
const SECRET = 'app-secret-123';
before(async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { PGLiteSocketServer } = await import('@electric-sql/pglite-socket');
  db = await PGlite.create();
  const dir = path.join(__dirname, '../prisma/migrations');
  for (const name of fs.readdirSync(dir).sort()) { const f = path.join(dir, name, 'migration.sql'); if (fs.existsSync(f)) await db.exec(fs.readFileSync(f, 'utf8')); }
  server = new PGLiteSocketServer({ db, port: 55490, host: '127.0.0.1', maxConnections: 10 }); await server.start();
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:55490/postgres', max: 1 }) }); await prisma.$connect();
  wa = new WhatsappService(prisma, new TokenEncryptionService({ get: () => 'chave-de-teste-bem-longa' }));
  shop = await prisma.dealership.create({ data: { name: 'Chronos', slug: 'chronos-wa', crmSettings: { roundRobin: true, slaHours: 2 } } });
  owner = await prisma.user.create({ data: { dealershipId: shop.id, role: 'owner', name: 'Dona', email: 'dona@wa.invalid', passwordHash: 'x' } });
  seller = await prisma.user.create({ data: { dealershipId: shop.id, role: 'seller', name: 'Vini', email: 'vini@wa.invalid', passwordHash: 'x' } });
  U = { userId: owner.id, dealershipId: shop.id, role: 'owner' };
  wa.fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (url.includes('/messages')) return { ok: true, status: 200, json: async () => ({ messages: [{ id: `wamid.out${calls.length}` }] }) };
    return { ok: true, status: 200, json: async () => ({ display_phone_number: '+55 85 99999-0000', verified_name: 'Chronos Auto' }) };
  };
});
after(async () => { if (prisma) await prisma.$disconnect(); if (server) await server.stop(); if (db) await db.close(); });

const payload = (msgs, statuses) => ({ object: 'whatsapp_business_account', entry: [{ id: 'WABA', changes: [{ field: 'messages', value: {
  messaging_product: 'whatsapp', metadata: { display_phone_number: '5585999990000', phone_number_id: '1234567890' },
  ...(msgs ? { contacts: msgs.map((m) => ({ wa_id: m.from, profile: { name: m.name } })), messages: msgs.map(({ name, ...m }) => m) } : {}),
  ...(statuses ? { statuses } : {}),
} }] }] });
const signed = (body, secret = SECRET) => { const raw = Buffer.from(JSON.stringify(body)); return [raw, 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex'), JSON.parse(raw)]; };

test('Números brasileiros com e sem o 9 e tipos de mensagem', () => {
  assert.ok(phoneVariants('558591234567').includes('85991234567'));
  assert.ok(phoneVariants('5585991234567').includes('8591234567'));
  assert.deepEqual(messageText({ type: 'image', image: { caption: 'essa aqui' } }), { type: 'image', body: '[Foto] essa aqui' });
  assert.equal(messageText({ type: 'audio', audio: { voice: true } }).body, '[Áudio de voz]');
});

test('Redes sociais: link ou @ ficam limpos', () => {
  const s = normalizeSocialLinks({ whatsapp: '+55 (85) 99999-8888', instagram: 'https://www.instagram.com/chronosauto/?hl=pt', facebook: 'facebook.com/chronosauto', tiktok: '@chronos.auto', youtube: 'chronos', website: 'chronosauto.com.br' });
  assert.deepEqual(s, { whatsapp: '85999998888', instagram: 'chronosauto', facebook: 'chronosauto', tiktok: 'chronos.auto', youtube: '@chronos', website: 'https://chronosauto.com.br' });
  assert.throws(() => normalizeSocialLinks({ instagram: 'https://facebook.com/x' }), /não parece ser do Instagram/);
  assert.throws(() => normalizeSocialLinks({ whatsapp: '123' }), /WhatsApp da loja inválido/);
  assert.equal(socialUrls(s).tiktok, 'https://tiktok.com/@chronos.auto');
});

test('Site mostra as redes da loja', async () => {
  await prisma.dealership.update({ where: { id: shop.id }, data: { socialLinks: { instagram: 'chronosauto', whatsapp: '85999998888' } } });
  const d = await new StorefrontService(prisma).getDealership('chronos-wa');
  assert.equal(d.social.instagram, 'https://instagram.com/chronosauto'); assert.equal(d.whatsapp, '85999998888');
});

test('Conectar: salva criptografado, testa na Meta e devolve o endereço do webhook', async () => {
  await assert.rejects(wa.saveAccount({ ...U, role: 'seller', userId: seller.id }, { phoneNumberId: '1234567890', accessToken: 't', appSecret: 's' }), /dono/);
  const a = await wa.saveAccount(U, { phoneNumberId: '1234567890', wabaId: '999', accessToken: 'EAAtoken', appSecret: SECRET });
  assert.equal(a.status, 'connected'); assert.equal(a.verifiedName, 'Chronos Auto'); assert.ok(a.verifyToken.length >= 20);
  const row = await prisma.whatsappAccount.findUnique({ where: { dealershipId: shop.id } });
  assert.ok(!row.accessTokenEnc.includes('EAAtoken'));
  assert.match(calls[0].init.headers.Authorization, /Bearer EAAtoken/);
  assert.equal(await wa.verify('subscribe', a.verifyToken, '42'), '42');
  await assert.rejects(wa.verify('subscribe', 'errado', '42'), /não confere/);
  const s = await wa.account({ ...U, role: 'seller', userId: seller.id });
  assert.equal(s.verifyToken, undefined);
});

test('Mensagem recebida vira lead, tarefa e histórico; repetida não duplica; assinatura errada é recusada', async () => {
  const [raw, sig, body] = signed(payload([{ from: '558591234567', id: 'wamid.in1', timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'Oi, a CG 160 ainda tá disponível?' }, name: 'Carlos Lima' }]));
  await assert.rejects(wa.receive(raw, 'sha256=' + 'a'.repeat(64), body), /Assinatura inválida/);
  const r = await wa.receive(raw, sig, body);
  assert.equal(r.received, 1);
  const again = await wa.receive(raw, sig, body);
  assert.equal(again.received, 0);
  const lead = await prisma.lead.findFirst({ where: { dealershipId: shop.id }, include: { customer: true } });
  assert.equal(lead.source, 'whatsapp'); assert.equal(lead.customer.name, 'Carlos Lima'); assert.equal(lead.customer.phone, '85991234567');
  assert.equal(lead.assignedSellerId, seller.id);
  const tasks = await prisma.crmTask.findMany({ where: { leadId: lead.id } });
  assert.equal(tasks.length, 1); assert.match(tasks[0].title, /Responder Carlos \(WhatsApp\)/);
  // segunda mensagem do mesmo número (agora com o 9) cai no mesmo lead e não cria outra tarefa
  const [raw2, sig2, body2] = signed(payload([{ from: '5585991234567', id: 'wamid.in2', timestamp: String(Math.floor(Date.now() / 1000)), type: 'image', image: { caption: 'minha moto pra troca' }, name: 'Carlos Lima' }]));
  await wa.receive(raw2, sig2, body2);
  assert.equal(await prisma.lead.count({ where: { dealershipId: shop.id } }), 1);
  assert.equal(await prisma.crmTask.count({ where: { leadId: lead.id } }), 1);
  assert.equal((await wa.unread(U)).count, 2);
});

test('Responder pelo sistema dentro de 24h; status de leitura; fora da janela é bloqueado', async () => {
  const lead = await prisma.lead.findFirst({ where: { dealershipId: shop.id } });
  const conv = await wa.conversation(U, lead.id);
  assert.equal(conv.items.length, 2); assert.ok(conv.windowOpenUntil); assert.equal(conv.connected, true);
  assert.equal((await wa.unread(U)).count, 0);
  const after = await wa.send({ userId: seller.id, dealershipId: shop.id, role: 'seller' }, lead.id, 'Oi Carlos! Tá sim, por R$ 15.900. Quer vir ver?');
  const out = after.items.at(-1);
  assert.equal(out.direction, 'out'); assert.equal(out.status, 'sent');
  const sent = JSON.parse(calls.at(-1).init.body);
  assert.equal(sent.to, '5585991234567'); assert.equal(sent.text.body, 'Oi Carlos! Tá sim, por R$ 15.900. Quer vir ver?');
  const l = await prisma.lead.findUnique({ where: { id: lead.id } });
  assert.equal(l.stage, 'contacted'); assert.ok(l.firstContactAt);
  assert.equal(await prisma.crmTask.count({ where: { leadId: lead.id, status: 'open' } }), 0);
  const msg = await prisma.whatsappMessage.findFirst({ where: { direction: 'out' } });
  const [raw, sig, body] = signed(payload(null, [{ id: msg.waMessageId, status: 'read', timestamp: '1', recipient_id: '5585991234567' }]));
  await wa.receive(raw, sig, body);
  const [rawD, sigD, bodyD] = signed(payload(null, [{ id: msg.waMessageId, status: 'delivered', timestamp: '1', recipient_id: '5585991234567' }]));
  await wa.receive(rawD, sigD, bodyD);
  assert.equal((await prisma.whatsappMessage.findUnique({ where: { id: msg.id } })).status, 'read');
  // outro vendedor não vê a conversa
  const other = await prisma.user.create({ data: { dealershipId: shop.id, role: 'seller', name: 'Outro', email: 'outro@wa.invalid', passwordHash: 'x' } });
  await assert.rejects(wa.conversation({ userId: other.id, dealershipId: shop.id, role: 'seller' }, lead.id), /não encontrado/);
  // janela fechada
  await prisma.whatsappMessage.updateMany({ where: { direction: 'in' }, data: { sentAt: new Date(Date.now() - 2 * 86400000) } });
  await assert.rejects(wa.send(U, lead.id, 'oi'), /janela de 24 horas/);
});

test('Número de outra conta é ignorado', async () => {
  const body = payload([{ from: '5511999990000', id: 'wamid.x', timestamp: '1', type: 'text', text: { body: 'oi' } }]);
  body.entry[0].changes[0].value.metadata.phone_number_id = '000';
  const r = await wa.receive(Buffer.from(JSON.stringify(body)), undefined, body);
  assert.equal(r.ignored, true);
});

test('Conectar WhatsApp com um clique: troca o código, confere o número, liga o webhook e registra', async () => {
  const shop2 = await prisma.dealership.create({ data: { name: 'Loja Dois', slug: 'loja-dois-wa', crmSettings: { roundRobin: true, slaHours: 2 } } });
  const own2 = await prisma.user.create({ data: { dealershipId: shop2.id, role: 'owner', name: 'Dono 2', email: 'dono2@wa.invalid', passwordHash: 'x' } });
  const U2 = { userId: own2.id, dealershipId: shop2.id, role: 'owner' };
  const saved = { ...process.env };
  const prevFetch = wa.fetchImpl; const es = [];
  try {
    delete process.env.META_APP_ID; delete process.env.META_APP_SECRET; delete process.env.META_ES_CONFIG_ID;
    assert.deepEqual(wa.embeddedConfig(U2), { enabled: false });
    await assert.rejects(wa.embeddedSignup(U2, { code: 'codigo-123456', phoneNumberId: '5550001111', wabaId: '7770001111' }), /ainda não foi configurada/);
    Object.assign(process.env, { META_APP_ID: '1136', META_APP_SECRET: 'segredo-do-app', META_ES_CONFIG_ID: '888', META_WEBHOOK_VERIFY_TOKEN: 'token-global-abc' });
    assert.throws(() => wa.embeddedConfig({ ...U2, role: 'seller' }), /dono/);
    const cfg = wa.embeddedConfig(U2);
    assert.equal(cfg.enabled, true); assert.equal(cfg.appId, '1136'); assert.equal(cfg.configId, '888'); assert.equal(cfg.appSecret, undefined);

    wa.fetchImpl = async (url, init) => {
      es.push({ url, init });
      if (url.includes('oauth/access_token')) return { ok: true, status: 200, json: async () => ({ access_token: 'EAAloja2', expires_in: 5184000 }) };
      if (url.includes('/phone_numbers')) return { ok: true, status: 200, json: async () => ({ data: [{ id: '5550001111' }] }) };
      if (url.includes('/subscribed_apps') || url.includes('/register')) return { ok: true, status: 200, json: async () => ({ success: true }) };
      return { ok: true, status: 200, json: async () => ({ display_phone_number: '+55 85 98888-0000', verified_name: 'Loja Dois' }) };
    };
    // número que não é da conta autorizada é recusado
    await assert.rejects(wa.embeddedSignup(U2, { code: 'codigo-123456', phoneNumberId: '1234567890', wabaId: '7770001111' }), /já está ligado a outra loja/);
    await assert.rejects(wa.embeddedSignup(U2, { code: 'codigo-123456', phoneNumberId: '5550009999', wabaId: '7770001111' }), /não pertence/);

    es.length = 0;
    const a = await wa.embeddedSignup(U2, { code: 'codigo-123456', phoneNumberId: '5550001111', wabaId: '7770001111', businessId: '42' });
    assert.equal(a.status, 'connected'); assert.equal(a.connectMode, 'embedded'); assert.equal(a.verifyToken, undefined); assert.equal(a.warning, undefined);
    assert.ok(new Date(a.tokenExpiresAt).getTime() > Date.now() + 50 * 86400000);
    assert.match(es[0].url, /client_secret=segredo-do-app/); assert.match(es[0].url, /code=codigo-123456/);
    assert.ok(es.some((c) => c.url.endsWith('/7770001111/subscribed_apps') && c.init.method === 'POST'));
    const reg = es.find((c) => c.url.endsWith('/5550001111/register'));
    assert.match(JSON.parse(reg.init.body).pin, /^\d{6}$/);
    const row = await prisma.whatsappAccount.findUnique({ where: { dealershipId: shop2.id } });
    assert.equal(row.appSecretEnc, null); assert.ok(row.pinEnc); assert.ok(!row.accessTokenEnc.includes('EAAloja2'));

    // webhook do app ChronosAuto: token do .env e assinatura com META_APP_SECRET
    assert.equal(await wa.verify('subscribe', 'token-global-abc', '7'), '7');
    await assert.rejects(wa.verify('subscribe', 'token-global-abX', '7'), /não confere/);
    const p2 = payload([{ from: '558597777777', id: 'wamid.es1', timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'Oi loja dois' }, name: 'Ana' }]);
    p2.entry[0].changes[0].value.metadata.phone_number_id = '5550001111';
    await assert.rejects(wa.receive(...signed(p2)), /Assinatura inválida/);
    const r = await wa.receive(...signed(p2, 'segredo-do-app'));
    assert.equal(r.received, 1);
    assert.equal(await prisma.lead.count({ where: { dealershipId: shop2.id } }), 1);

    // registro recusado não trava, mas avisa
    wa.fetchImpl = async (url, init) => url.includes('/register')
      ? { ok: false, status: 400, json: async () => ({ error: { message: 'Número já registrado', code: 133005 } }) }
      : (es.push({ url, init }), (url.includes('oauth') ? { ok: true, status: 200, json: async () => ({ access_token: 'EAAnovo' }) } : url.includes('/phone_numbers') ? { ok: true, status: 200, json: async () => ({ data: [{ id: '5550001111' }] }) } : { ok: true, status: 200, json: async () => ({ success: true, verified_name: 'Loja Dois' }) }));
    const b = await wa.embeddedSignup(U2, { code: 'codigo-654321', phoneNumberId: '5550001111', wabaId: '7770001111' });
    assert.equal(b.status, 'connected'); assert.match(b.warning, /recusou o registro/); assert.equal(b.tokenExpiresAt, null);

    // coexistência: número que já está no app WhatsApp Business. A Meta manda só a conta; não registra o número
    es.length = 0;
    wa.fetchImpl = async (url, init) => (es.push({ url, init }), url.includes('oauth') ? { ok: true, status: 200, json: async () => ({ access_token: 'EAAcoex' }) }
      : url.includes('/phone_numbers') ? { ok: true, status: 200, json: async () => ({ data: [{ id: '5550001111' }] }) }
      : { ok: true, status: 200, json: async () => ({ success: true, verified_name: 'Loja Dois' }) });
    await assert.rejects(wa.embeddedSignup(U2, { code: 'codigo-777777', wabaId: '7770001111' }), /não informou o número/);
    const c = await wa.embeddedSignup(U2, { code: 'codigo-777777', wabaId: '7770001111', coexistence: true });
    assert.equal(c.status, 'connected'); assert.equal(c.warning, undefined); assert.equal(c.phoneNumberId, '5550001111');
    assert.ok(!es.some((x) => x.url.includes('/register')));
    // resposta dada pelo celular entra na conversa do cliente que já existe; de quem não é cliente é ignorada
    const echo = (to, id) => ({ object: 'whatsapp_business_account', entry: [{ id: '7770001111', changes: [{ field: 'smb_message_echoes', value: {
      messaging_product: 'whatsapp', metadata: { phone_number_id: '5550001111' },
      message_echoes: [{ from: '5585988880000', to, id, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'Oi Ana, temos sim!' } }] } }] }] });
    await wa.receive(...signed(echo('558597777777', 'wamid.echo1'), 'segredo-do-app'));
    await wa.receive(...signed(echo('558597777777', 'wamid.echo1'), 'segredo-do-app'));
    await wa.receive(...signed(echo('5511900000000', 'wamid.echo2'), 'segredo-do-app'));
    const outs = await prisma.whatsappMessage.findMany({ where: { dealershipId: shop2.id, direction: 'out' } });
    assert.equal(outs.length, 1); assert.equal(outs[0].body, 'Oi Ana, temos sim!'); assert.ok(outs[0].leadId);

    // voltar para o modo manual exige a chave secreta da loja
    await assert.rejects(wa.saveAccount(U2, { phoneNumberId: '5550001111', accessToken: 'EAAmanual' }), /chave secreta/);
  } finally {
    wa.fetchImpl = prevFetch;
    for (const k of ['META_APP_ID', 'META_APP_SECRET', 'META_ES_CONFIG_ID', 'META_WEBHOOK_VERIFY_TOKEN']) { if (k in saved) process.env[k] = saved[k]; else delete process.env[k]; }
  }
});
