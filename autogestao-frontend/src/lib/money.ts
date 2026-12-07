// Campos de valor em reais: máscara enquanto digita, leitura e texto inicial.
// Padrão brasileiro: ponto separa milhar e vírgula separa centavos (23.900,50).

/**
 * Máscara para usar no onChange de um campo de valor:
 *   "23900" -> "23.900" · "23900,5" -> "23.900,5" · "1.234.567,891" -> "1.234.567,89"
 * Os pontos são sempre colocados pela máscara (um ponto digitado é ignorado);
 * a vírgula começa os centavos (no máximo 2 casas).
 */
export function maskMoney(text: string): string {
  const s = String(text ?? "");
  const comma = s.indexOf(",");
  const intDigits = (comma >= 0 ? s.slice(0, comma) : s).replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  const cents = comma >= 0 ? s.slice(comma + 1).replace(/\D/g, "").slice(0, 2) : null;
  if (!intDigits && cents === null) return "";
  const grouped = (intDigits || "0").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return cents === null ? grouped : `${grouped},${cents}`;
}

/**
 * Lê um valor digitado: "23.900", "23.900,50", "23900", "23900.5" (número vindo do sistema).
 * Vazio ou inválido -> NaN.
 */
export function parseMoney(text: string | number | null | undefined): number {
  if (typeof text === "number") return text;
  const s = String(text ?? "").trim().replace(/[R$\s]/g, "");
  if (!s) return NaN;
  if (s.includes(",")) return Number(s.replace(/\./g, "").replace(",", "."));
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) return Number(s.replace(/\./g, ""));
  return Number(s);
}

/** Texto inicial de um campo de valor: 23900 -> "23.900" · 23900.5 -> "23.900,50" · vazio/0 -> "" */
export function moneyInputText(value: number | string | null | undefined, keepZero = false): string {
  const n = typeof value === "number" ? value : parseMoney(value ?? "");
  if (!Number.isFinite(n) || (!keepZero && n === 0)) return "";
  const cents = Math.round(n * 100) % 100 !== 0;
  return n.toLocaleString("pt-BR", { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: 2 });
}
