// Edição completa da venda (dono/administrador) e taxa de alienação nas promissórias
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
require('reflect-metadata');
const { PrismaClient } = require('../dist/src/generated/prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { SalesService } = require('../dist/src/sales/sales.service');

let db, server, prisma, sales, shop, owner, seller2, cliente, cliente2;
const PORT = 55472;

before(async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { PGLiteSocketServer } = await import('@electric-sql/pglite-socket');
  db = await PGlite.create();
  const dir = path.join(__dirname, '../prisma/migrations');
  for (const name of fs.readdirSync(dir).sort()) { const f = path.join(dir, name, 'migration.sql'); if (fs.existsSync(f)) await db.exec(fs.readFileSync(f, 'utf8')); }
  server = new PGLiteSocketServer({ db, port: PORT, host: '127.0.0.1', maxConnections: 10 }); await server.start();
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: `postgresql://postgres:postgres@127.0.0.1:${PORT}/postgres`, max: 1 }) }); await prisma.$connect();
  sales = new SalesService(prisma);
  shop = await prisma.dealership.create({ data: { name: 'Loja', slug: 'loja-editar-venda' } });
  owner = await prisma.user.create({ data: { dealershipId: shop.id, role: 'owner', name: 'dono', email: 'dono-ev@x.invalid', passwordHash: 'x', commissionRate: 1 } });
  seller2 = await prisma.user.create({ data: { dealershipId: shop.id, role: 'seller', name: 'Edson', email: 'edson-ev@x.invalid', passwordHash: 'x', commissionRate: 2 } });
  cliente = await prisma.customer.create({ data: { dealershipId: shop.id, name: 'Rafael Moreira' } });
  cliente2 = await prisma.customer.create({ data: { dealershipId: shop.id, name: 'Ana Souza' } });
});
after(async () => { if (prisma) await prisma.$disconnect(); if (server) await server.stop(); if (db) await db.close(); });

const moto = (model, price = 9900, cost = 7000) => prisma.vehicle.create({ data: { dealershipId: shop.id, brand: 'Honda', model, year: 2024, type: 'moto', price, cost } });
const actor = () => ({ userId: owner.id, dealershipId: shop.id, role: 'owner' });
const notesFor = (saleId, n = 8, amount = 740) => prisma.promissoryNote.createMany({
  data: Array.from({ length: n }, (_, i) => ({ dealershipId: shop.id, saleId, customerId: cliente.id, installmentNumber: i + 1, totalInstallments: n, amount, dueDate: new Date(Date.UTC(2027, i, 3, 12)) })),
});
const txs = (saleId) => prisma.financialTransaction.findMany({ where: { saleId } });

test('taxa de alienação: promissória própria, fica a receber no vencimento e não mexe no preço', async () => {
  const v = await moto('CG 125 FAN');
  const sale = await sales.create(shop.id, owner.id, {
    vehicleId: v.id, customerId: cliente.id, price: 9900, cost: 7000, alienationFee: 400, alienationDueDate: '2027-01-10',
    payments: [{ method: 'pix', amount: 6000 }, { method: 'promissory', amount: 3900 }],
  }, actor());
  assert.equal(Number(sale.alienationFee), 400);
  assert.equal(Number(sale.price), 9900);
  const fee = (await txs(sale.id)).filter((t) => t.category === 'Taxa de alienação');
  assert.equal(fee.length, 1);
  assert.equal(Number(fee[0].amount), 400);
  assert.equal(fee[0].paid, false, 'a receber até o vencimento');
  assert.equal(fee[0].date.toISOString().slice(0, 10), '2027-01-10');
  const docs = await sales.documents(shop.id, sale.id);
  assert.equal(docs.alienationFee, 400);
  assert.equal(new Date(docs.alienationDueDate).toISOString().slice(0, 10), '2027-01-10');
  assert.equal(docs.alienationPaid, false);
});

