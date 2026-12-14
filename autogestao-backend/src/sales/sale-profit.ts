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

/**
 * Base da comissão do vendedor: lucro do veículo = venda − custo de compra − gastos do veículo.
 * A % (à vista, promissória ou financiada) é aplicada sobre isso. Prejuízo não gera comissão.
 */
export function commissionBase(price: number, cost: number, vehicleCosts: number) {
  return Math.max(0, round2(price - cost - vehicleCosts));
}
export const commissionFrom = (base: number, rate: number) => round2((base * rate) / 100);

/**
 * Lucro e margem da venda: preço − custo − gastos na moto − taxas − despesas − comissão + retorno.
 * Comissão automática ainda não paga acompanha os gastos do veículo (e o lançamento no Financeiro também).
 */
export async function recomputeSaleProfit(db: Db, saleId: string) {
  const sale = await db.sale.findUniqueOrThrow({ where: { id: saleId }, include: { payments: true, expenses: true, seller: { select: { name: true } } } });
  const fees = sale.payments.reduce((t, p) => t + Number(p.feeAmount), 0);
  const returns = sale.payments.reduce((t, p) => t + Number(p.returnAmount), 0);
  const expenses = sale.expenses.reduce((t, e) => t + Number(e.amount), 0);
  const vehicleCosts = await vehicleCostsTotal(db, sale.vehicleId);
  const cost = Number(sale.cost);
  let commission = Number(sale.commissionAmount);
  if (sale.commissionRate != null && !sale.commissionPaidAt && sale.status === 'active') {
    const next = commissionFrom(commissionBase(Number(sale.price), cost, vehicleCosts), Number(sale.commissionRate));
    if (next !== commission) {
      commission = next;
      let txId = sale.commissionTransactionId;
      if (next > 0 && txId) await db.financialTransaction.update({ where: { id: txId }, data: { amount: next } });
      else if (next > 0) {
        const t = await db.financialTransaction.create({
          data: {
            dealershipId: sale.dealershipId, saleId: sale.id, vehicleId: sale.vehicleId, type: 'expense', category: 'Comissão de vendedor',
            amount: next, date: sale.soldAt, paid: false, description: `Comissão de ${sale.seller?.name ?? 'vendedor'} — venda ${sale.contractNumber}`,
          },
        });
        txId = t.id;
      } else if (txId) { await db.financialTransaction.delete({ where: { id: txId } }).catch(() => undefined); txId = null; }
      await db.sale.update({ where: { id: saleId }, data: { commissionAmount: next, commissionTransactionId: txId } });
    }
  }
  const profit = round2(Number(sale.price) - cost - vehicleCosts - fees - expenses - commission + returns);
  await db.sale.update({ where: { id: saleId }, data: { profit, margin: cost > 0 ? (profit / cost) * 100 : 0 } });
  return profit;
}

/** Depois de mexer nos gastos de uma moto: recalcula o lucro da venda dela (se já foi vendida) */
export async function recomputeProfitForVehicle(db: Db, vehicleId: string) {
  const sales = await db.sale.findMany({ where: { vehicleId, status: 'active' }, select: { id: true } });
  for (const s of sales) await recomputeSaleProfit(db, s.id);
  return sales.length;
}
