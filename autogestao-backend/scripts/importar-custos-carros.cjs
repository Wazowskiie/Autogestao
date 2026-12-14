// Importa os gastos da planilha CUSTOS CARROS 2026 para os carros do sistema.
//
// Uso (na pasta autogestao-backend, depois do npm run build):
//   node scripts/importar-custos-carros.cjs              -> só mostra o que vai fazer (não grava nada)
//   node scripts/importar-custos-carros.cjs --aplicar    -> grava
// Opções: --loja <slug>  (se houver mais de uma loja)
//         --incluir-com-gastos  (importa também nos carros que já têm gastos lançados à mão)
//
// Regras:
// - Cada aba da planilha é uma entrada de carro; a placa vem do nome da aba.
// - Carro que entrou mais de uma vez: vale só a entrada MAIS RECENTE (a primeira aba com essa placa,
//   já que a planilha vai do estoque atual para os meses mais antigos).
// - Vai para o cadastro mais novo do veículo com aquela placa.
// - Os gastos entram como "Gasto" já pago, somando no custo (e no lucro da venda, se já foi vendido).
//   Não criam lançamento no Financeiro (são gastos antigos, já pagos).
// - Rodar de novo não duplica: carro que já recebeu a importação é pulado.
// - Só entram gastos da entrada ATUAL (aba na seção "Em estoque" da planilha). Se a aba mais recente
//   é de uma seção de vendidos (ex.: "Julho 2025"), o carro voltou para a loja e aqueles gastos são da
//   entrada anterior: ficam só no histórico. Gastos assim importados antes são retirados do carro.
// - Também guarda a planilha inteira (todas as abas) no histórico da tela "Gastos dos carros";
//   rodar de novo substitui o histórico pela planilha atual.
require('dotenv/config');
const path = require('node:path');
const fs = require('node:fs');