test('taxa de alienação sem vencimento é recusada', async () => {
  const v = await moto('Fan 160');
  await assert.rejects(sales.create(shop.id, owner.id, {
    vehicleId: v.id, customerId: cliente.id, price: 9900, cost: 7000, alienationFee: 400,
    payments: [{ method: 'pix', amount: 6000 }, { method: 'promissory', amount: 3900 }],
  }, actor()), /vencimento/);
});

test('alienação já recebida continua recebida na edição e não pode mudar de valor', async () => {
  const v = await moto('Start 160');
  const base = { vehicleId: v.id, customerId: cliente.id, price: 9900, cost: 7000, alienationFee: 400, alienationDueDate: '2027-01-10',
    payments: [{ method: 'pix', amount: 6000 }, { method: 'promissory', amount: 3900 }] };
  const sale = await sales.create(shop.id, owner.id, base, actor());
  await prisma.financialTransaction.updateMany({ where: { saleId: sale.id, category: 'Taxa de alienação' }, data: { paid: true, paidAt: new Date() } });
  await sales.replace(shop.id, sale.id, owner.id, { ...base, price: 10000, payments: [{ method: 'pix', amount: 6100 }, { method: 'promissory', amount: 3900 }] }, actor());
  const fee = (await txs(sale.id)).filter((t) => t.category === 'Taxa de alienação');
  assert.equal(fee.length, 1);
  assert.equal(fee[0].paid, true);
  await assert.rejects(sales.replace(shop.id, sale.id, owner.id, { ...base, alienationFee: 500 }, actor()), /já foi recebida/);
});

test('taxa de alienação é ignorada em venda sem promissória', async () => {
  const v = await moto('Biz');
  const sale = await sales.create(shop.id, owner.id, {
    vehicleId: v.id, customerId: cliente.id, price: 9900, cost: 7000, alienationFee: 400, alienationDueDate: '2027-01-10',
    payments: [{ method: 'pix', amount: 9900 }],
  }, actor());
  assert.equal(Number(sale.alienationFee), 0);
  assert.equal((await txs(sale.id)).filter((t) => t.category === 'Taxa de alienação').length, 0);
});

test('edição completa: mesmo contrato, valores, cliente, vendedor e pagamentos novos, sem lançamentos duplicados', async () => {
  const v = await moto('Pop 110');
  const sale = await sales.create(shop.id, owner.id, {
    vehicleId: v.id, customerId: cliente.id, price: 9900, cost: 7000, alienationFee: 400, alienationDueDate: '2027-01-10',
    payments: [{ method: 'pix', amount: 6000 }, { method: 'promissory', amount: 3900 }],
  }, actor());
  await notesFor(sale.id);

  const edited = await sales.replace(shop.id, sale.id, owner.id, {
    vehicleId: v.id, customerId: cliente2.id, sellerId: seller2.id, price: 10500, cost: 7200, alienationFee: 450, alienationDueDate: '2027-01-15',
    soldAt: '2026-12-03', notes: 'Placa por conta da loja',
    payments: [{ method: 'cash', amount: 6600 }, { method: 'promissory', amount: 3900 }],
    keepPromissoryNotes: true,
  }, actor());

  assert.equal(edited.id, sale.id);
  assert.equal(edited.contractNumber, sale.contractNumber);
  assert.equal(Number(edited.price), 10500);
  assert.equal(Number(edited.cost), 7200);
  assert.equal(edited.customerId, cliente2.id);
  assert.equal(edited.sellerId, seller2.id);
  assert.equal(Number(edited.alienationFee), 450);
  assert.equal(Number(edited.commissionAmount), 66, 'comissão recalculada: 2% do vendedor novo sobre o lucro (10.500 − 7.200)');
  assert.ok(edited.editedAt);
  assert.deepEqual(edited.payments.map((p) => p.method).sort(), ['cash', 'promissory']);

  const t = await txs(sale.id);
  assert.equal(t.filter((x) => x.category === 'Taxa de alienação').length, 1);
  assert.equal(Number(t.find((x) => x.category === 'Taxa de alienação').amount), 450);
  assert.equal(t.filter((x) => x.category === 'Comissão de vendedor').length, 1);
  assert.equal(t.filter((x) => x.category.startsWith('Venda de veículo')).reduce((s, x) => s + Number(x.amount), 0), 10500);

  const notes = await prisma.promissoryNote.findMany({ where: { saleId: sale.id } });
  assert.equal(notes.length, 8, 'promissórias mantidas');
  assert.ok(notes.every((n) => n.customerId === cliente2.id), 'promissórias passam para o cliente novo');

  // Sem manter: as promissórias saem (o sistema gera de novo depois)
  await sales.replace(shop.id, sale.id, owner.id, {
    vehicleId: v.id, customerId: cliente2.id, price: 10500, cost: 7200,
    payments: [{ method: 'cash', amount: 5500 }, { method: 'promissory', amount: 5000 }],
  }, actor());
  assert.equal(await prisma.promissoryNote.count({ where: { saleId: sale.id } }), 0);
});

