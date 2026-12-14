const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
require('reflect-metadata');
const { PrismaClient } = require('../dist/src/generated/prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { WorkshopService, workOrderLines, normalizePlate } = require('../dist/src/workshop/workshop.service');
const { ClosingService } = require('../dist/src/financial/closing.service');

let db, server, prisma, ws, closing, milton, outra, bros;
const today = new Date();
const fakeData = { sessions: [], orders: [] };
const fake = () => ({ closedSessions: async () => fakeData.sessions, workOrders: async () => fakeData.orders, close: async () => {} });
before(async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { PGLiteSocketServer } = await import('@electric-sql/pglite-socket');
  db = await PGlite.create();
  const dir = path.join(__dirname, '../prisma/migrations');
  for (const name of fs.readdirSync(dir).sort()) { const f = path.join(dir, name, 'migration.sql'); if (fs.existsSync(f)) await db.exec(fs.readFileSync(f, 'utf8')); }
  server = new PGLiteSocketServer({ db, port: 55495, host: '127.0.0.1', maxConnections: 10 }); await server.start();
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:55495/postgres', max: 1 }) }); await prisma.$connect();
  milton = await prisma.dealership.create({ data: { name: 'MILTON MOTOS', slug: 'milton-motos' } });
  outra = await prisma.dealership.create({ data: { name: 'Outra loja', slug: 'outra' } });
  bros = await prisma.vehicle.create({ data: { dealershipId: milton.id, brand: 'Honda', model: 'NXR160 BROS', year: 2024, type: 'moto', price: 23900, cost: 18000, plate: 'SBS0C29' } });
  await prisma.vehicle.create({ data: { dealershipId: outra.id, brand: 'Honda', model: 'CG', year: 2024, type: 'moto', price: 1, cost: 1, plate: 'ABC1D23' } });
  process.env.OFICINA_LOJA = 'milton-motos';
  ws = new WorkshopService(prisma); ws.sourceFactory = fake;
  closing = new ClosingService(prisma);
});
after(async () => { delete process.env.OFICINA_LOJA; if (prisma) await prisma.$disconnect(); if (server) await server.stop(); if (db) await db.close(); });

test('Itens da OS: peças pelo custo (quantidade usada), serviços e parceiros pelo valor; cancelados fora', () => {
  const lines = workOrderLines({ id: 'x', code: 'OS-1', status: 'completed', finishedAt: today, plate: 'x', parts: [
    { description: 'Pastilha', quantity: 1, consumedQuantity: 1, unitCost: 42, status: 'consumed' },
    { description: 'Óleo 1L', quantity: 3, consumedQuantity: 2, unitCost: 18.5, status: 'consumed' },
    { description: 'Devolvida', quantity: 1, consumedQuantity: 0, unitCost: 99, status: 'returned' },
  ], services: [
    { description: 'Revisão geral', total: 120, status: 'done' },
    { description: 'Parceiro: desempeno de roda', total: 80, status: 'done' },
    { description: 'Cancelado', total: 50, status: 'cancelled' },
  ] });
  assert.deepEqual(lines.map((l) => l.amount), [42, 37, 120, 80]);
  assert.equal(normalizePlate('sbs-0c29'), 'SBS0C29');
});