const MARK = 'Planilha CUSTOS CARROS 2026';
const plateKey = (p) => String(p ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const brl = (n) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Escolhe, para cada placa, a entrada mais recente da planilha */
function latestByPlate(sheets) {
  const map = new Map();
  for (const s of sheets) {
    if (!s.plate) continue;
    if (!map.has(s.plate)) map.set(s.plate, s); // primeira aba = mais recente
  }
  return map;
}

async function importCosts(prisma, sheets, opts = {}) {
  const { apply = false, slug = null, includeWithExpenses = false, log = console.log } = opts;
  const shops = await prisma.dealership.findMany({ where: slug ? { slug } : {}, select: { id: true, name: true, slug: true } });
  if (shops.length !== 1) throw new Error(shops.length ? `Há ${shops.length} lojas; use --loja <slug> (${shops.map((s) => s.slug).join(', ')})` : 'Loja não encontrada');
  const shop = shops[0];
  const vehicles = await prisma.vehicle.findMany({
    where: { dealershipId: shop.id, plate: { not: null } },
    select: { id: true, plate: true, brand: true, model: true, createdAt: true, status: true },
    orderBy: { createdAt: 'desc' },
  });
  const byPlate = new Map();
  for (const v of vehicles) { const k = plateKey(v.plate); if (k && !byPlate.has(k)) byPlate.set(k, v); }

  const result = { imported: [], skipped: [], notFound: [], removed: [] };
  for (const [plate, sheet] of latestByPlate(sheets)) {
    const v = byPlate.get(plate);
    if (!v) { result.notFound.push({ plate, sheet: sheet.sheet }); continue; }
    if (!sheet.rows.length) { result.skipped.push({ plate, sheet: sheet.sheet, why: 'entrada mais recente sem gastos' }); continue; }
    const existing = await prisma.vehicleExpense.findMany({ where: { vehicleId: v.id, kind: 'expense' }, select: { id: true, supplier: true, amount: true } });
    const isCurrentEntry = (sheet.group ?? 'Em estoque') === 'Em estoque';
    if (!isCurrentEntry) {
      // Carro voltou para a loja: gastos da planilha são da entrada anterior (só histórico)
      const imported = existing.filter((e) => e.supplier === MARK);
      if (imported.length) {
        if (apply) {
          await prisma.$transaction(async (tx) => {
            await tx.vehicleExpense.deleteMany({ where: { id: { in: imported.map((e) => e.id) } } });
            const { recomputeProfitForVehicle } = require(path.join(__dirname, '../dist/src/sales/sale-profit'));
            await recomputeProfitForVehicle(tx, v.id);
          });
        }
        result.removed.push({ plate, sheet: sheet.sheet, vehicle: `${v.brand} ${v.model}`, count: imported.length, total: imported.reduce((t, e) => t + Number(e.amount), 0) });
      } else {
        result.skipped.push({ plate, sheet: sheet.sheet, why: `gastos da entrada anterior (${sheet.group}): ficam só no histórico` });
      }
      continue;
    }
    if (existing.some((e) => e.supplier === MARK)) { result.skipped.push({ plate, sheet: sheet.sheet, why: 'já importado' }); continue; }
    if (existing.length && !includeWithExpenses) {
      const tot = existing.reduce((t, e) => t + Number(e.amount), 0);
      result.skipped.push({ plate, sheet: sheet.sheet, why: `já tem ${existing.length} gasto(s) lançado(s) no sistema (${brl(tot)})` });
      continue;
    }
    if (apply) {
      await prisma.$transaction(async (tx) => {
        await tx.vehicleExpense.createMany({
          data: sheet.rows.map((r) => ({
            dealershipId: shop.id, vehicleId: v.id, kind: 'expense',
            date: r.date ? new Date(`${r.date}T12:00:00Z`) : v.createdAt,
            description: r.desc, supplier: MARK, amount: r.amount, status: 'paid', addToCost: true,
            createdByName: 'Importação planilha',
          })),
        });
        const { recomputeProfitForVehicle } = require(path.join(__dirname, '../dist/src/sales/sale-profit'));
        await recomputeProfitForVehicle(tx, v.id);
      });
    }
    result.imported.push({ plate, sheet: sheet.sheet, vehicle: `${v.brand} ${v.model}`, count: sheet.rows.length, total: sheet.total, status: v.status });
  }

  log(`Loja: ${shop.name}`);
  log(`\n${apply ? 'IMPORTADOS' : 'VÃO SER IMPORTADOS'} (${result.imported.length} carros):`);
  for (const r of result.imported) log(`  ${r.plate.padEnd(8)} ${r.vehicle.slice(0, 28).padEnd(28)} ${String(r.count).padStart(3)} gastos  ${brl(r.total).padStart(14)}   (aba "${r.sheet}")${r.status === 'sold' ? '  · vendido: lucro recalculado' : ''}`);
  if (result.removed.length) {
    log(`\n${apply ? 'RETIRADOS' : 'VÃO SER RETIRADOS'} (gastos de entrada anterior, ficam só no histórico):`);
    for (const r of result.removed) log(`  ${r.plate.padEnd(8)} ${r.vehicle.slice(0, 28).padEnd(28)} ${String(r.count).padStart(3)} gastos  ${brl(r.total).padStart(14)}   (aba "${r.sheet}")`);
  }
  log(`\nPULADOS (${result.skipped.length}):`);
  for (const r of result.skipped) log(`  ${r.plate.padEnd(8)} ${r.why}   (aba "${r.sheet}")`);
  log(`\nPlacas da planilha que não estão no sistema: ${result.notFound.length}`);
  // Histórico completo para a tela "Gastos dos carros"
  if (apply) {
    await prisma.$transaction(async (tx) => {
      await tx.vehicleCostSheet.deleteMany({ where: { dealershipId: shop.id } });
      await tx.vehicleCostSheet.createMany({
        data: sheets.map((x, i) => ({ dealershipId: shop.id, group: x.group ?? 'Planilha', title: x.sheet, plate: x.plate, position: i, items: x.rows, total: x.total })),
      });
    });
  }
  result.history = sheets.length;
  log(`Histórico da tela "Gastos dos carros": ${sheets.length} abas ${apply ? 'gravadas' : 'vão ser gravadas'}.`);
  if (!apply) log(`\nNada foi gravado. Para gravar: node scripts/importar-custos-carros.cjs${slug ? ` --loja ${slug}` : ''} --aplicar`);
  return result;
}

module.exports = { importCosts, latestByPlate };

if (require.main === module) {
  (async () => {
    const args = process.argv.slice(2);
    const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
    const { PrismaClient } = require(path.join(__dirname, '../dist/src/generated/prisma/client'));
    const { PrismaPg } = require('@prisma/adapter-pg');
    const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
    const sheets = JSON.parse(fs.readFileSync(path.join(__dirname, 'dados/custos-carros-2026.json'), 'utf8'));
    try {
      await importCosts(prisma, sheets, { apply: args.includes('--aplicar'), slug: opt('--loja'), includeWithExpenses: args.includes('--incluir-com-gastos') });
    } catch (e) { console.error('Erro:', e.message); process.exitCode = 1; }
    finally { await prisma.$disconnect(); }
  })();
}
