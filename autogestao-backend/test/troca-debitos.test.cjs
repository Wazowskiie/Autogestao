// Veículo na troca com débitos (multas, IPVA...): avaliação, valor abatido e contas a pagar
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
require('reflect-metadata');
const { PrismaClient } = require('../dist/src/generated/prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { SalesService } = require('../dist/src/sales/sales.service');

let db, server, prisma, sales, shop, owner, cliente;
const PORT = 55471;

before(async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { PGLiteSocketServer } = await import('@electric-sql/pglite-socket');
  db = await PGlite.create();
  const dir = path.join(__dirname, '../prisma/migrations');
  for (const name of fs.readdirSync(dir).sort()) { const f = path.join(dir, name, 'migration.sql'); if (fs.existsSync(f)) await db.exec(fs.readFileSync(f, 'utf8')); }
  server = new PGLiteSocketServer({ db, port: PORT, host: '127.0.0.1', maxConnections: 10 }); await server.start();
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: `postgresql://postgres:postgres@127.0.0.1:${PORT}/postgres`, max: 1 }) }); await prisma.$connect();
  sales = new SalesService(prisma);
  shop = await prisma.dealership.create({ data: { name: 'Loja', slug: 'loja-troca-debitos' } });
  owner = await prisma.user.create({ data: { dealershipId: shop.id, role: 'owner', name: 'dono', email: 'dono-td@x.invalid', passwordHash: 'x' } });
  cliente = await prisma.customer.create({ data: { dealershipId: shop.id, name: 'Maria Cliente' } });
});
after(async () => { if (prisma) await prisma.$disconnect(); if (server) await server.stop(); if (db) await db.close(); });

const moto = (model) => prisma.vehicle.create({ data: { dealershipId: shop.id, brand: 'Honda', model, year: 2025, type: 'moto', price: 20000, cost: 15000 } });
const actor = () => ({ userId: owner.id, dealershipId: shop.id, role: 'owner' });
const trade = (extra = {}) => ({ chassis: '9C2KC0810KR000001', renavam: '01234567890', documentOwnerName: 'Dono do documento', type: 'moto', brand: 'Yamaha', model: 'Factor', year: 2018, plate: 'ABC1D23', value: 7000, ...extra });

test('troca de R$ 7.000 com R$ 1.000 de multas abate R$ 6.000 e deixa as multas a pagar', async () => {
  const v = await moto('CG 160');
  const sale = await sales.create(shop.id, owner.id, {
    vehicleId: v.id, customerId: cliente.id, price: 20000, cost: 15000,
    tradeIns: [trade({ debts: [{ kind: 'fines', description: '3 multas DETRAN', amount: 1000 }] })],
    payments: [{ method: 'pix', amount: 14000 }],
  }, actor());

  assert.equal(Number(sale.tradeInValue), 6000);
  const [t] = sale.tradeIns;
  assert.equal(Number(t.cost), 7000, 'custo no estoque = avaliação cheia');
  assert.equal(Number(t.tradeInValue), 6000);
  assert.equal(t.tradeInDebts.length, 1);
  assert.equal(t.tradeInDebts[0].label, 'Multas');

  const tx = await prisma.financialTransaction.findMany({ where: { saleId: sale.id } });
  const estoque = tx.find((x) => x.category === 'Estoque');
  assert.equal(Number(estoque.amount), 6000);
  const debito = tx.find((x) => x.category === 'Débitos de veículo da troca');
  assert.equal(Number(debito.amount), 1000);
  assert.equal(debito.paid, false, 'multa fica a pagar');
  assert.equal(debito.vehicleId, t.id);
  const trocaReceita = tx.find((x) => x.category === 'Venda de veículo - Troca');
  assert.equal(Number(trocaReceita.amount), 6000);

  const docs = await sales.documents(shop.id, sale.id);
  assert.equal(docs.tradeIns[0].value, 6000);
  assert.equal(docs.tradeIns[0].evaluation, 7000);
  assert.equal(docs.tradeIns[0].debts[0].amount, 1000);

  // Cancelamento: a moto da troca volta pro cliente e a multa a pagar some
  await sales.cancel(shop.id, sale.id, { reason: 'Desistiu', refundAmount: 0 });
  assert.equal(await prisma.vehicle.count({ where: { id: t.id } }), 0);
  assert.equal(await prisma.financialTransaction.count({ where: { saleId: sale.id, category: { in: ['Débitos de veículo da troca', 'Venda de veículo - Troca', 'Estoque'] } } }), 0);
});

test('pagamento precisa fechar com o valor abatido, não com a avaliação', async () => {
  const v = await moto('Biz');
  await assert.rejects(
    sales.create(shop.id, owner.id, {
      vehicleId: v.id, customerId: cliente.id, price: 20000, cost: 15000,
      tradeIns: [trade({ debts: [{ kind: 'ipva', amount: 1000 }] })],
      payments: [{ method: 'pix', amount: 13000 }],
    }, actor()),
    /faltam/,
  );
});

test('débitos iguais ou maiores que a avaliação são recusados', async () => {
  const v = await moto('Pop');
  await assert.rejects(
    sales.create(shop.id, owner.id, {
      vehicleId: v.id, customerId: cliente.id, price: 20000, cost: 15000,
      tradeIns: [trade({ debts: [{ kind: 'financing', amount: 7000 }] })],
      payments: [{ method: 'pix', amount: 20000 }],
    }, actor()),
    /iguais ou maiores/,
  );
});

test('troca sem débitos continua como antes', async () => {
  const v = await moto('NXR');
  const sale = await sales.create(shop.id, owner.id, {
    vehicleId: v.id, customerId: cliente.id, price: 20000, cost: 15000,
    tradeIns: [trade({ plate: 'XYZ9A87' })],
    payments: [{ method: 'cash', amount: 13000 }],
  }, actor());
  const [t] = sale.tradeIns;
  assert.equal(Number(t.cost), 7000);
  assert.equal(Number(t.tradeInValue), 7000);
  assert.equal(t.tradeInDebts, null);
  assert.equal(Number(sale.tradeInValue), 7000);
});
