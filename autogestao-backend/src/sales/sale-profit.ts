import { Prisma } from '../generated/prisma/client';

const round2 = (n: number) => Math.round(n * 100) / 100;

// Aceita o PrismaService ou o "tx" de uma transação
type Db = Prisma.TransactionClient;

/**
 * Gastos lançados na moto (oficina, peças, serviços...) marcados para somar ao custo.
 * Entram no lucro da venda dela, inclusive os lançados depois da venda.
 */
export async function vehicleCostsTotal(db: Db, vehicleId: string) {
  const r = await db.vehicleExpense.aggregate({
    where: { vehicleId, kind: 'expense', addToCost: true },
    _sum: { amount: true },
  });
  return round2(Number(r._sum.amount ?? 0));
}

/** Lucro e margem da venda: preço − custo − gastos na moto − taxas − despesas − comissão + retorno */
export async function recomputeSaleProfit(db: Db, saleId: string) {
  const sale = await db.sale.findUniqueOrThrow({ where: { id: saleId }, include: { payments: true, expenses: true } });
  const fees = sale.payments.reduce((t, p) => t + Number(p.feeAmount), 0);
  const returns = sale.payments.reduce((t, p) => t + Number(p.returnAmount), 0);
  const expenses = sale.expenses.reduce((t, e) => t + Number(e.amount), 0);
  const vehicleCosts = await vehicleCostsTotal(db, sale.vehicleId);
  const cost = Number(sale.cost);
  const profit = round2(Number(sale.price) - cost - vehicleCosts - fees - expenses - Number(sale.commissionAmount) + returns);
  await db.sale.update({ where: { id: saleId }, data: { profit, margin: cost > 0 ? (profit / cost) * 100 : 0 } });
  return profit;
}

/** Depois de mexer nos gastos de uma moto: recalcula o lucro da venda dela (se já foi vendida) */
export async function recomputeProfitForVehicle(db: Db, vehicleId: string) {
  const sales = await db.sale.findMany({ where: { vehicleId, status: 'active' }, select: { id: true } });
  for (const s of sales) await recomputeSaleProfit(db, s.id);
  return sales.length;
}
