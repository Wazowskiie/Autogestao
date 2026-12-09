const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
require('reflect-metadata');
const { PrismaClient } = require('../dist/src/generated/prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { SalesService } = require('../dist/src/sales/sales.service');
const { ClosingService } = require('../dist/src/financial/closing.service');
const { hatTricksBySeller } = require('../dist/src/sales/hat-trick');

let db, server, prisma, sales, closing, shop, owner, ze, bia, cust;
const ownerActor = () => ({ userId: owner.id, dealershipId: shop.id, role: 'owner' });
before(async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { PGLiteSocketServer } = await import('@electric-sql/pglite-socket');
  db = await PGlite.create();
  const dir = path.join(__dirname, '../prisma/migrations');
  for (const name of fs.readdirSync(dir).sort()) { const f = path.join(dir, name, 'migration.sql'); if (fs.existsSync(f)) await db.exec(fs.readFileSync(f, 'utf8')); }
  server = new PGLiteSocketServer({ db, port: 55493, host: '127.0.0.1', maxConnections: 10 }); await server.start();
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:55493/postgres', max: 1 }) }); await prisma.$connect();
  sales = new SalesService(prisma); closing = new ClosingService(prisma);
  shop = await prisma.dealership.create({ data: { name: 'Milton Motos', slug: 'milton-fech' } });
  owner = await prisma.user.create({ data: { dealershipId: shop.id, role: 'owner', name: 'Dono', email: 'dono@fech.invalid', passwordHash: 'x' } });
  ze = await prisma.user.create({ data: { dealershipId: shop.id, role: 'seller', name: 'Zé', email: 'ze@fech.invalid', passwordHash: 'x', commissionRate: 2 } });
  bia = await prisma.user.create({ data: { dealershipId: shop.id, role: 'seller', name: 'Bia', email: 'bia@fech.invalid', passwordHash: 'x', commissionRate: 2 } });
  cust = await prisma.customer.create({ data: { dealershipId: shop.id, name: 'Ana Souza' } });
});
after(async () => { if (prisma) await prisma.$disconnect(); if (server) await server.stop(); if (db) await db.close(); });

const sell = async (seller, soldAt, extra = {}) => {
  const v = await prisma.vehicle.create({ data: { dealershipId: shop.id, brand: 'Honda', model: 'CG 160', year: 2024, type: 'moto', price: 16000, cost: 12000 } });
  return sales.create(shop.id, owner.id, { vehicleId: v.id, customerId: cust.id, sellerId: seller.id, price: 15000, cost: 12000, soldAt, payments: [{ method: 'pix', amount: 15000 }], ...extra }, ownerActor());
};

test('Hat-trick: um bônus por dia com 3 vendas ou mais; canceladas não contam', () => {
  const d = (s) => new Date(`${s}T00:00:00Z`);
  const s = [
    ...['2026-11-03', '2026-11-03', '2026-11-03'].map((x) => ({ sellerId: 'ze', soldAt: d(x) })),
    ...['2026-11-04', '2026-11-04', '2026-11-04', '2026-11-04'].map((x) => ({ sellerId: 'ze', soldAt: d(x) })),
    ...['2026-11-14', '2026-11-14', '2026-11-14'].map((x) => ({ sellerId: 'ze', soldAt: d(x) })),
    ...['2026-11-05', '2026-11-05'].map((x) => ({ sellerId: 'ze', soldAt: d(x) })),
    { sellerId: 'bia', soldAt: d('2026-11-05') }, { sellerId: 'bia', soldAt: d('2026-11-05') }, { sellerId: 'bia', soldAt: d('2026-11-05'), status: 'canceled' },
  ];
  const r = hatTricksBySeller(s, 200);
  assert.deepEqual(r.get('ze'), { days: ['2026-11-03', '2026-11-04', '2026-11-14'], count: 3, bonus: 600 }); // exemplo da loja: R$ 600
  assert.equal(r.get('bia'), undefined);
});

test('Fechamento: hat-trick no vendedor e relatórios de financiadas, promissórias, indicação, promoção e desconto', async () => {
  for (let i = 0; i < 3; i++) await sell(ze, '2026-11-10');
  await sell(bia, '2026-11-10');
  // financiada com indicação e brindes da promoção
  await sell(bia, '2026-11-11', {
    payments: [{ method: 'pix', amount: 3000 }, { method: 'financing', amount: 12000, bank: 'Banco Pan' }],
    expenses: [{ description: 'Carlos (cliente antigo)', amount: 300, kind: 'referral', paid: false }, { description: 'Tanque cheio', amount: 80, kind: 'promo' }, { description: 'DUT por conta da loja', amount: 150, kind: 'promo' }],
  });
  const c = await closing.monthClosing(shop.id, { month: '2026-11' });
  const z = c.commissions.bySeller.find((x) => x.name === 'Zé');
  assert.equal(z.hatTricks, 1); assert.equal(z.hatTrickBonus, 200); assert.deepEqual(z.hatTrickDays, ['2026-11-10']);
  assert.equal(z.toReceive, Math.round((z.salary + z.commission + 200) * 100) / 100);
  assert.equal(c.commissions.hatTrickTotal, 200); assert.equal(c.commissions.hatTrickValue, 200);
  assert.equal(c.reports.financed.count, 1); assert.equal(c.reports.financed.total, 12000); assert.equal(c.reports.financed.list[0].bank, 'Banco Pan');
  assert.equal(c.reports.referrals.total, 300); assert.equal(c.reports.referrals.list[0].referrer, 'Carlos (cliente antigo)'); assert.equal(c.reports.referrals.list[0].paid, false);
  assert.equal(c.reports.promo.total, 230); assert.equal(c.reports.promo.byItem.length, 2);
  assert.equal(c.reports.discounts.count, 5); assert.equal(c.reports.discounts.total, 5000); // anúncio 16.000, vendida por 15.000
  // categorias no Financeiro
  const cats = (await prisma.financialTransaction.findMany({ where: { dealershipId: shop.id, type: 'expense' }, select: { category: true } })).map((t) => t.category);
  assert.ok(cats.includes('Comissão por indicação')); assert.ok(cats.includes('Promoção do mês'));
  // resumo do vendedor
  const s = await sales.summary(shop.id, '2026-11', { userId: ze.id, dealershipId: shop.id, role: 'seller' });
  assert.equal(s.hatTricks, 1); assert.equal(s.hatTrickBonus, 200);
  // hat-trick desligado
  await prisma.dealership.update({ where: { id: shop.id }, data: { hatTrickBonus: 0 } });
  assert.equal((await closing.monthClosing(shop.id, { month: '2026-11' })).commissions.hatTrickTotal, 0);
});

test('Vendedor lança indicação e promoção, mas não outras despesas', async () => {
  const v = await prisma.vehicle.create({ data: { dealershipId: shop.id, brand: 'Honda', model: 'Biz', year: 2024, type: 'moto', price: 14000, cost: 10000 } });
  const s = await sales.create(shop.id, ze.id, { vehicleId: v.id, customerId: cust.id, sellerId: ze.id, price: 14000, cost: 0, soldAt: '2026-11-20', payments: [{ method: 'pix', amount: 14000 }],
    expenses: [{ description: 'Amigo', amount: 900, kind: 'referral' }, { description: 'Despachante', amount: 200, kind: 'other' }] }, { userId: ze.id, dealershipId: shop.id, role: 'seller' });
  const exps = await prisma.saleExpense.findMany({ where: { saleId: s.id } });
  assert.deepEqual(exps.map((e) => e.kind), ['referral']);
});