test('Sincroniza caixas e OS só na loja configurada; nada duplica; OS cancelada desfaz', async () => {
  fakeData.sessions = [{ id: 'cs1', openedByName: 'Ana', openedAt: today, closedByName: 'Ana', closedAt: today, openingAmount: 200, expectedAmount: 1744, countedAmount: 1729, differenceAmount: -15, differenceReason: 'troco errado', notes: null,
    counts: [{ method: 'PIX', expected: 912, counted: 912, difference: 0 }, { method: 'Dinheiro', expected: 345, counted: 330, difference: -15 }] }];
  fakeData.orders = [
    { id: 'wo1', code: 'OS-0052', status: 'completed', finishedAt: today, plate: 'SBS-0C29', parts: [{ description: 'Pastilha', quantity: 1, consumedQuantity: 1, unitCost: 42, status: 'consumed' }], services: [{ description: 'Parceiro: desempeno de roda', total: 80, status: 'done' }] },
    { id: 'wo2', code: 'OS-0053', status: 'completed', finishedAt: today, plate: 'ABC-1D23', parts: [], services: [{ description: 'Troca de óleo', total: 60, status: 'done' }] }, // cliente de fora (placa de outra loja)
  ];
  const r = await ws.sync();
  assert.equal(r.closings, 1); assert.equal(r.workOrders, 1);
  const exps = await prisma.vehicleExpense.findMany({ where: { vehicleId: bros.id } });
  assert.equal(exps.length, 2); assert.equal(exps.reduce((t, e) => t + Number(e.amount), 0), 122);
  assert.ok(exps.every((e) => e.addToCost && e.supplier === 'Oficina' && e.description.startsWith('OS-0052')));
  assert.equal(await prisma.financialTransaction.count({ where: { dealershipId: milton.id, category: 'Oficina' } }), 2);
  assert.equal(await prisma.vehicleExpense.count({ where: { dealershipId: outra.id } }), 0);
  // de novo: nada duplica
  const r2 = await ws.sync();
  assert.equal(r2.closings, 0); assert.equal(r2.workOrders, 0);
  assert.equal(await prisma.vehicleExpense.count({ where: { vehicleId: bros.id } }), 2);
  // Fechamento mostra o caixa da oficina só na Milton
  const month = `${today.getUTCFullYear()}-${String(today.getUTCMonth() + 1).padStart(2, '0')}`;
  const c = await closing.monthClosing(milton.id, { month });
  assert.equal(c.workshop.count, 1); assert.equal(c.workshop.difference, -15); assert.equal(c.workshop.list[0].counts.length, 2);
  assert.equal((await closing.monthClosing(outra.id, { month })).workshop, null);
  // OS cancelada depois: lançamentos somem
  fakeData.orders = [{ ...fakeData.orders[0], status: 'cancelled' }];
  const r3 = await ws.sync();
  assert.equal(r3.reverted, 1);
  assert.equal(await prisma.vehicleExpense.count({ where: { vehicleId: bros.id } }), 0);
  assert.equal(await prisma.financialTransaction.count({ where: { dealershipId: milton.id, category: 'Oficina' } }), 0);
  // status e acesso
  assert.equal((await ws.status(outra.id)).enabled, false);
  await assert.rejects(ws.syncFor(outra.id), /não está ligada/);
});

test('Valor do mecânico entra como mão de obra no custo da moto', () => {
  const lines = workOrderLines({ id: 'y', code: 'OS-2', status: 'completed', finishedAt: today, plate: 'x', mechanicAmount: 150,
    parts: [{ description: 'Carburador', quantity: 1, consumedQuantity: 1, unitCost: 120, status: 'consumed' }], services: [] });
  assert.deepEqual(lines.map((l) => [l.description, l.amount]), [['Peça: Carburador', 120], ['Mão de obra (mecânico)', 150]]);
  assert.equal(workOrderLines({ id: 'z', code: null, status: 'completed', finishedAt: today, plate: 'x', mechanicAmount: 0, parts: [], services: [] }).length, 0);
});

test('Manda para a oficina os veículos da loja configurada (estoque e vendidos, com o comprador)', async () => {
  const vendida = await prisma.vehicle.create({ data: { dealershipId: milton.id, brand: 'Yamaha', model: 'FAZER 250', year: 2023, type: 'moto', price: 1, cost: 1, plate: 'VND1A11', status: 'sold' } });
  const comprador = await prisma.customer.create({ data: { dealershipId: milton.id, name: 'JOÃO COMPRADOR', phone: '85999990000', document: '123.456.789-09' } });
  const vend = await prisma.user.create({ data: { dealershipId: milton.id, role: 'seller', name: 'Vendedor', email: 'v@oficina.invalid', passwordHash: 'unused' } });
  await prisma.sale.create({ data: { dealershipId: milton.id, vehicleId: vendida.id, customerId: comprador.id, sellerId: vend.id, price: 1, cost: 1 } });
  await prisma.vehicle.create({ data: { dealershipId: milton.id, brand: 'Ford', model: 'KA', year: 2019, type: 'car', price: 1, cost: 1, plate: 'RSV2B22', status: 'reserved', km: 50000 } });
  let pushed = null;
  ws.sourceFactory = () => ({ ...fake(), pushStock: async (v) => { pushed = v; return v.length; } });
  fakeData.orders = []; fakeData.sessions = [];
  const r = await ws.sync();
  const plates = pushed.map((v) => v.plate).sort();
  assert.deepEqual(plates, ['RSV2B22', 'SBS0C29', 'VND1A11']);
  assert.equal(r.stock, 3);
  const vend2 = pushed.find((v) => v.plate === 'VND1A11');
  assert.deepEqual([vend2.customerName, vend2.customerPhone, vend2.customerDocument], ['JOÃO COMPRADOR', '85999990000', '123.456.789-09']);
  assert.equal(pushed.find((v) => v.plate === 'SBS0C29').customerName, null);
  assert.equal(pushed.find((v) => v.plate === 'RSV2B22').type, 'car');
  // Se a oficina recusar (função ainda não criada), o resto da leitura segue
  ws.sourceFactory = () => ({ ...fake(), pushStock: async () => { throw new Error('function does not exist'); } });
  const r2 = await ws.sync();
  assert.equal(r2.stock, null);
  ws.sourceFactory = fake;
});