test('trocar o veículo da venda devolve o antigo ao estoque', async () => {
  const a = await moto('Fan A'); const b = await moto('Fan B');
  const sale = await sales.create(shop.id, owner.id, { vehicleId: a.id, customerId: cliente.id, price: 9900, cost: 7000, payments: [{ method: 'pix', amount: 9900 }] }, actor());
  await sales.replace(shop.id, sale.id, owner.id, { vehicleId: b.id, customerId: cliente.id, price: 9900, cost: 7000, payments: [{ method: 'pix', amount: 9900 }] }, actor());
  assert.equal((await prisma.vehicle.findUnique({ where: { id: a.id } })).status, 'available');
  assert.equal((await prisma.vehicle.findUnique({ where: { id: b.id } })).status, 'sold');
  assert.ok((await txs(sale.id)).every((x) => x.vehicleId === b.id));
});

test('veículo da troca é atualizado no lugar; removido da venda sai do estoque', async () => {
  const v = await moto('Titan');
  const sale = await sales.create(shop.id, owner.id, {
    vehicleId: v.id, customerId: cliente.id, price: 15000, cost: 11000,
    tradeIns: [{ chassis: '9C2KC0810KR000001', renavam: '01234567890', documentOwnerName: 'Dono do documento', type: 'moto', brand: 'Yamaha', model: 'Factor', year: 2018, plate: 'ABC1D23', value: 7000, debts: [{ kind: 'fines', amount: 1000 }] }],
    payments: [{ method: 'pix', amount: 9000 }],
  }, actor());
  const tradeId = sale.tradeIns[0].id;

  const edited = await sales.replace(shop.id, sale.id, owner.id, {
    vehicleId: v.id, customerId: cliente.id, price: 15000, cost: 11000,
    tradeIns: [{ id: tradeId, type: 'moto', brand: 'Yamaha', model: 'Factor 150', year: 2018, plate: 'ABC1D23', value: 7500, debts: [{ kind: 'fines', amount: 1000 }] }],
    payments: [{ method: 'pix', amount: 8500 }],
  }, actor());
  assert.equal(edited.tradeIns.length, 1);
  assert.equal(edited.tradeIns[0].id, tradeId, 'mesmo veículo, não duplicou');
  assert.equal(edited.tradeIns[0].model, 'Factor 150');
  assert.equal(Number(edited.tradeIns[0].cost), 7500);
  assert.equal(Number(edited.tradeIns[0].tradeInValue), 6500);
  const t = await txs(sale.id);
  assert.equal(t.filter((x) => x.category === 'Estoque').length, 1);
  assert.equal(t.filter((x) => x.category === 'Débitos de veículo da troca').length, 1);

  await sales.replace(shop.id, sale.id, owner.id, { vehicleId: v.id, customerId: cliente.id, price: 15000, cost: 11000, payments: [{ method: 'pix', amount: 15000 }] }, actor());
  assert.equal(await prisma.vehicle.count({ where: { id: tradeId } }), 0);
});

