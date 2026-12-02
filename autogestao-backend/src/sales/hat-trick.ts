/** Quantas vendas no mesmo dia dão o hat-trick */
export const HAT_TRICK_SALES = 3;

/** Dia da venda (soldAt guarda só a data) em AAAA-MM-DD */
const dayOf = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Hat-trick: um bônus por dia em que o vendedor fez 3 vendas ou mais (vendas canceladas não contam).
 * Ex.: 3 vendas hoje, 3 amanhã e 3 daqui a 10 dias = 3 hat-tricks.
 */
export function hatTricksBySeller(sales: { sellerId: string; soldAt: Date; status?: string }[], bonus: number) {
  const perDay = new Map<string, Map<string, number>>();
  for (const s of sales) {
    if (s.status && s.status !== 'active') continue;
    const days = perDay.get(s.sellerId) ?? new Map<string, number>();
    const d = dayOf(s.soldAt);
    days.set(d, (days.get(d) ?? 0) + 1);
    perDay.set(s.sellerId, days);
  }
  const out = new Map<string, { days: string[]; count: number; bonus: number }>();
  for (const [sellerId, days] of perDay) {
    const hit = [...days.entries()].filter(([, c]) => c >= HAT_TRICK_SALES).map(([d]) => d).sort();
    if (hit.length) out.set(sellerId, { days: hit, count: hit.length, bonus: Math.round(hit.length * bonus * 100) / 100 });
  }
  return out;
}
