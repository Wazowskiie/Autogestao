// Recalcula a comissão das vendas que ainda não foram pagas ao vendedor, com a regra atual:
// % (à vista, promissória ou financiada) sobre o lucro do veículo = venda − custo − gastos do veículo.
// Usa a "comissão da loja" (Configurações) se estiver preenchida; senão, a % do cadastro de cada vendedor.
// Comissão já paga ou digitada à mão na venda não muda.
//
// Uso (na pasta autogestao-backend, depois do npm run build):
//   node scripts/recalcular-comissoes.cjs --loja milton-motos             -> só mostra
//   node scripts/recalcular-comissoes.cjs --loja milton-motos --aplicar   -> grava
require('dotenv/config');
const path = require('node:path');
const brl = (n) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

async function recalcCommissions(prisma, { slug = null, apply = false, log = console.log } = {}) {
  const { commissionKind, commissionRateFor } = require(path.join(__dirname, '../dist/src/sales/sales.service'));
  const { parseCommissionRules, commissionRateByRules } = require(path.join(__dirname, '../dist/src/sales/commission-rules'));
  const { recomputeSaleProfit } = require(path.join(__dirname, '../dist/src/sales/sale-profit'));
  const shops = await prisma.dealership.findMany({ where: slug ? { slug } : {}, select: { id: true, name: true, slug: true, commissionRules: true } });
  if (shops.length !== 1) throw new Error(shops.length ? `Há ${shops.length} lojas; use --loja <slug> (${shops.map((s) => s.slug).join(', ')})` : 'Loja não encontrada');
  const shop = shops[0];
  const rules = parseCommissionRules(shop.commissionRules);
  const sales = await prisma.sale.findMany({
    where: { dealershipId: shop.id, status: 'active', commissionPaidAt: null, commissionRate: { not: null } },
    include: { payments: true, seller: { select: { name: true, commissionRate: true, commissionRatePromissory: true, commissionRateFinancing: true } } },
    orderBy: { soldAt: 'asc' },
  });
  const changes = [];
  for (const s of sales) {
    const methods = s.payments.length ? s.payments.map((p) => p.method) : [s.paymentMethod];
    const kind = commissionKind(methods);
    const prom = s.payments.find((p) => p.method === 'promissory');
    const price = Number(s.price);
    const down = prom && price > 0 ? ((price - Number(prom.amount)) / price) * 100 : 100;
    const toNum = (x) => (x == null ? null : Number(x));
    const rate = rules ? commissionRateByRules(rules, kind, down)
      : commissionRateFor({ commissionRate: toNum(s.seller?.commissionRate), commissionRatePromissory: toNum(s.seller?.commissionRatePromissory), commissionRateFinancing: toNum(s.seller?.commissionRateFinancing) }, kind);
    const before = Number(s.commissionAmount);
    let after = before;
    await prisma.$transaction(async (tx) => {
      await tx.sale.update({ where: { id: s.id }, data: { commissionRate: rate } });
      await recomputeSaleProfit(tx, s.id);
      after = Number((await tx.sale.findUnique({ where: { id: s.id }, select: { commissionAmount: true } })).commissionAmount);
      if (!apply) throw Object.assign(new Error('simulação'), { dry: true });
    }).catch((e) => { if (!e.dry) throw e; });
    if (after !== before) changes.push({ contract: s.contractNumber, seller: s.seller?.name ?? '—', rate, before, after });
  }
  log(`Loja: ${shop.name} · regra: ${rules ? 'comissão da loja (Configurações)' : '% do cadastro de cada vendedor'}`);
  log(`\n${apply ? 'ALTERADAS' : 'VÃO MUDAR'} (${changes.length} vendas):`);
  for (const c of changes) log(`  ${c.contract.padEnd(10)} ${c.seller.slice(0, 30).padEnd(30)} ${String(c.rate).padStart(5)}%   ${brl(c.before).padStart(12)} → ${brl(c.after).padStart(12)}`);
  if (!apply) log(`\nNada foi gravado. Para gravar: node scripts/recalcular-comissoes.cjs --loja ${shop.slug} --aplicar`);
  return changes;
}
module.exports = { recalcCommissions };

if (require.main === module) {
  (async () => {
    const args = process.argv.slice(2);
    const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
    const { PrismaClient } = require(path.join(__dirname, '../dist/src/generated/prisma/client'));
    const { PrismaPg } = require('@prisma/adapter-pg');
    const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
    try { await recalcCommissions(prisma, { slug: opt('--loja'), apply: args.includes('--aplicar') }); }
    catch (e) { console.error('Erro:', e.message); process.exitCode = 1; }
    finally { await prisma.$disconnect(); }
  })();
}