test('débito da troca já pago pela loja não volta a ficar a pagar', async () => {
  const v = await moto('XRE');
  const sale = await sales.create(shop.id, owner.id, {
    vehicleId: v.id, customerId: cliente.id, price: 15000, cost: 11000,
    tradeIns: [{ chassis: '9C2KC0810KR000001', renavam: '01234567890', documentOwnerName: 'Dono do documento', type: 'moto', brand: 'Honda', model: 'Bros', year: 2019, value: 7000, debts: [{ kind: 'ipva', amount: 500 }] }],
    payments: [{ method: 'pix', amount: 8500 }],
  }, actor());
  await prisma.financialTransaction.updateMany({ where: { saleId: sale.id, category: 'Débitos de veículo da troca' }, data: { paid: true, paidAt: new Date() } });
  await sales.replace(shop.id, sale.id, owner.id, {
    vehicleId: v.id, customerId: cliente.id, price: 15500, cost: 11000,
    tradeIns: [{ id: sale.tradeIns[0].id, type: 'moto', brand: 'Honda', model: 'Bros', year: 2019, value: 7000, debts: [{ kind: 'ipva', amount: 500 }] }],
    payments: [{ method: 'pix', amount: 9000 }],
  }, actor());
  const debts = (await txs(sale.id)).filter((x) => x.category === 'Débitos de veículo da troca');
  assert.equal(debts.length, 1);
  assert.equal(debts[0].paid, true);
});

test('comissão já paga continua igual na edição', async () => {
  const v = await moto('Lead');
  const sale = await sales.create(shop.id, owner.id, { vehicleId: v.id, customerId: cliente.id, price: 10000, cost: 7000, payments: [{ method: 'pix', amount: 10000 }] }, actor());
  await prisma.sale.update({ where: { id: sale.id }, data: { commissionPaidAt: new Date() } });
  await prisma.financialTransaction.update({ where: { id: sale.commissionTransactionId }, data: { paid: true } });
  const edited = await sales.replace(shop.id, sale.id, owner.id, { vehicleId: v.id, customerId: cliente.id, price: 20000, cost: 7000, payments: [{ method: 'pix', amount: 20000 }] }, actor());
  assert.equal(Number(edited.commissionAmount), 30); // 1% de 3.000 (lucro), já paga: não muda
  assert.equal(edited.commissionTransactionId, sale.commissionTransactionId);
  assert.equal((await txs(sale.id)).filter((x) => x.category === 'Comissão de vendedor').length, 1);
});

test('venda com promissória paga não pode ser editada', async () => {
  const v = await moto('Elite');
  const sale = await sales.create(shop.id, owner.id, {
    vehicleId: v.id, customerId: cliente.id, price: 9900, cost: 7000,
    payments: [{ method: 'pix', amount: 6000 }, { method: 'promissory', amount: 3900 }],
  }, actor());
  await notesFor(sale.id, 2, 2000);
  await prisma.promissoryNote.updateMany({ where: { saleId: sale.id, installmentNumber: 1 }, data: { paid: true, paidAt: new Date() } });
  await assert.rejects(
    sales.replace(shop.id, sale.id, owner.id, { vehicleId: v.id, customerId: cliente.id, price: 9900, cost: 7000, payments: [{ method: 'pix', amount: 9900 }] }, actor()),
    /promissória paga/,
  );
});

test('venda que veio de reserva: o sinal continua ligado à venda depois da edição', async () => {
  const v = await moto('CB 300');
  const depositTx = await prisma.financialTransaction.create({ data: { dealershipId: shop.id, vehicleId: v.id, type: 'revenue', category: 'Sinal de reserva', amount: 500, date: new Date(), paidAt: new Date() } });
  await prisma.vehicleReservation.create({ data: { dealershipId: shop.id, vehicleId: v.id, customerId: cliente.id, deposit: 500, financialTransactionId: depositTx.id } });
  await prisma.vehicle.update({ where: { id: v.id }, data: { status: 'reserved' } });
  const sale = await sales.create(shop.id, owner.id, {
    vehicleId: v.id, customerId: cliente.id, price: 20000, cost: 15000,
    payments: [{ method: 'deposit', amount: 500 }, { method: 'pix', amount: 19500 }],
  }, actor());
  const edited = await sales.replace(shop.id, sale.id, owner.id, {
    vehicleId: v.id, customerId: cliente.id, price: 21000, cost: 15000,
    payments: [{ method: 'deposit', amount: 500 }, { method: 'pix', amount: 20500 }],
  }, actor());
  assert.equal(Number(edited.price), 21000);
  const dep = await prisma.financialTransaction.findUnique({ where: { id: depositTx.id } });
  assert.ok(dep, 'o lançamento do sinal não foi apagado');
  assert.equal(dep.saleId, sale.id);
  const t = await txs(sale.id);
  assert.equal(t.filter((x) => x.type === 'revenue').reduce((s, x) => s + Number(x.amount), 0), 21000);
  assert.equal(edited.payments.find((p) => p.method === 'deposit').financialTransactionId, depositTx.id);
});

test('km informado na venda (nova ou editada) atualiza o cadastro da moto', async () => {
  const v = await moto('XRE 300');
  const sale = await sales.create(shop.id, owner.id, { vehicleId: v.id, customerId: cliente.id, price: 9900, cost: 7000, vehicleKm: 18450, payments: [{ method: 'pix', amount: 9900 }] }, actor());
  assert.equal((await prisma.vehicle.findUnique({ where: { id: v.id } })).km, 18450);
  await sales.replace(shop.id, sale.id, owner.id, { vehicleId: v.id, customerId: cliente.id, price: 9900, cost: 7000, vehicleKm: 18500, payments: [{ method: 'pix', amount: 9900 }] }, actor());
  assert.equal((await prisma.vehicle.findUnique({ where: { id: v.id } })).km, 18500);
  assert.equal((await sales.documents(shop.id, sale.id)).vehicle.km, 18500);
});

test('vendedor registra venda com indicação e promoção do mês', async () => {
  const v = await moto('Pop 110i');
  const doVendedor = await prisma.customer.create({ data: { dealershipId: shop.id, name: 'Cliente do Edson', createdById: seller2.id } });
  const sale = await sales.create(shop.id, seller2.id, {
    vehicleId: v.id, customerId: doVendedor.id, price: 9900, cost: 0,
    expenses: [{ description: 'TARCIANA RODRIGUES', amount: 300, kind: 'referral', paid: false }, { description: 'Tanque cheio', amount: 80, kind: 'promo', paid: true }],
    payments: [{ method: 'pix', amount: 9900 }],
  }, { userId: seller2.id, dealershipId: shop.id, role: 'seller' });
  const exps = await prisma.saleExpense.findMany({ where: { saleId: sale.id } });
  assert.deepEqual(exps.map((e) => e.kind).sort(), ['promo', 'referral']);
});

test('situação da ficha escolhida na venda: paga entra recebida na data do depósito; aprovada fica a receber', async () => {
  const a = await moto('Fin A'); const b = await moto('Fin B');
  const paga = await sales.create(shop.id, owner.id, { vehicleId: a.id, customerId: cliente.id, price: 9900, cost: 7000, soldAt: '2026-12-08',
    payments: [{ method: 'pix', amount: 2000 }, { method: 'financing', amount: 7900, bank: 'SANTANDER', financingStatus: 'paid', receivedAt: '2026-12-09', returnAmount: 350 }] }, actor());
  const fin = (await txs(paga.id)).filter((t) => t.category.includes('Financiamento') || t.category === 'Retorno de financiamento');
  assert.equal(fin.length, 2);
  assert.ok(fin.every((t) => t.paid && t.paidAt.toISOString().slice(0, 10) === '2026-12-09'));
  assert.equal(paga.payments.find((p) => p.method === 'financing').financingStatus, 'paid');

  const aprovada = await sales.create(shop.id, owner.id, { vehicleId: b.id, customerId: cliente.id, price: 9900, cost: 7000,
    payments: [{ method: 'pix', amount: 2000 }, { method: 'financing', amount: 7900, bank: 'PAN', financingStatus: 'approved' }] }, actor());
  const t2 = (await txs(aprovada.id)).find((t) => t.category.includes('Financiamento'));
  assert.equal(t2.paid, false);
  assert.equal(aprovada.payments.find((p) => p.method === 'financing').financingStatus, 'approved');
});
