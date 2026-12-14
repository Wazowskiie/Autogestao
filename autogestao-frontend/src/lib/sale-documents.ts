// Impressos de saída da venda: contrato, promissórias, recibos, procurações, termos...
// Cada impresso sai em HTML (aba nova), PDF (abre já na tela de imprimir/salvar em PDF) ou DOC (Word).
import { request } from "./api";

export interface SaleDocuments {
  id: string;
  contractNumber: string;
  soldAt: string;
  /** Hora do registro da venda (vendas antigas não têm) */
  createdAt?: string | null;
  price: number;
  /** Taxa de alienação (venda com promissórias): promissória própria */
  alienationFee?: number;
  alienationDueDate?: string | null;
  alienationPaid?: boolean;
  notes: string | null;
  transferInfo?: string | null;
  seller: string;
  status?: "active" | "canceled";
  canceledAt?: string | null;
  cancelReason?: string | null;
  refundAmount?: number;
  warrantyDays?: number | null;
  warrantyCoverage?: string | null;
  checklist?: Record<string, { done: boolean; at: string | null } | undefined>;
  dealership: {
    name: string; cnpj: string | null; phone: string | null; logoUrl: string | null;
    /** Cor da loja (Configurações): usada nos detalhes do contrato */
    primaryColor?: string | null;
    street: string | null; number: string | null; district: string | null; zip: string | null;
    city: string | null; state: string | null;
  };
  customer: { name: string; document: string | null; rg?: string | null; phone: string | null; email: string | null; address: string | null };
  vehicle: {
    type: string; brand: string; model: string; version: string | null; year: number; manufactureYear: number | null;
    color: string | null; plate: string | null; chassis: string | null; renavam: string | null; km: number; fuel: string | null;
    engineCc?: number | null; ipvaPaid?: boolean | null; hasSpareKey?: boolean | null; hasManual?: boolean | null;
    photos?: string[];
  };
  payments: {
    method: string; amount: number; installments: number | null; notes: string | null; bank?: string | null;
    installmentAmount?: number | null; paymentDate?: string | null;
    /** Restante de entrada já recebido */
    paid?: boolean;
  }[];
  tradeIns: {
    brand: string; model: string; version: string | null; year: number; manufactureYear: number | null; color: string | null;
    plate: string | null; chassis: string | null; renavam: string | null; km: number;
    /** value = abatido na venda; evaluation = avaliação; debts = débitos descontados (multas, IPVA...) */
    value: number; evaluation?: number; debts?: { label: string; description: string | null; amount: number }[];
  }[];
  promissoryNotes: { id: string; number: number; total: number; amount: number; dueDate: string; paid: boolean; paidAt: string | null }[];
}

export const getSaleDocuments = (saleId: string) => request<SaleDocuments>(`/sales/${saleId}/documents`);

// ---------------- Formatação ----------------

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const num2 = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Datas salvas ao meio-dia UTC: lendo em UTC o dia nunca "volta" um
const dateParts = (iso: string) => { const d = new Date(iso); return { d: d.getUTCDate(), m: d.getUTCMonth(), y: d.getUTCFullYear() }; };
const shortDate = (iso: string) => { const { d, m, y } = dateParts(iso); return `${String(d).padStart(2, "0")}/${String(m + 1).padStart(2, "0")}/${y}`; };
const longDate = (iso: string) => { const { d, m, y } = dateParts(iso); return `${d} de ${MONTHS[m]} de ${y}`; };
/** Hora local de um instante (ex.: 10:01:51) */
const timeOf = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : null);

function esc(v: unknown) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}
/** Valor ou uma linha em branco para preencher à mão */
const fill = (v: unknown, width = 180) => (v !== null && v !== undefined && String(v).trim() ? esc(v) : `<span class="blank" style="min-width:${width}px"></span>`);
const blank = (width = 180) => fill(null, width);

function formatDoc(doc: string | null | undefined) {
  const d = (doc ?? "").replace(/\D/g, "");
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
  return doc ?? null;
}
const docLabel = (doc: string | null) => ((doc ?? "").replace(/\D/g, "").length === 14 ? "CNPJ" : "CPF");
const formatZip = (z: string | null) => ((z ?? "").replace(/\D/g, "").length === 8 ? z!.replace(/\D/g, "").replace(/(\d{5})(\d{3})/, "$1-$2") : z);
const formatPhone = (p: string | null) => {
  const d = (p ?? "").replace(/\D/g, "");
  if (d.length === 11) return d.replace(/(\d{2})(\d{5})(\d{4})/, "($1) $2-$3");
  if (d.length === 10) return d.replace(/(\d{2})(\d{4})(\d{4})/, "($1) $2-$3");
  return p;
};
/** OIJ6D27 -> OIJ-6D27 */
const formatPlate = (p: string | null) => {
  const t = (p ?? "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return t.length === 7 ? `${t.slice(0, 3)}-${t.slice(3)}` : p;
};
const FUEL_NAMES: Record<string, string> = {
  flex: "FLEX", gasoline: "GASOLINA", gasolina: "GASOLINA", ethanol: "ETANOL", etanol: "ETANOL", alcool: "ÁLCOOL",
  diesel: "DIESEL", electric: "ELÉTRICO", eletrico: "ELÉTRICO", hybrid: "HÍBRIDO", hibrido: "HÍBRIDO", gnv: "GNV",
};
const fuelName = (f: string | null) => (f ? FUEL_NAMES[f.toLowerCase()] ?? f.toUpperCase() : null);

function storeAddress(s: SaleDocuments["dealership"]) {
  const line1 = [s.street, s.number].filter(Boolean).join(", ");
  const parts = [line1, s.district, s.city && s.state ? `${s.city}/${s.state}` : s.city || s.state, s.zip ? `CEP ${formatZip(s.zip)}` : null].filter(Boolean);
  return parts.join(" – ");
}
const cityState = (s: SaleDocuments["dealership"]) => (s.city ? `${s.city}${s.state ? `/${s.state}` : ""}` : "");
// Não repete a versão quando ela já está no nome do modelo ("CB300F TWISTER ABS" + "ABS")
const modelName = (v: { model: string; version: string | null }) =>
  `${v.model}${v.version && !v.model.toUpperCase().includes(v.version.trim().toUpperCase()) ? ` ${v.version}` : ""}`;
const yearFabMod = (v: { year: number; manufactureYear: number | null }) => `${v.manufactureYear ?? v.year}/${v.year}`;

// ---------------- Valor por extenso ----------------

const UNITS = ["", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"];
const TENS = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
const HUNDREDS = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];

function upTo999(n: number): string {
  if (n === 0) return "";
  if (n === 100) return "cem";
  const h = Math.floor(n / 100), r = n % 100;
  const parts: string[] = [];
  if (h) parts.push(HUNDREDS[h]);
  if (r) parts.push(r < 20 ? UNITS[r] : TENS[Math.floor(r / 10)] + (r % 10 ? ` e ${UNITS[r % 10]}` : ""));
  return parts.join(" e ");
}

function integerWords(n: number): string {
  if (n === 0) return "zero";
  const groups = [
    { value: Math.floor(n / 1e9) % 1000, one: "bilhão", many: "bilhões" },
    { value: Math.floor(n / 1e6) % 1000, one: "milhão", many: "milhões" },
    { value: Math.floor(n / 1e3) % 1000, one: "mil", many: "mil" },
    { value: n % 1000, one: "", many: "" },
  ].filter((g) => g.value > 0);
  return groups
    .map((g, i) => {
      let w = g.one === "mil" && g.value === 1 ? "mil" : `${upTo999(g.value)}${g.one ? ` ${g.value === 1 ? g.one : g.many}` : ""}`;
      // "e" antes do último grupo quando ele é < 100 ou centena redonda (ex.: mil e cem, dois mil e cinquenta)
      if (i > 0 && i === groups.length - 1 && (g.value < 100 || g.value % 100 === 0)) w = `e ${w}`;
      return w;
    })
    .join(" ");
}

/** 21000.5 -> "vinte e um mil reais e cinquenta centavos" */
export function moneyInWords(value: number): string {
  const cents = Math.round(value * 100);
  const reais = Math.floor(cents / 100), c = cents % 100;
  const parts: string[] = [];
  if (reais > 0) {
    const w = integerWords(reais);
    const de = reais % 1_000_000 === 0 ? " de" : ""; // "um milhão de reais"
    parts.push(`${w}${de} ${reais === 1 ? "real" : "reais"}`);
  }
  if (c > 0) parts.push(`${integerWords(c)} ${c === 1 ? "centavo" : "centavos"}`);
  return parts.length ? parts.join(" e ") : "zero reais";
}

// ---------------- Pedaços comuns ----------------

const PAYMENT_NAMES: Record<string, string> = {
  pix: "PIX", cash: "Dinheiro", transfer: "Transferência bancária", card_credit: "Cartão de crédito", card_debit: "Cartão de débito",
  financing: "Financiamento", consortium: "Consórcio", promissory: "Notas promissórias", other: "Outro",
  deposit: "Sinal pago na reserva", down_rest: "Restante de entrada",
};
// Recebido na hora (o resto entra depois: financiamento, consórcio e promissórias)
const RECEIVED_NOW = ["pix", "cash", "transfer", "card_credit", "card_debit", "deposit"];
const DAY = 24 * 60 * 60 * 1000;
const plusDays = (iso: string, days: number) => new Date(new Date(iso).getTime() + days * DAY).toISOString();
const canceledBanner = (doc: SaleDocuments) => (doc.status === "canceled"
  ? `<p class="center" style="border:2px solid #b91c1c;color:#b91c1c;padding:6px;font-weight:bold;font-family:Arial">VENDA CANCELADA — documento sem validade</p>` : "");
const logo = (s: SaleDocuments["dealership"]) => (s.logoUrl ? `<div class="center" style="margin-bottom:8px"><img src="${esc(s.logoUrl)}" style="max-height:60px;max-width:200px" alt=""></div>` : "");
const head = (doc: SaleDocuments, title: string, sub = `Referente ao contrato nº ${esc(doc.contractNumber)}`) =>
  `${logo(doc.dealership)}${canceledBanner(doc)}<h1>${title}</h1>${sub ? `<p class="center muted">${sub}</p>` : ""}`;
const vehicleLine = (v: SaleDocuments["vehicle"]) =>
  `${esc(`${v.brand} ${modelName(v)}`)}, ano ${yearFabMod(v)}${v.color ? `, cor ${esc(v.color)}` : ""}, placa ${fill(formatPlate(v.plate), 90)}, chassi ${fill(v.chassis, 150)}, RENAVAM ${fill(v.renavam, 110)}`;
const paymentName = (p: { method: string; installments: number | null; bank?: string | null }) =>
  `${PAYMENT_NAMES[p.method] ?? p.method}${p.bank ? ` – ${p.bank}` : ""}${p.method === "card_credit" && p.installments && p.installments > 1 ? ` em ${p.installments}x` : ""}`;
const vehicleKind = (t: string) => (t === "moto" ? "motocicleta" : t === "truck" ? "caminhão/utilitário" : "veículo");
const sellerParty = (s: SaleDocuments["dealership"]) =>
  `<b>${esc(s.name)}</b>, pessoa jurídica de direito privado, inscrita no CNPJ ${fill(formatDoc(s.cnpj), 150)}, com sede em ${fill(storeAddress(s), 280)}`;
const buyerParty = (c: SaleDocuments["customer"]) =>
  `<b>${esc(c.name)}</b>, RG/IE nº ${fill(c.rg, 110)}, inscrito(a) no CPF/CNPJ sob o nº ${fill(formatDoc(c.document), 130)}, com endereço em ${fill(c.address, 280)}${c.phone ? `, telefone ${esc(formatPhone(c.phone))}` : ""}`;
const placeDate = (doc: SaleDocuments) => `<p style="margin-top:18px">${fill(doc.dealership.city, 120)}, ${longDate(doc.soldAt)}.</p>`;
const box = (done?: boolean) => `<span class="box">${done ? "X" : "&nbsp;"}</span>`;

/** Linhas de assinatura em tabela (funciona também no Word) */
function signs(...people: [string, string][]) {
  const rows: string[] = [];
  for (let i = 0; i < people.length; i += 2) {
    const pair = people.slice(i, i + 2);
    rows.push(`<tr>${pair.map(([name, role]) => `<td class="sign-cell"><div class="sign-line">${name}<br><span class="muted">${role}</span></div></td>`).join(pair.length === 1 ? "" : `<td style="width:8%;border:0"></td>`)}</tr>`);
  }
  return `<table class="signs">${rows.join("")}</table>`;
}
const storeSign = (s: SaleDocuments["dealership"], role = "VENDEDOR(A)"): [string, string] => [esc(s.name), `${role}${s.cnpj ? ` – CNPJ ${esc(formatDoc(s.cnpj))}` : ""}`];
const buyerSign = (c: SaleDocuments["customer"], role = "COMPRADOR(A)"): [string, string] => [esc(c.name), `${role}${c.document ? ` – ${docLabel(c.document)} ${esc(formatDoc(c.document))}` : ""}`];

/** Quadro com os dados do veículo */
function vehicleTable(x: { brand: string; model: string; version: string | null; year: number; manufactureYear: number | null; color: string | null; plate: string | null; chassis: string | null; renavam: string | null; km: number; fuel?: string | null }) {
  return `<table>
    <tr><th style="width:20%">Marca/Modelo</th><td colspan="3">${esc(`${x.brand} ${modelName(x)}`)}</td></tr>
    <tr><th>Ano fab./mod.</th><td>${yearFabMod(x)}</td><th style="width:18%">Cor</th><td>${fill(x.color, 100)}</td></tr>
    <tr><th>Placa</th><td>${fill(formatPlate(x.plate), 100)}</td><th>Km</th><td>${x.km ? x.km.toLocaleString("pt-BR") : fill(null, 100)}</td></tr>
    <tr><th>Chassi</th><td>${fill(x.chassis, 160)}</td><th>RENAVAM</th><td>${fill(x.renavam, 120)}</td></tr>
    ${x.fuel !== undefined ? `<tr><th>Combustível</th><td colspan="3">${fill(fuelName(x.fuel ?? null), 100)}</td></tr>` : ""}
  </table>`;
}

const BASE_CSS = `
  @page { size: A4; margin: 16mm 14mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-family: "Times New Roman", Georgia, serif; color: #111; font-size: 12.5px; line-height: 1.5; margin: 0; }
  h1 { font-size: 16px; text-align: center; margin: 0 0 4px; letter-spacing: .5px; }
  h2 { font-size: 13px; margin: 16px 0 6px; text-transform: uppercase; }
  p { margin: 0 0 8px; text-align: justify; }
  table { width: 100%; border-collapse: collapse; margin: 4px 0 10px; }
  td, th { border: 1px solid #999; padding: 4px 6px; text-align: left; vertical-align: top; font-size: 12px; }
  th { background: #f1f1f1; font-weight: bold; }
  .blank { display: inline-block; border-bottom: 1px solid #333; height: 1em; vertical-align: bottom; }
  .box { display: inline-block; width: 13px; height: 13px; border: 1px solid #333; margin-right: 6px; vertical-align: -2px; text-align: center; line-height: 12px; font-size: 11px; }
  .center { text-align: center; }
  .muted { color: #555; font-size: 11px; }
  table.signs { margin-top: 40px; }
  table.signs td { border: 0; padding: 0 0 34px; }
  .sign-cell { text-align: center; width: 46%; }
  .sign-line { border-top: 1px solid #111; padding-top: 4px; font-size: 12px; text-align: center; }
  .fields td { border: 0; padding: 1px 0; font-size: 12.5px; }
  .fields td:first-child { width: 150px; }
  .photos { width: 100%; }
  .photos td { border: 0; padding: 4px; width: 50%; }
  .photos img { width: 100%; height: 210px; object-fit: cover; border: 1px solid #ccc; }
  .copy { position: fixed; top: 45%; left: 0; right: 0; text-align: center; font-size: 90px; font-weight: bold; color: rgba(0,0,0,.07); transform: rotate(-25deg); pointer-events: none; }
  .toolbar { position: sticky; top: 0; background: #185FA5; color: #fff; padding: 10px 16px; display: flex; gap: 12px; align-items: center; font-family: Arial, sans-serif; font-size: 13px; z-index: 10; }
  .toolbar button { background: #fff; color: #185FA5; border: 0; border-radius: 6px; padding: 7px 14px; font-weight: bold; cursor: pointer; }
  .page { max-width: 780px; margin: 0 auto; padding: 24px; }
  .page-break { page-break-before: always; break-before: page; }
  @media print { .toolbar { display: none; } .page { padding: 0; max-width: none; } }
`;

function shell(title: string, body: string, extraCss = "", autoPrint = false) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>${BASE_CSS}${extraCss}</style></head><body>
<div class="toolbar"><span style="flex:1">${esc(title)}</span><button onclick="window.print()">Imprimir / salvar em PDF</button></div>
<div class="page">${body}</div>
${autoPrint ? `<script>window.addEventListener("load",function(){setTimeout(function(){window.print()},500)});</script>` : ""}
</body></html>`;
}

// ---------------- Contrato de venda (modelo da loja) ----------------

type ContractVariant = "default" | "noWarranty" | "photos";

/** Cor da loja (hex) ou o azul padrão; e a mesma cor bem clarinha, para fundos */
function brandColors(s: SaleDocuments["dealership"]) {
  const raw = (s.primaryColor ?? "").trim();
  const hex = /^#([0-9a-f]{6})$/i.test(raw) ? raw : /^#([0-9a-f]{3})$/i.test(raw) ? `#${raw.slice(1).split("").map((c) => c + c).join("")}` : "#185FA5";
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return { main: hex, soft: `rgba(${r},${g},${b},0.08)`, line: `rgba(${r},${g},${b},0.35)` };
}

/** Visual do contrato: títulos com barra de cor, quadros leves (pouca tinta e legível em preto e branco) */
function contractCss(s: SaleDocuments["dealership"]) {
  const c = brandColors(s);
  return `
  @page { size: A4; margin: 10mm 12mm; }
  .ct { font-family: Arial, Helvetica, sans-serif; font-size: 11px; line-height: 1.38; color: #1f2937; }
  .ct p { margin: 0 0 6px; }
  .ct table { margin: 0; }
  .ct td, .ct th { border: 0; padding: 0; font-size: 11px; }
  .ct .top { border-bottom: 3px solid ${c.main}; padding-bottom: 6px; margin-bottom: 8px; }
  .ct .top td { vertical-align: middle; }
  /* Logo em retângulo: logo quadrada é recortada no meio (onde fica o nome) */
  .ct img.ct-logo { width: 200px; height: 80px; object-fit: cover; object-position: center; border-radius: 4px; display: block; }
  .ct .store-name { font-size: 20px; font-weight: bold; color: ${c.main}; }
  .ct .store-sub { font-size: 10px; color: #6b7280; }
  .ct .meta { text-align: right; font-size: 11px; color: #4b5563; line-height: 1.6; }
  .ct .meta b { color: #111827; font-size: 13px; }
  .ct h1 { font-size: 16px; letter-spacing: .6px; margin: 2px 0 2px; color: #111827; }
  .ct .intro { text-align: center; color: #4b5563; margin-bottom: 6px; font-size: 10.5px; }
  .ct .sec { margin: 0 0 5px; break-inside: avoid; page-break-inside: avoid; }
  .ct h2.ct-h { font-size: 11.5px; text-transform: uppercase; letter-spacing: .4px; color: #111827; margin: 0 0 4px;
    padding: 3px 8px; border-left: 4px solid ${c.main}; background: ${c.soft}; }
  .ct h2.ct-h .n { color: ${c.main}; margin-right: 4px; }
  .ct .parties td.party { width: 49%; vertical-align: top; border: 1px solid ${c.line}; border-radius: 6px; padding: 6px 10px; }
  .ct .parties td.gap { width: 2%; }
  .ct .party-h { font-size: 10.5px; font-weight: bold; letter-spacing: .5px; color: ${c.main}; margin-bottom: 4px; }
  .ct .grid td { padding: 1px 8px; border-bottom: 1px solid #eef0f3; }
  .ct .grid td.k { color: #6b7280; width: 17%; white-space: nowrap; }
  .ct .grid td.v { font-weight: bold; width: 33%; }
  .ct .price td { vertical-align: top; }
  .ct .price .big { font-size: 22px; font-weight: bold; color: ${c.main}; line-height: 1.2; }
  .ct .price .words { color: #6b7280; font-size: 10.5px; }
  .ct .price td.split { border-left: 1px solid #e5e7eb; padding-left: 12px; }
  .ct .pay { margin: 0 0 5px; padding-left: 10px; border-left: 2px solid ${c.line}; }
  .ct table.dues { margin-top: 3px; }
  .ct table.dues td { font-size: 10px; padding: 1px 6px 1px 0; color: #374151; white-space: nowrap; }
  .ct .clause p { text-align: justify; font-size: 10.3px; line-height: 1.32; margin-bottom: 2px; }
  .ct .terms p, .ct .clause p + p { margin-bottom: 4px; }
  .ct .terms { margin-top: 6px; }
  .ct .when { margin: 6px 0 0; }
  .ct .closing { break-inside: avoid; page-break-inside: avoid; }
  .ct table.signs { margin-top: 22px; }
  .ct table.signs td { padding: 0; }
  .ct table.signs tr + tr td.sign-cell { padding-top: 36px; }
  .ct .sign-line { font-size: 11px; }
  .ct .sign-line b { font-size: 12px; }
  .ct .end { border-top: 3px solid ${c.main}; margin-top: 4px; }
  .ct .tradebox td, .ct .tradebox th { border: 1px solid #e5e7eb; padding: 3px 6px; font-size: 11px; }
  .ct .tradebox th { background: #f9fafb; color: #4b5563; }`;
}

/** Uma forma de pagamento no contrato novo: nome em destaque e, nas promissórias, os vencimentos em grade */
function contractPayLine(doc: SaleDocuments, p: SaleDocuments["payments"][number]) {
  const notes = p.method === "promissory" ? doc.promissoryNotes : [];
  let head = `<b>${esc(PAYMENT_NAMES[p.method] ?? p.method)}${p.bank ? ` – ${esc(p.bank)}` : ""}:</b> ${brl(p.amount)}`;
  const extra: string[] = [];
  if (p.method === "card_credit" && p.installments && p.installments > 1) {
    const per = p.installmentAmount ?? Math.round((p.amount / p.installments) * 100) / 100;
    head += ` em ${p.installments}x de ${brl(per)}`;
    if (p.installmentAmount) extra.push(`Total no cartão: ${brl(Math.round(p.installmentAmount * p.installments * 100) / 100)}`);
  }
  if (notes.length) {
    const total = notes.reduce((a, x) => a + x.amount, 0);
    head += ` em ${notes.length} parcela(s) · total com juros ${brl(total)}`;
  } else if (p.method === "down_rest") {
    extra.push(`Promissória com vencimento em ${shortDate(p.paymentDate ?? doc.soldAt)}`);
  } else {
    extra.push(`Data: ${shortDate(p.paymentDate ?? doc.soldAt)}`);
  }
  if (p.notes) extra.push(esc(p.notes));
  const grid = notes.length
    ? `<table class="dues">${Array.from({ length: Math.ceil(notes.length / 4) }, (_, r) => `<tr>${notes.slice(r * 4, r * 4 + 4).map((x) => `<td><b>${x.number}ª</b> ${shortDate(x.dueDate)} · ${brl(x.amount)}</td>`).join("")}</tr>`).join("")}</table>`
    : "";
  // Venda com promissórias: a taxa de alienação vai junto delas
  const fee = p.method === "promissory" && (doc.alienationFee ?? 0) > 0
    ? `<div style="margin-top:3px"><b>+ Taxa de alienação:</b> ${brl(doc.alienationFee!)}${doc.alienationDueDate ? ` · promissória com vencimento em ${shortDate(doc.alienationDueDate)}` : ""}</div>` : "";
  return `<div class="pay">${head}${extra.length ? `<br><span class="words">${extra.join(" · ")}</span>` : ""}${grid}${fee}</div>`;
}

const ORDINALS = ["PRIMEIRA", "SEGUNDA", "TERCEIRA", "QUARTA", "QUINTA", "SEXTA", "SÉTIMA", "OITAVA", "NONA", "DÉCIMA"];
/** "Dia 04 de Dezembro de 2026." (como nos modelos da loja) */
const dayLine = (iso: string) => { const { d, m, y } = dateParts(iso); return `Dia ${String(d).padStart(2, "0")} de ${cap(MONTHS[m])} de ${y}.`; };
/** Valor da taxa de alienação/TCP: o da venda, ou linha em branco */
const tcpValue = (doc: SaleDocuments) => ((doc.alienationFee ?? 0) > 0 ? brl(doc.alienationFee!) : `R$ ${blank(70)}`);

/** Seção do contrato. label = "1ª CLÁUSULA -" / "CLÁUSULA PRIMEIRA –" (vazio = sem número) */
const ctSec = (label: string, title: string, inner: string, clause = true) =>
  `<div class="sec${clause ? " clause" : ""}">${title ? `<h2 class="ct-h">${label ? `<span class="n">${label}</span> ` : ""}${title}</h2>` : ""}${inner}</div>`;

/** Cabeçalho com logo/nome da loja e nº do contrato */
function ctTop(doc: SaleDocuments) {
  const s = doc.dealership, place = cityState(s), hour = timeOf(doc.createdAt);
  return `${canceledBanner(doc)}
  <table class="top"><tr>
    <td>${s.logoUrl ? `<img class="ct-logo" src="${esc(s.logoUrl)}" alt="">` : `<div class="store-name">${esc(s.name)}</div>`}
      ${s.phone || place ? `<div class="store-sub">${[place, s.phone ? formatPhone(s.phone) : null].filter(Boolean).map((x) => esc(x)).join(" · ")}</div>` : ""}</td>
    <td class="meta"><b>Contrato nº ${esc(doc.contractNumber)}</b><br>${place ? `${esc(place)}, ` : ""}${longDate(doc.soldAt)}${hour ? ` às ${esc(hour)}` : ""}<br>Vendedor(a): ${esc(doc.seller)}</td>
  </tr></table>`;
}

/** VENDEDOR / COMPRADOR com a escrita dos modelos da loja */
function ctParties(doc: SaleDocuments) {
  const s = doc.dealership, c = doc.customer;
  return `<table class="parties sec"><tr>
    <td class="party"><div class="party-h">VENDEDOR:</div>
      <b>${esc(s.name)}</b>, pessoa jurídica de direito privado, inscrita no CNPJ ${fill(formatDoc(s.cnpj), 150)}, com sede em ${fill(cityState(s), 120)}, na ${fill(s.street, 180)}, nº ${fill(s.number, 50)} bairro ${fill(s.district, 120)}.</td>
    <td class="gap"></td>
    <td class="party"><div class="party-h">COMPRADOR:</div>
      <b>${esc(c.name)}</b> RG/IE nº. ${fill(c.rg, 110)} e inscrito no CPF/CNPJ sob o nº. ${fill(formatDoc(c.document), 130)}, com endereço em ${fill(c.address, 260)}, telefone: ${fill(formatPhone(c.phone), 110)}.</td>
  </tr></table>`;
}

/** Quadro do objeto: mesmos campos e ordem dos modelos da loja */
function ctObjectGrid(doc: SaleDocuments, photos = false) {
  const v = doc.vehicle, hour = timeOf(doc.createdAt);
  const kv = (k: string, val: string) => `<td class="k">${k}:</td><td class="v">${val}</td>`;
  return `<table class="grid">
      <tr>${kv("Marca", esc(v.brand.toUpperCase()))}${kv("Ano Fab/Mod", yearFabMod(v))}</tr>
      <tr>${kv("Modelo", esc(modelName(v).toUpperCase()))}${kv("Km", v.km ? String(v.km) : blank(80))}</tr>
      <tr>${kv("Cor", fill(v.color?.toUpperCase(), 100))}${kv("Placa", fill(formatPlate(v.plate), 100))}</tr>
      <tr>${kv("Combustível", fill(fuelName(v.fuel), 100))}${kv("Renavam", fill(v.renavam, 120))}</tr>
      <tr>${kv("Vendedor", esc(doc.seller.toUpperCase()))}${kv("Chassi", fill(v.chassis, 160))}</tr>
      <tr>${kv("Data da venda", shortDate(doc.soldAt))}${kv("Hora", fill(hour, 80))}</tr>
      ${photos ? `<tr>${kv("Fotos", "Anexo 1")}<td></td><td></td></tr>` : ""}
    </table>`;
}

/** Preço e formas de pagamento (uma por bloco) */
function ctPayment(doc: SaleDocuments) {
  const payLines = [
    ...doc.tradeIns.map((t) => `<div class="pay"><b>Veículo na troca:</b> ${brl(t.value)} – ${esc(`${t.brand} ${modelName(t)}`)}${t.color ? `, ${esc(t.color.toUpperCase())}` : ""}, ano fab/mod: ${yearFabMod(t)}${t.plate ? `, placa: ${esc(formatPlate(t.plate))}` : ""}${t.renavam ? `, Renavam: ${esc(t.renavam)}` : ""}${t.chassis ? `, chassi: ${esc(t.chassis)}` : ""}${t.km ? `, km: ${t.km}` : ""}${tradeDebtsText(t)}<br><span class="words">Valor líquido do veículo na troca: ${brl(t.value)}</span></div>`),
    ...doc.payments.map((p) => contractPayLine(doc, p)),
    ...((doc.alienationFee ?? 0) > 0 && !doc.payments.some((p) => p.method === "promissory") ? [`<div class="pay"><b>Taxa de alienação:</b> ${brl(doc.alienationFee!)}</div>`] : []),
  ];
  return `<table class="price"><tr>
      <td style="width:34%"><div class="big">${brl(doc.price)}</div><div class="words">valor da venda</div><div class="words">(${moneyInWords(doc.price)})</div></td>
      <td class="split"><div style="margin-bottom:4px">O pagamento se dará da seguinte forma:</div>${payLines.join("")}</td>
    </tr></table>`;
}

const ctNotes = (doc: SaleDocuments) => `<p>${doc.notes ? esc(doc.notes).replace(/\n/g, "<br>") : blank(560)}</p>`;

// Cláusulas do contrato de venda (modelo "Contrato de venda")
const CLAUSES_DEFAULT: [string, string][] = [
  ["DA RESPONSABILIDADE CIVIL E CRIMINAL", "A partir desta data e hora, o COMPRADOR se responsabiliza por quaisquer danos, seja no âmbito civil ou criminal, decorrente da utilização do veículo ora adquirido, inclusive multas e pontuações na CNH decorrentes de tais infrações, sejam elas de âmbito Municipal, Estadual e ou Federal, bem como, fica responsável também, nos mesmos termos acima, até a presente data e hora, por eventual veículo dado na compra do objeto do presente, respondendo ainda o comprador, pela evicção e eventuais vícios redibitórios do mesmo."],
  ["INFRAÇÕES E MULTAS", "A Loja não se responsabiliza, por identificar e informar as multas nos veículos e motocicletas, essa responsabilidade é inteiramente do proprietário comprador, verificar o registro de autuação de multas, para indicar o condutor infrator. Caso ocorrendo registros e não seja indicado o condutor, a multa será duplicada por os órgãos do SENATRAN (DETRAN, DNIT, AMC, PRF e ORGÃOS MUNICIPAIS)."],
  ["DA TRANSFERÊNCIA DO BEM", "O comprador se compromete em custear todas as taxas de cartório e DETRAN após a quitação da mesma."],
  ["LEI GERAL DE PROTEÇÃO DE DADOS", "A empresa VENDEDORA em questão, está em conformidade com a Lei 13.709/2018 – LGPD, protegendo os direitos fundamentais de liberdade e de privacidade e o livre desenvolvimento da personalidade da pessoa natural no que diz respeito às operações realizadas com os dados pessoais armazenados de forma física ou digital ora fornecidos para o fim de elaborar este documento e realizar os trâmites necessários para a perfeita prestação de serviços contratada em questão. Em respeito ao artigo 7º, inciso I e artigo 8º, § 1º da aludida Lei, tais dados serão utilizados somente, e tão somente, com a finalidade de manutenção necessária para este contrato, estando o titular autorizando e dando sua ciência de fornecimento para este fim específico;"],
  ["DA DESISTÊNCIA", "Em caso de desistência de ambas as partes nos primeiros trinta dias após a compra, haverá uma perca de 20% do valor total do bem, após os trintas dias será feito um cálculo em cima do prazo em que o cliente está com o veículos. Obs: Em casos de devolução, a empresa tem até 30 dias a contar da desistência para fazer o estorno do valor. Somente será concordado a devolução mediante a entrega do veículo a empresa."],
];

/** Nos modelos da loja o texto fala em "moto"; quando o veículo vendido não é moto, vira "veículo" */
function forVehicle(doc: SaleDocuments, text: string) {
  if (doc.vehicle.type === "moto") return text;
  return text
    .replace(/\b([Aa]) motocicleta\b/g, (_m, a: string) => (a === "A" ? "O veículo" : "o veículo"))
    .replace(/\b([Aa]) moto\b/g, (_m, a: string) => (a === "A" ? "O veículo" : "o veículo"))
    .replace("o veículo seja envolvida", "o veículo seja envolvido")
    .replace("Caso o veículo recuperada", "Caso o veículo seja recuperado");
}

// Termos do "Contrato de venda sem garantia" (venda na promissória)
const termsNoWarranty = (doc: SaleDocuments) => termsNoWarrantyRaw(doc).map((t) => forVehicle(doc, t));
const termsNoWarrantyRaw = (doc: SaleDocuments) => [
  "A venda do veículo sem acordo com a empresa, estando o cliente ainda devendo promissórias, fica sujeito a processo criminal por estelionato, caso haja acordo de venda, o primeiro comprador, fica como fiador e ainda é responsável pelo pagamento das prestações da promissória e pelos pagamentos de impostos, multas, acidentes de trânsito e demais prejuízos causados por quem estiver de posse do veículo. Respondendo também como responsável cível e criminal.",
  "Será cobrada uma taxa de 20% após o dia do vencimento da parcela.",
  "O comprador aceita e concorda que caso fique inadimplente por mais de sessenta dias a contar do vencimento, a loja fica no direito de colocar busca e apreensão no veículo, ficando assim como aluguel da mesma a quantia paga pelo cliente, sendo devolvido o valor que restar.",
  "O comprador aceita e concorda que em caso de atraso de cento e vinte dias a contar do vencimento, a empresa fica no direito de encerrar o contrato com perca de 20% do valor do bem e sendo descontado com juros de mora o atraso das parcelas, sendo devolvido o valor que restar. Sendo devolvido amigavelmente, dando fim a dívida e obrigações.",
  `No caso de vendas na promissória acima de quatro parcelas, será cobrada uma taxa de ${tcpValue(doc)} de TCP (Taxa de Compra na Promissória). Esse valor não conta como parcela. A empresa não tem a obrigação de efetuar o procedimento de alienação logo após o pagamento da taxa.`,
  "O comprador, aceita e se compromete em levar a motocicleta ao posto do DETRAN no dia e hora que estiver marcado o agendamento de vistoria feito pela empresa, para procedimentos referentes a alienação, com adendo de que o mesmo foi avisado pela empresa dias antes. Em caso de não cumprimento desta cláusula por parte do comprador, o mesmo fica sujeito a multa por atraso de conclusão de transferência e retenção veicular de acordo com o artigo 233 do código de trânsito brasileiro (CTB). O valor pago pela empresa na vistoria, também entrará como despesa para o comprador em caso do não cumprimento deste.",
  "No caso de alienação, caso a placa ainda não seja a MERCOSUL e o órgão responsável pela conclusão da transferência (DETRAN), requerer mudança da mesma, fica por conta do COMPRADOR a confecção da nova placa, tendo em vista que a moto ficará em posse do cliente.",
  "O veículo tem que estar TOTALMENTE EM DIAS até o dia da vistoria, IPVA, LICENCIAMENTO SE ESTIVER VENCIDO O FINAL DA PLACA E MULTAS. Em caso de não cumprimento desta cláusula por parte do comprador, a transferência ficará em aberto implicando em retenção veicular de acordo com o artigo 233 do código de trânsito brasileiro (CTB).",
  "Será concedido um desconto de até 20% para prazos acima de 10 parcelas, caso o cliente pague duas parcelas no mesmo mês. (Obs.: O desconto será dado de maneira decrescente.)",
  "Em caso de desistência de ambas as partes nos primeiros trinta dias após a compra, haverá uma perca de 20% do valor total do bem. Em caso de desistência após esse período, será feito um cálculo de quitação das notas promissórias, sujeito a avaliação de caso. A empresa tem até 30 dias para fazer o estorno do valor concordado com o comprador. Somente será concordado o estorno mediante a entrega do veículo.",
  "Caso haja inadimplência nas parcelas da promissória o documento novo, do ano vigente não será entregue ao cliente, somente via pagamento das mesmas.",
  "Em caso de roubo, o cliente precisa fazer o boletim de ocorrência e em seguida comunicar a empresa. Caso a moto recuperada, a empresa tem por obrigação retirar a queixa de roubo do veículo em até cinco dias úteis. Caso não seja recuperada, o cliente se compromete em continuar pagando a moto, tendo em vista que a dívida é contratual.",
  "Em caso de apreensão do veículo por natureza fiscalizatória, o comprador concorda em arcar com todas as despesas de taxas e serviços de despachante para retirar o veículo. Isentando a empresa de tais responsabilidades, tanto financeiras como burocráticas.",
  "O comprador tem por obrigação realizar os procedimentos para a transferência do veículo em até 10 dias úteis após a quitação. Todas as despesas, incluindo DUT Eletrônico e conclusão de transferência é de responsabilidade do comprador. Caso o procedimento não seja feito por interferência ou falta de compromisso do cliente, a empresa fica no direito de fazer a comunicação de venda no nome do titular do contrato. Sem aviso prévio, tendo em vista que o mesmo foi avisado no dia da compra e na quitação.",
  "O cliente concorda e aceita que caso a moto seja envolvida em algum processo criminal que não seja roubo ou furto da mesma, o negócio é desfeito com perca de 20% para o cliente e caso tenha parcelas pagas, fica como aluguel da mesma de forma imediata e irreversível.",
  "O cliente concorda e aceita que em casos de multas, transferir a pontuação das penalidades e em seguida, pagar as multas até o dia do vencimento. Ficando sujeito a processo por quebra de cláusula contratual, caso não haja resolução do problema.",
  "Após esta data a concessionária e o ex-proprietário ficam isentos de qualquer responsabilidade, seja por prejuízos cíveis ou criminais.",
  "Estando assim acertado e concordado entre as partes, o contrato passa a valer a partir da assinatura deste contrato, podendo ser executado sob qualquer quebra de cláusula de ambas as partes, sem aviso prévio.",
];

// Cláusulas do "Contrato de venda com fotos" (TCP), a partir da terceira
const clausesPhotos = (doc: SaleDocuments): [string, string][] => clausesPhotosRaw(doc).map(([t, x]) => [t, forVehicle(doc, x)]);
const clausesPhotosRaw = (doc: SaleDocuments): [string, string][] => [
  ["SOBRE A TCP", `No caso de vendas na promissória, será cobrada de forma OBRIGATÓRIA uma taxa de ${tcpValue(doc)}${(doc.alienationFee ?? 0) > 0 ? ` (${moneyInWords(doc.alienationFee!).toUpperCase()})` : ""}. Esse valor não conta como parcela e serve para retirar a moto do nome do antigo proprietário e transferir para o nome da empresa, como uma forma de alienação. A empresa não tem a obrigação de efetuar o procedimento logo após o pagamento da mesma, ficando sobre o entendimento do cliente que fica a critério da empresa quando realizar o mesmo.`],
  ["PROCEDIMENTO DETRAN", "O comprador, aceita e se compromete em levar a motocicleta ao posto do DETRAN no dia e hora que estiver marcado o agendamento de vistoria feito pela empresa, para procedimentos referentes a alienação, com adendo de que o mesmo foi avisado pela empresa dias antes. Em caso de não cumprimento desta cláusula por parte do comprador, o mesmo fica sujeito a multa por atraso de conclusão de transferência e retenção veicular de acordo com o artigo 233 do código de trânsito brasileiro (CTB). O valor pago pela empresa na vistoria, também entrará como despesa para o comprador em caso do não cumprimento deste."],
  ["PLACA MERCOSUL", "O cliente aceita e concorda que caso a placa ainda não seja a MERCOSUL e o órgão responsável pela conclusão da transferência (DETRAN), requerer mudança da mesma, fica por conta do COMPRADOR a confecção da nova placa, tendo em vista que a moto ficará em posse do cliente. Caso a placa já seja MERCOSUL, desconsiderar esta cláusula. Obs:. Após o procedimento, o veículo não pode circular com a placa antiga, sendo necessário a troca imediata da placa. Sujeito a retenção veicular e multa."],
  ["DÉBITOS NO VEÍCULO", "O veículo tem que estar TOTALMENTE EM DIAS até o dia da vistoria, IPVA, LICENCIAMENTO SE ESTIVER VENCIDO O FINAL DA PLACA E MULTAS. Em caso de não cumprimento desta cláusula por parte do comprador, a transferência ficará em aberto implicando em retenção veicular de acordo com o artigo 233 do código de trânsito brasileiro (CTB). Podendo o veículo ser recolhido em fiscalizações. Caso haja, fica por conta do comprador todos os gastos com a retirada do veículo do posto de fiscalização. Obs:. Despachante e taxas."],
  ["IPVA DO ANO VIGENTE", "O comprador aceita e concorda que em caso de procedimento de conclusão da TCP, o mesmo terá de pagar o valor total do IPVA, caso esteja parcelado deverá o cliente quitar as parcelas subsequentes até o dia da vistoria."],
  ["FORO DE ELEIÇÃO", "Para dirimir quaisquer dúvidas decorrentes do presente, as partes estabelecem desde já, com exclusividade, o foro da Comarca da VENDEDORA, por mais privilegiado que outro possa ser. O COMPRADOR, de livre e espontânea vontade, RENUNCIA ao foro previsto no artigo 101, I do Código de Defesa do Consumidor;"],
  ["INFRAÇÕES E MULTAS", "A Loja não se responsabiliza, por identificar e informar as multas nos veículos e motocicletas, essa responsabilidade é inteiramente do proprietário comprador, verificar o registro de autuação de multas, para indicar o condutor infrator. Caso ocorrendo registros e não seja indicado o condutor, a multa será duplicada por os órgãos do SENATRAN (DETRAN, DNIT, AMC, PRF e ORGÃOS MUNICIPAIS).<br>E, para que produza seus legais efeitos, firmo o presente termo,"],
];

const witness = (n: number): [string, string] => [`Testemunha ${n}`, "RG/CPF"];

function contractBody(doc: SaleDocuments, variant: ContractVariant): [string, string] {
  const s = doc.dealership, c = doc.customer, v = doc.vehicle;
  const named = variant !== "default";
  const onPromissory = doc.promissoryNotes.length > 0 || doc.payments.some((p) => p.method === "promissory"); // "CLÁUSULA PRIMEIRA – DO OBJETO" nos modelos sem garantia e com fotos
  const parts: string[] = [];

  parts.push(ctSec(named ? "CLÁUSULA PRIMEIRA –" : "", "DO OBJETO", ctObjectGrid(doc, variant === "photos"), false));
  if (variant === "default") parts.push(ctSec("", "OBSERVAÇÕES DE VENDA", ctNotes(doc), false));
  parts.push(ctSec(named ? "CLÁUSULA SEGUNDA -" : "", "DO PREÇO E FORMA DE PAGAMENTO", ctPayment(doc), false));
  if (variant !== "noWarranty") parts.push(ctSec("", "DOCUMENTAÇÃO", `<p>${variant === "photos" ? "Situação" : "Dados da transferencia"}: ${fill(doc.transferInfo, 200)}</p>`, false));
  if (variant !== "default") parts.push(ctSec("", "OBSERVAÇÕES:", ctNotes(doc), false));

  if (variant === "default" && onPromissory) {
    // Venda na promissória: cláusulas do contrato normal + as da TCP + as condições das promissórias
    const terms = termsNoWarranty(doc), tcp = clausesPhotos(doc);
    const list: [string, string][] = [
      ...CLAUSES_DEFAULT.slice(0, 4).map(([t, x]): [string, string] => [t, `<p>${x}</p>`]),
      ["DA DESISTÊNCIA", `<p>${terms[9]}</p>`],
      ...tcp.slice(0, 5).map(([t, x]): [string, string] => [t, `<p>${x}</p>`]),
      ["DAS CONDIÇÕES DA VENDA NA PROMISSÓRIA", [0, 1, 2, 3, 8, 10, 11, 12, 13, 14, 15, 16, 17].map((i) => `<p>${terms[i]}</p>`).join("")],
      [tcp[5][0], `<p>${tcp[5][1]}</p><p>E, para que produza seus legais efeitos, firmo o presente termo,</p>`],
    ];
    // A cláusula longa pode quebrar de página (as outras ficam inteiras)
    list.forEach(([t, html], i) => parts.push(html.length > 2500
      ? `<div class="clause"><h2 class="ct-h" style="break-after:avoid;page-break-after:avoid"><span class="n">${i + 1}ª CLÁUSULA -</span> ${t}</h2>${html}</div>`
      : ctSec(`${i + 1}ª CLÁUSULA -`, t, html)));
  } else if (variant === "default") {
    CLAUSES_DEFAULT.forEach(([t, text], i) => parts.push(ctSec(`${i + 1}ª CLÁUSULA -`, t, `<p>${text}</p>`)));
  } else if (variant === "noWarranty") {
    parts.push(`<div class="clause terms">${termsNoWarranty(doc).map((t) => `<p>${t}</p>`).join("")}</div>`);
  } else {
    clausesPhotos(doc).forEach(([t, text], i) => parts.push(ctSec(`CLÁUSULA ${ORDINALS[i + 2]} -`, t, `<p>${text}</p>`)));
  }

  const storeSig: [string, string] = [`<b>${esc(s.name)}</b>`, s.cnpj ? esc(formatDoc(s.cnpj)) : ""];
  const buyerSig: [string, string] = [`<b>${esc(c.name)}</b>`, c.document ? esc(formatDoc(c.document)) : ""];
  const sigs = variant === "noWarranty" || (variant === "default" && onPromissory) ? signs(buyerSig, witness(1), storeSig) : signs(buyerSig, storeSig);

  const photos = (v.photos ?? []).slice(0, 6);
  const body = `<div class="ct">
  ${ctTop(doc)}
  <h1 class="center">${variant === "photos" ? "CONTRATO DE VENDA TCP - TAXA DE COMPRA NA PROMISSÓRIA" : "CONTRATO DE COMPRA E VENDA"}</h1>
  ${ctParties(doc)}
  <p class="intro">As partes acima referidas e qualificadas resolvem entabular a presente compra e venda na forma e termos a seguir expostos:</p>
  ${parts.join("\n")}
  <div class="closing">
  <p class="when">${dayLine(doc.soldAt)}</p>
  ${sigs}
  <div class="end"></div>
  </div>
  ${variant === "photos" ? `
  <div class="page-break"></div>
  ${ctSec("ANEXO 1 –", "FOTOS DO VEÍCULO", `<p class="muted">${esc(`${v.brand} ${modelName(v)}`)} – placa ${fill(formatPlate(v.plate), 90)} – contrato nº ${esc(doc.contractNumber)}</p>
  ${photos.length
    ? `<table class="photos">${Array.from({ length: Math.ceil(photos.length / 2) }, (_, i) => `<tr>${photos.slice(i * 2, i * 2 + 2).map((u) => `<td><img src="${esc(u)}" alt=""></td>`).join("")}</tr>`).join("")}</table>`
    : `<p>Este veículo ainda não tem fotos cadastradas. Adicione em Estoque → Dados do veículo → Mídias.</p>`}`, false)}
  ${signs(buyerSig, storeSig)}` : ""}
  </div>`;
  return [body, contractCss(s)];
}

// ---------------- Promissórias e duplicatas ----------------

const NP_CSS = `
  body { font-size: 12px; }
  .np { position: relative; border: 1.5px solid #222; border-radius: 4px; padding: 10px 14px; margin-bottom: 12px; page-break-inside: avoid; break-inside: avoid; min-height: 82mm; }
  .np-head { display: flex; gap: 14px; align-items: center; border-bottom: 1px solid #999; padding-bottom: 6px; margin-bottom: 8px; }
  .np-title { flex: 1; text-align: center; font-weight: bold; font-size: 15px; letter-spacing: 1px; }
  .np-value { border: 1.5px solid #222; padding: 3px 10px; font-weight: bold; font-size: 14px; }
  .np-label { color: #555; font-size: 11px; }
  .np-foot { display: flex; gap: 20px; align-items: flex-end; margin-top: 8px; }
  .np-emit { flex: 1.4; line-height: 1.7; }
  .np-sign { flex: 1; text-align: center; }
  .np-sign div { border-top: 1px solid #111; padding-top: 3px; margin-top: 40px; font-size: 11px; }
  .np-aval { border-top: 1px dashed #bbb; padding-top: 6px; }
  .np-aval .np-sign div { margin-top: 26px; }
  .np-paid { position: absolute; top: 40%; left: 50%; transform: translate(-50%,-50%) rotate(-12deg); font-size: 34px; font-weight: bold; color: rgba(4,120,87,.35); border: 4px solid rgba(4,120,87,.35); padding: 2px 18px; }
  .np:nth-of-type(3n) { page-break-after: always; break-after: page; }
`;

/** Capa do carnê: do tamanho de uma promissória, com cliente, moto e espaço para observação */
function promissoryCover(doc: SaleDocuments) {
  const s = doc.dealership, c = doc.customer, v = doc.vehicle;
  const all = doc.promissoryNotes;
  const same = all.length > 0 && all.every((n) => Math.abs(n.amount - all[0].amount) < 0.01);
  // O cadastro tem o endereço num campo só: o CEP aparece se estiver nele
  const zip = (c.address ?? "").match(/\b\d{5}-?\d{3}\b/)?.[0] ?? null;
  const f = (label: string, value: string, span = 1) => `<td class="cv-f" colspan="${span}"><span>${label}</span><div>${value}</div></td>`;
  return `
    <div class="np np-cover"><table class="cv-wrap"><tr>
      <td class="cv-band">
        ${s.logoUrl ? `<div class="cv-logo"><img src="${esc(s.logoUrl)}" alt=""></div>` : `<div class="cv-store">${esc(s.name)}</div>`}
        <div class="cv-big">CARNÊ</div>
        <div class="cv-big2">de promissórias</div>
        <div class="cv-info">
          <span>Contrato</span><b>${esc(doc.contractNumber)}</b>
          ${all.length ? `<span>Parcelas</span><b>${same ? `${all.length}x de ${brl(all[0].amount)}` : `${all.length} parcelas`}</b>` : ""}
          ${all.length ? `<span>Vencimentos</span><b>${shortDate(all[0].dueDate)} a ${shortDate(all[all.length - 1].dueDate)}</b>` : ""}
          ${(doc.alienationFee ?? 0) > 0 ? `<span>Alienação</span><b>${brl(doc.alienationFee!)}${doc.alienationDueDate ? ` · vence ${shortDate(doc.alienationDueDate)}` : ""}</b>` : ""}
          <span>Vendedor(a)</span><b>${esc(doc.seller)}</b>
        </div>
      </td>
      <td class="cv-body">
        <div class="np-wm">${esc(s.name)}</div>
        <div class="cv-sec">Cliente</div>
        <table class="cv-grid">
          <tr>${f("Nome", `<b>${esc(c.name)}</b>`, 3)}</tr>
          <tr>${f(docLabel(c.document), fill(formatDoc(c.document), 120))}${f("Telefone", fill(formatPhone(c.phone), 110))}${f("CEP", fill(zip, 80))}</tr>
          <tr>${f("Endereço", fill(c.address, 300), 3)}</tr>
        </table>
        <div class="cv-sec">Moto</div>
        <table class="cv-grid">
          <tr>${f("Modelo", `<b>${esc(`${v.brand} ${modelName(v)}`.toUpperCase())}</b>`, 2)}${f("Placa", `<b>${fill(formatPlate(v.plate), 90)}</b>`)}</tr>
          <tr>${f("Renavam", fill(v.renavam, 110))}${f("Cor", fill(v.color?.toUpperCase(), 80))}${f("Ano / Km", `${yearFabMod(v)} · ${v.km ? `${v.km.toLocaleString("pt-BR")} km` : blank(60)}`)}</tr>
        </table>
        <div class="cv-obs"><span>Observações</span><div class="cv-line"></div><div class="cv-line"></div></div>
      </td>
    </tr></table></div>`;
}

/** Promissórias do restante de entrada (número negativo = não é parcela do carnê) */
function restNotes(doc: SaleDocuments): SaleDocuments["promissoryNotes"] {
  return doc.payments.filter((p) => p.method === "down_rest").map((p, i) => ({
    id: `rest-${i}`, number: -(i + 1), total: 0, amount: p.amount, dueDate: p.paymentDate ?? doc.soldAt, paid: !!p.paid, paidAt: null,
  }));
}

function promissoryBody(doc: SaleDocuments, opts: { onlyOpen?: boolean; onlyRest?: boolean } = {}) {
  const s = doc.dealership, c = doc.customer;
  const notes = opts.onlyRest ? [] : doc.promissoryNotes.filter((n) => !opts.onlyOpen || !n.paid);
  const rest = restNotes(doc).filter((n) => !opts.onlyOpen || !n.paid);
  const issueDate = longDate(doc.soldAt);
  // Promissória da taxa de alienação: vem logo depois da capa
  const feeNote = (doc.alienationFee ?? 0) > 0
    ? { id: "alienation", number: 0, total: 0, amount: doc.alienationFee!, dueDate: doc.alienationDueDate ?? doc.soldAt, paid: !!doc.alienationPaid, paidAt: null }
    : null;
  const card = (n: SaleDocuments["promissoryNotes"][number]) => {
    const { d, m, y } = dateParts(n.dueDate);
    const isFee = n.number === 0; // promissória da taxa de alienação
    const isRest = n.number < 0; // restante de entrada
    const label = isFee ? "Alienação" : isRest ? "Entrada" : `${n.number}/${n.total}`;
    return `
    <div class="np"><table class="np-wrap"><tr>
      <td class="np-stub">
        <div class="np-stub-title">CANHOTO</div>
        <div class="np-stub-store">${esc(s.name)}</div>
        <div><span class="np-label">${isFee || isRest ? "Referente" : "Parcela"}</span> <b>${isFee ? "Taxa de alienação" : isRest ? "Restante de entrada" : label}</b></div>
        <div><span class="np-label">Vencimento</span><br><b>${shortDate(n.dueDate)}</b></div>
        <div><span class="np-label">Valor</span><br><b class="np-stub-value">${brl(n.amount)}</b></div>
        <div><span class="np-label">Cliente</span><br>${esc(c.name)}</div>
        <div><span class="np-label">Contrato</span> ${esc(doc.contractNumber)}</div>
        <div class="np-stub-paid"><span class="np-label">Pago em</span> ____/____/______</div>
        <div class="np-stub-sign">Visto</div>
      </td>
      <td class="np-cut"><span>✂</span></td>
      <td class="np-main">
      <div class="np-wm">${esc(s.name)}</div>
      <div class="np-head">
        <div><span class="np-label">${isFee || isRest ? "" : "Nº"}</span> <b>${label}</b></div>
        <div class="np-title">NOTA PROMISSÓRIA<div class="np-store">${esc(s.name)}${s.cnpj ? ` · CNPJ ${esc(formatDoc(s.cnpj))}` : ""}</div></div>
        <div><span class="np-label">Vencimento</span> <b>${shortDate(n.dueDate)}</b></div>
        <div class="np-value">${brl(n.amount)}</div>
      </div>
      <p>Ao(s) <b>${d}</b> dia(s) do mês de <b>${MONTHS[m]}</b> do ano de <b>${y}</b>, pagarei por esta única via de <b>NOTA PROMISSÓRIA</b>
      a <b>${esc(s.name)}</b>, CNPJ ${fill(formatDoc(s.cnpj), 140)}, ou à sua ordem, a quantia de
      <b>${esc(moneyInWords(n.amount).toUpperCase())}</b>, em moeda corrente deste país.</p>
      <p>Pagável em ${fill(cityState(s), 120)}. &nbsp; Referente ${isFee ? "à taxa de alienação do" : isRest ? "ao restante da entrada do" : "ao"} contrato nº ${esc(doc.contractNumber)}.</p>
      <div class="np-foot">
        <div class="np-emit">
          <div><span class="np-label">Emitente:</span> ${esc(c.name)}</div>
          <div><span class="np-label">${docLabel(c.document)}:</span> ${fill(formatDoc(c.document), 130)}</div>
          <div><span class="np-label">Endereço:</span> ${fill(c.address, 230)}</div>
          <div><span class="np-label">Emissão:</span> ${fill(s.city, 90)}, ${issueDate}</div>
        </div>
        <div class="np-sign"><div>Assinatura do emitente</div></div>
      </div>
      <div class="np-foot np-aval">
        <div class="np-emit">
          <div><span class="np-label">Avalista:</span> ${blank(230)}</div>
          <div style="white-space:nowrap"><span class="np-label">CPF:</span> ${blank(80)} &nbsp; <span class="np-label">Endereço:</span> ${blank(90)}</div>
        </div>
        <div class="np-sign"><div>Assinatura do avalista (opcional)</div></div>
      </div>
      </td></tr></table>
      ${n.paid ? `<div class="np-paid">PAGA${n.paidAt ? ` em ${shortDate(n.paidAt)}` : ""}</div>` : ""}
    </div>`;
  };
  if (opts.onlyRest) {
    return rest.length
      ? `<div class="np-list">${rest.map(card).join("")}</div>`
      : `<p class="center" style="margin-top:40px">Esta venda não tem restante de entrada ${opts.onlyOpen ? "em aberto" : ""}.</p>`;
  }
  // Ordem do carnê: capa, alienação, restante de entrada e as parcelas
  return notes.length
    ? `<div class="np-list">${promissoryCover(doc)}${feeNote && (!opts.onlyOpen || !feeNote.paid) ? card(feeNote) : ""}${rest.map(card).join("")}${notes.map(card).join("")}</div>`
    : `<p class="center" style="margin-top:40px">Esta venda não tem promissórias ${opts.onlyOpen ? "em aberto" : "cadastradas"}.</p>`;
}

/** Promissórias com a cor da loja, no mesmo estilo do contrato (texto da nota não muda) */
function npCss(s: SaleDocuments["dealership"]) {
  const c = brandColors(s);
  return `${NP_CSS}
  .np { font-family: Arial, Helvetica, sans-serif; border: 1px solid ${c.line}; border-top: 4px solid ${c.main}; border-radius: 6px; padding: 10px 14px; }
  .np p { font-size: 11.5px; line-height: 1.5; }
  .np-head { border-bottom: 1px solid #e5e7eb; }
  .np-title { color: ${c.main}; font-size: 15px; letter-spacing: 1.5px; }
  .np-store { font-size: 10px; color: #6b7280; font-weight: normal; letter-spacing: 0; }
  .np-value { border: 1.5px solid ${c.main}; color: ${c.main}; border-radius: 4px; background: ${c.soft}; }
  .np-label { color: #6b7280; }
  .np-sign div { border-top-color: #374151; }
  /* Canhoto: fica com a loja, destacado na linha pontilhada */
  .np { padding: 0; overflow: hidden; min-height: 0; height: 84mm; }
  /* a tabela ocupa a nota inteira, para o canhoto ir até embaixo */
  table.np-wrap { width: 100%; height: 100%; border-collapse: collapse; margin: 0; table-layout: fixed; }
  table.np-wrap td { border: 0; padding: 0; vertical-align: top; }
  table.np-wrap td.np-stub { width: 36mm; padding: 8px 8px 6px 10px; background: ${c.soft}; font-size: 9.5px; line-height: 1.3; color: #1f2937; }
  td.np-stub > div { margin-bottom: 3px; }
  .np-stub-title { font-weight: bold; letter-spacing: 1.5px; color: ${c.main}; font-size: 10px; }
  .np-stub-store { font-weight: bold; font-size: 10.5px; }
  .np-stub-value { color: ${c.main}; font-size: 12px; }
  .np-stub-paid { margin-top: 6px; }
  .np-stub-sign { border-top: 1px solid #6b7280; margin-top: 12px; padding-top: 2px; text-align: center; color: #6b7280; }
  td.np-cut { width: 12px; border-left: 1.5px dashed #9ca3af; position: relative; }
  td.np-cut span { position: absolute; top: 4px; left: -8px; font-size: 13px; color: #6b7280; background: #fff; line-height: 1; }
  table.np-wrap td.np-main { position: relative; padding: 10px 12px 8px 8px; overflow: hidden; }
  td.np-main .np-head { gap: 10px; }
  td.np-main .np-value { white-space: nowrap; }
  td.np-main .blank { max-width: 100%; }
  td.np-main p { margin: 0 0 5px; line-height: 1.42; }
  td.np-main .np-head { padding-bottom: 4px; margin-bottom: 6px; }
  td.np-main .np-emit { line-height: 1.5; }
  td.np-main .np-foot { margin-top: 4px; }
  td.np-main .np-sign div { margin-top: 26px; }
  td.np-main .np-aval { padding-top: 4px; }
  td.np-main .np-aval .np-sign div { margin-top: 18px; }
  /* Nome da loja bem clarinho no fundo da nota */
  .np-wm { position: absolute; left: 0; right: 0; top: 42%; text-align: center; transform: rotate(-12deg); font-size: 42px; font-weight: bold;
    letter-spacing: 3px; color: ${c.main}; opacity: 0.06; white-space: nowrap; pointer-events: none; z-index: 0; text-transform: uppercase; }
  td.np-main > *:not(.np-wm) { position: relative; z-index: 1; }
  /* Capa do carnê: mesmo tamanho de uma promissória */
  .np-cover table { margin: 0; }
  .np-cover td { border: 0; padding: 0; vertical-align: top; }
  table.cv-wrap { width: 100%; height: 100%; border-collapse: collapse; table-layout: fixed; }
  table.cv-wrap td.cv-band { width: 46mm; background: ${c.main}; color: #fff; padding: 10px 12px; position: relative; }
  .cv-logo { background: #fff; border-radius: 5px; padding: 2px; display: inline-block; margin-bottom: 7px; }
  .cv-logo img { width: 140px; height: 52px; object-fit: cover; object-position: center; border-radius: 4px; display: block; }
  .cv-store { font-size: 15px; font-weight: bold; line-height: 1.15; margin-bottom: 12px; }
  .cv-big { font-size: 26px; font-weight: bold; letter-spacing: 3px; line-height: 1; }
  .cv-big2 { font-size: 11px; letter-spacing: 1px; opacity: .9; margin-bottom: 7px; }
  .cv-info { border-top: 1px solid rgba(255,255,255,.45); padding-top: 4px; font-size: 10.5px; line-height: 1.25; }
  .cv-info span { display: block; font-size: 8.5px; letter-spacing: .8px; text-transform: uppercase; opacity: .8; margin-top: 4px; }
  .cv-info b { display: block; font-size: 10.5px; }
  table.cv-wrap td.cv-body { position: relative; padding: 9px 16px 8px; overflow: hidden; }
  td.cv-body > *:not(.np-wm) { position: relative; z-index: 1; }
  .cv-sec { font-size: 10px; font-weight: bold; letter-spacing: 1.2px; text-transform: uppercase; color: ${c.main}; border-bottom: 1.5px solid ${c.main}; padding-bottom: 2px; margin: 0 0 2px; }
  table.cv-grid { width: 100%; table-layout: fixed; margin-bottom: 5px; }
  table.cv-grid td.cv-f { padding: 2px 8px 2px 0; border-bottom: 1px solid #e5e7eb; }
  td.cv-f span { display: block; font-size: 8.5px; letter-spacing: .6px; text-transform: uppercase; color: #6b7280; }
  td.cv-f div { font-size: 11.5px; color: #111827; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cv-obs { margin-top: 2px; background: ${c.soft}; border-radius: 6px; padding: 5px 10px 6px; }
  .cv-obs span { font-size: 8.5px; letter-spacing: .6px; text-transform: uppercase; color: #6b7280; }
  .cv-line { border-bottom: 1px solid #9ca3af; height: 15px; }`;
}

/** Duplicata de venda: uma por parcela a prazo (promissórias) ou uma só com o valor a receber */
function duplicataBody(doc: SaleDocuments) {
  const s = doc.dealership, c = doc.customer, v = doc.vehicle;
  const laterTotal = doc.payments.filter((p) => !RECEIVED_NOW.includes(p.method) && p.method !== "promissory").reduce((a, p) => a + p.amount, 0);
  const items = doc.promissoryNotes.length
    ? doc.promissoryNotes.map((n) => ({ ref: `${doc.contractNumber}-${n.number}/${n.total}`, amount: n.amount, due: shortDate(n.dueDate) }))
    : [{ ref: doc.contractNumber, amount: laterTotal || doc.price, due: laterTotal ? "" : shortDate(doc.soldAt) }];
  return items.map((it, i) => `
  <div style="border:1.5px solid #222;padding:12px 14px;margin-bottom:14px;page-break-inside:avoid;${i && i % 2 === 0 ? "page-break-before:always;" : ""}">
    ${i === 0 ? logo(s) : ""}
    <h1>DUPLICATA</h1>
    <table>
      <tr><th>Emitente</th><td colspan="3">${esc(s.name)} – CNPJ ${fill(formatDoc(s.cnpj), 140)}<br>${fill(storeAddress(s), 300)}</td></tr>
      <tr><th style="width:18%">Data de emissão</th><td>${shortDate(doc.soldAt)}</td><th style="width:18%">Nº da duplicata</th><td>${esc(it.ref)}</td></tr>
      <tr><th>Valor</th><td><b>${brl(it.amount)}</b></td><th>Vencimento</th><td>${fill(it.due, 100)}</td></tr>
      <tr><th>Valor por extenso</th><td colspan="3">${esc(moneyInWords(it.amount).toUpperCase())}</td></tr>
      <tr><th>Sacado</th><td colspan="3">${esc(c.name)} – ${docLabel(c.document)} ${fill(formatDoc(c.document), 130)}<br>${fill(c.address, 300)}</td></tr>
      <tr><th>Praça de pagamento</th><td colspan="3">${fill(cityState(s), 140)}</td></tr>
      <tr><th>Referente a</th><td colspan="3">Venda do(a) ${vehicleKind(v.type)} ${esc(`${v.brand} ${modelName(v)}`)}, placa ${fill(formatPlate(v.plate), 90)} – contrato nº ${esc(doc.contractNumber)}</td></tr>
    </table>
    <p>Reconheço(emos) a exatidão desta DUPLICATA DE VENDA MERCANTIL na importância acima, que pagarei(emos) a ${esc(s.name)}, ou à sua ordem, na praça e no vencimento indicados.</p>
    <table class="signs" style="margin-top:26px"><tr><td class="sign-cell" style="width:40%"><div class="sign-line">Data do aceite: ____/____/______</div></td><td style="width:8%"></td><td class="sign-cell"><div class="sign-line">${esc(c.name)}<br><span class="muted">SACADO – ACEITE</span></div></td></tr></table>
  </div>`).join("");
}

// ---------------- Demais impressos ----------------

/** model: força o modelo de moto ou de carro; sem ele, segue o tipo do veículo da venda */
function warrantyBody(doc: SaleDocuments, copy = false, model?: "moto" | "carro"): [string, string] {
  const s = doc.dealership, c = doc.customer, v = doc.vehicle;
  const days = doc.warrantyDays ?? 0;
  const period = days === 90 ? "três meses" : days ? `${days} (${integerWords(days)}) dias` : blank(80);
  const daysText = days ? `${integerWords(days)} (${days}) dias` : `${blank(80)} dias`;
  const isMoto = model ? model === "moto" : v.type === "moto";
  const cl: string[] = isMoto ? [
    `A empresa ${esc(s.name)} assegura ao cliente acima identificado uma garantia de ${daysText} contados a partir da data DA COMPRA ou emissão deste documento.`,
    `Essa garantia cobre somente ${doc.warrantyCoverage ? esc(doc.warrantyCoverage) : "caixa de marcha, pistão, segmento, embreagem, biela, corrente de comando, vazamentos, campana, regulagem de válvula como um todo"}.`,
    `Para que a garantia tenha validade o cliente terá a obrigação de realizar todas as trocas de óleo na empresa ${esc(s.name)} a cada um mil (1.000) quilômetros rodados a contar da quilometragem de saída da moto. Sendo o óleo pago pelo cliente em todas as trocas. Somente será aceito a periodicidade do óleo, com o carimbo no verso do contrato. Obs: Se o cliente não realizar todas as trocas de óleo necessárias no período de ${period} ou ultrapassar o limite informado nesse documento, a garantia não terá mais valor devido ao não cumprimento por parte do cliente. Obs: A empresa não abre aos domingos, sendo necessária a troca nos dias em que a empresa está aberta.`,
    `A garantia da motocicleta adquirida na empresa ${esc(s.name)} não cobrirá defeitos fora dito e acordado na segunda cláusula deste documento, sendo assim, estão isentos da garantia: parte elétrica como um todo, bateria, cabos em geral, pneus, câmaras de ar, lâmpadas, vela, ignição, trava de ignição, aros, raios, bengalas, retentores, escapamento, estator do magneto que fica na carcaça lateral do motor, ou qualquer outra peça que venha a dar defeito após a saída da motocicleta da empresa.`,
    "O vendedor terá a obrigação de realizar todos os testes possíveis no veículo, estando na presença do cliente.",
    "Essa garantia ficará automaticamente cancelada caso seja constatado que as peças previstas na garantia sofreram reparos por pessoas não autorizadas, recebeu maus tratos ou sofreu danos decorrentes de acidentes, quedas, variações imprevistas decorrentes por má utilização da motocicleta por parte do cliente.",
    "O CDC – Código de Defesa do Consumidor estabelece que, ao veículo apresentar defeito, o consumidor terá um prazo de até noventa dias contando a data de saída da moto para reclamar o ocorrido. A empresa tem o prazo de resolver o problema em até trinta dias. Esse direito está assegurado no artigo 18 do CDC.",
    "O cliente entende e aceita que, em casos de defeitos que impeçam a moto de funcionar perfeitamente, a empresa não se compromete com reboque, ou emprestar uma moto reserva para o cliente.",
    `O cliente entende e aceita que, durante os ${period} da garantia não é permitido a troca dos manetes originais por esportivas, tendo em vista que prejudica a embreagem da moto acarretando em problemas na caixa de marcha e também é proibida a retirada do filtro de ar ou a troca por um esportivo, que acarreta em problemas para o motor, caso seja detectado que um desses dois itens sofreram alterações, automaticamente a garantia é cancelada.`,
    "O cliente fica ciente que em caso de instalação de: suporte com carregador de bateria, lâmpadas de led, xenon ou qualquer lâmpada que não seja o modelo original, corta corrente ou rastreador, o cliente não terá acesso a nenhum tipo de garantia que se enquadre em elétrica. Sem exceções.",
    "O cliente concorda que, a moto está em pleno funcionamento, assim como a PLACA e o LACRE está em perfeito estado, isentando o vendedor de qualquer responsabilidade.",
    "O cliente está ciente das cláusulas deste contrato, se comprometendo a cumprir, assim como aceitar as consequências do não cumprimento deste.",
  ] : [
    // Modelo de carro da loja (motor e caixa, troca de óleo a cada 5.000 km)
    `A empresa ${esc(s.name)} assegura ao cliente acima identificado uma garantia de ${daysText} contados a partir da data DA COMPRA ou emissão deste documento.`,
    `Essa garantia cobre somente ${doc.warrantyCoverage ? esc(doc.warrantyCoverage) : "motor e caixa de marcha"}.`,
    `Para que a garantia tenha validade o cliente terá a obrigação de realizar todas as trocas de óleo na empresa ${esc(s.name)} a cada cinco mil (5.000) quilômetros rodados a contar da quilometragem de saída do veículo. Sendo o óleo pago pelo cliente em todas as trocas. Somente será aceito a periodicidade do óleo, com o carimbo no verso do contrato. Obs: Se o cliente não realizar todas as trocas de óleo necessárias no período de ${period} ou ultrapassar o limite informado nesse documento, a garantia não terá mais valor devido ao não cumprimento por parte do cliente. Obs: A empresa não abre aos domingos, sendo necessária a troca nos dias em que a empresa está aberta.`,
    `A garantia do veículo adquirido na empresa ${esc(s.name)} não cobrirá defeitos fora dito e acordado na segunda cláusula deste documento, sendo assim, estão isentos da garantia das peças que se desgastam naturalmente, tais quais como pastilhas de freio, pneus, estofamentos, borrachas, amortecedores, além de itens de suspensão, bem como os itens que devem ser substituídos regularmente, como filtros, correias e fluidos. Também não estão incluídos na garantia, defeitos oriundos da parte elétrica do automóvel.`,
    "O vendedor terá a obrigação de realizar todos os testes possíveis no veículo, estando na presença do cliente.",
    "Essa garantia ficará automaticamente cancelada caso seja constatado que as peças previstas na garantia sofreram reparos por pessoas não autorizadas, recebeu maus tratos ou sofreu danos decorrentes de acidentes, variações imprevistas decorrentes por má utilização do veículo por parte do cliente.",
    "O CDC – Código de Defesa do Consumidor estabelece que, ao veículo apresentar defeito, o consumidor terá um prazo de até noventa dias contando a data de saída do veículo para reclamar o ocorrido. A empresa tem o prazo de resolver o problema em até trinta dias. Esse direito está assegurado no artigo 18 do CDC.",
    "O cliente entende e aceita que, em casos de defeitos que impeçam o veículo de funcionar perfeitamente, a empresa não se compromete com reboque, ou emprestar um veículo reserva para o cliente.",
    "O cliente fica ciente que em caso de instalação de: suporte com carregador de bateria, lâmpadas de led, xenon ou qualquer lâmpada que não seja o modelo original, corta corrente ou rastreador, o cliente não terá acesso a nenhum tipo de garantia que se enquadre em elétrica. Sem exceções.",
    "O cliente concorda que, o veículo está em pleno funcionamento, assim como a PLACA e o LACRE está em perfeito estado, isentando o vendedor de qualquer responsabilidade.",
    "O cliente está ciente das cláusulas deste contrato, se comprometendo a cumprir, assim como aceitar as consequências do não cumprimento deste.",
  ];
  const body = `<div class="ct">
  ${copy ? `<div class="copy">CÓPIA</div>` : ""}
  ${ctTop(doc)}
  <h1 class="center">CERTIFICADO DE GARANTIA${copy ? " (CÓPIA)" : ""}</h1>
  <p style="margin-top:6px">A empresa <b>${esc(s.name)}</b>, pessoa jurídica de direito privado, inscrita no CNPJ ${fill(formatDoc(s.cnpj), 150)}, com sede em ${fill(cityState(s), 120)}, na ${fill(s.street, 180)}, nº ${fill(s.number, 50)} bairro ${fill(s.district, 120)}. certifica que o veículo abaixo descrito está coberto com as normas e condições abaixo especificadas.</p>
  <p class="plate-line"><b>Placa:</b> ${fill(formatPlate(v.plate), 90)} ; <b>Renavam:</b> ${fill(v.renavam, 110)} ; <b>Chassi:</b> ${fill(v.chassis, 150)}</p>
  <div class="clause terms">${cl.map((t, i) => `<p><b>Cláusula ${i + 1}ª:</b> ${t}</p>`).join("")}</div>
  <p style="margin-top:8px"><b>KILOMETRAGEM DE SAÍDA : ${v.km ? `${v.km} KM` : `${blank(80)} KM`}</b></p>
  <div class="closing">
  <p class="when" style="text-align:right">${dayLine(doc.soldAt)}</p>
  ${signs([`<b>${esc(s.name)}</b>`, ""], [`<b>${esc(c.name)}</b>`, ""])}
  <div class="end"></div>
  </div>
  </div>`;
  return [body, contractCss(s)];
}

const CHECKLIST_LEFT = [
  "Carenagem", "Parabrisa", "Retrovisor Esquerdo", "Retrovisor Direito", "Protetor Motor", "Protetor Carter", "Faróis", "Farol Auxiliar",
  "Lanternas D", "Lanternas T", "Pisca Frente/Esquerdo", "Pisca Frente/Direito", "Pisca Trás/Esquerdo", "Pisca Trás/Direito", "Pisca Alerta",
  "Luz Baixa", "Luz Alta", "Luz de Freio", "Luz de Ré", "Luzes Auxiliares",
];
const CHECKLIST_RIGHT = [
  "Painel", "Macaco", "Triângulo", "Estepe", "Chave de Roda", "Ferramentas", "Extintor", "Câmbio", "Motor", "Diferencial", "Turbina",
  "Bomba Injetora", "Bomba D'água", "Freios", "Bateria", "Radiador", "Pneu Dianteiro", "Pneu Traseiro", "Bagageiro",
];
const CK_COLS = ["OK", "RD", "AD", "DD", "QD", "FT"];
// Checklist de saída - carro (modelo da loja)
const CHECKLIST_CAR_LEFT = [
  "Pára-choque Dianteiro", "Pára-choque Traseiro", "Pára-lama Diant. Direito", "Pára-lama Diant. Esquerdo", "Pára-lama Tras. Direito",
  "Pára-lama Tras. Esquerdo", "Carroceria", "Porta Dianteira Esquerda", "Porta Traseira Esquerda", "Porta Dianteira Direita",
  "Porta Traseira Direita", "Rádio e Antena", "CD/T. Fitas", "Retrovisores", "Estepe", "Triângulo", "Tampa Porta mala", "Buzina",
  "Polimento", "Chave Reserva",
];
const CHECKLIST_CAR_RIGHT = [
  "Pára-brisa", "Lateral Direita", "Lateral Esquerda", "Tapetes", "Tranca / Alarme", "Bancos", "Teto", "Faróis", "Calotas",
  "Rodas / Pneus", "Acendedor", "Vidros", "Ar condicionado", "Macaco / Chave de rodas", "Extintor", "Capô (Abre e Fecha)", "Manual",
  "Bateria", "Parte Elétrica", "Manual do proprietário",
];

function checklistBody(doc: SaleDocuments, kind: "moto" | "carro"): [string, string] {
  const LEFT = kind === "carro" ? CHECKLIST_CAR_LEFT : CHECKLIST_LEFT, RIGHT = kind === "carro" ? CHECKLIST_CAR_RIGHT : CHECKLIST_RIGHT;
  const s = doc.dealership, c = doc.customer, v = doc.vehicle;
  const hour = timeOf(doc.createdAt);
  const cells = (name?: string) => `<td class="ck-item">${name ? esc(name) : ""}</td>${CK_COLS.map(() => `<td class="ck-box"></td>`).join("")}`;
  const rows = Array.from({ length: Math.max(LEFT.length, RIGHT.length) }, (_, i) =>
    `<tr>${cells(LEFT[i])}<td class="ck-gap"></td>${cells(RIGHT[i])}</tr>`).join("");
  const head = `<th class="ck-item"></th>${CK_COLS.map((x) => `<th class="ck-box">${x}</th>`).join("")}`;
  const body = `<div class="ct">
  ${ctTop(doc)}
  <h1 class="center">${kind === "carro" ? "CHECKLIST de Saída" : "Checklist saída"}</h1>
  <p class="intro">Certificamos que o veículo abaixo descrito está coberto com garantia de acordo com as normas e condições especificadas neste certificado.</p>
  <table class="ck-info"><tr><th>Nome</th><th>CPF</th><th>Nível de Combustível (circular)</th></tr>
    <tr><td>${esc(c.name)}</td><td>${fill(formatDoc(c.document), 110)}</td><td>1/8 - 1/4 - 3/8 - 1/2 - 5/8 - 3/4 - 7/8 - Cheio</td></tr></table>
  <table class="ck-info"><tr><th>Marca</th><th>Modelo</th><th>Placa</th><th>Ano/Modelo</th><th>Cor</th><th>Combustível</th><th>Quilometragem</th></tr>
    <tr><td>${esc(v.brand.toUpperCase())}</td><td>${esc(modelName(v).toUpperCase())}</td><td>${fill(formatPlate(v.plate), 70)}</td><td>${yearFabMod(v)}</td><td>${fill(v.color?.toUpperCase(), 60)}</td><td>${fill(fuelName(v.fuel), 60)}</td><td>${v.km ? v.km : blank(60)}</td></tr></table>
  <table class="ck"><tr>${head}<td class="ck-gap"></td>${head}</tr>${rows}</table>
  <p style="margin-top:6px"><b>Retoque pintura</b> &nbsp; [____] Pequena &nbsp;&nbsp; [____] Média &nbsp;&nbsp; [____] Grande</p>
  <p class="muted">Legenda: OK = Estado adequado - RD = Riscado - AD = Amassado - DD = Danificado - QD = Quebrado - FT = Falta</p>
  <p>Estou ciente dos itens observados na pintura e acessórios, ficando desta forma a ${esc(s.name)}, isenta de qualquer perda dos itens não constantes nesta relação ou já existentes no veículo, não cabendo qualquer reclamação posterior.</p>
  <p><b>Acessórios:</b> ${blank(560)}</p>
  <div class="closing">
  <p class="center" style="margin-top:8px">Por estar de acordo, assino a presente em duas vias.<br>${s.city ? `${esc(s.city)}${s.state ? ` - ${esc(s.state)}` : ""}, ` : ""}${dayLine(doc.soldAt).replace(/\.$/, "")}${hour ? ` - ${esc(hour)}` : ""}</p>
  ${signs([`<b>${esc(c.name)}</b>`, c.document ? esc(formatDoc(c.document)) : ""], [`<b>${esc(s.name)}</b>`, s.cnpj ? esc(formatDoc(s.cnpj)) : ""])}
  <div class="end"></div>
  </div>
  </div>`;
  return [body, contractCss(s) + `
  .ct table.ck-info { margin: 0 0 6px; }
  .ct table.ck-info th, .ct table.ck-info td { border: 1px solid #d1d5db; padding: 3px 6px; font-size: 10.5px; text-align: center; }
  .ct table.ck-info th { background: #f9fafb; color: #4b5563; }
  .ct table.ck td, .ct table.ck th { border: 1px solid #d1d5db; padding: 2px 4px; font-size: 10px; height: 16px; }
  .ct table.ck th { background: #f9fafb; color: #4b5563; text-align: center; }
  .ct table.ck td.ck-item { width: 22%; }
  .ct table.ck .ck-box { width: 3.4%; text-align: center; }
  .ct table.ck td.ck-gap { border: 0; width: 2%; }`];
}

function revisionBody(doc: SaleDocuments) {
  const s = doc.dealership, c = doc.customer, v = doc.vehicle;
  const items = v.type === "moto"
    ? ["Troca de óleo do motor", "Filtro de ar", "Vela de ignição", "Regulagem e lubrificação da corrente", "Regulagem dos freios", "Calibragem dos pneus", "Regulagem da embreagem", "Fluido de freio", "Carga da bateria", "Parte elétrica", "Aperto geral de parafusos", "Lavagem"]
    : ["Troca de óleo do motor", "Filtro de óleo", "Filtro de ar", "Filtro de combustível", "Filtro do ar-condicionado", "Velas de ignição", "Fluido de freio", "Pastilhas e discos de freio", "Líquido de arrefecimento", "Correias", "Alinhamento e balanceamento", "Calibragem dos pneus e estepe", "Carga da bateria", "Parte elétrica", "Higienização e lavagem"];
  return `
  ${head(doc, "REVISÃO DE ENTREGA")}
  ${vehicleTable(v)}
  <table>
    <tr><th>Serviço</th><th style="width:10%" class="center">Feito</th><th style="width:14%" class="center">Não se aplica</th><th style="width:30%">Observação</th></tr>
    ${items.map((t) => `<tr><td>${esc(t)}</td><td class="center">${box()}</td><td class="center">${box()}</td><td></td></tr>`).join("")}
  </table>
  <p>Km da revisão: ${v.km ? v.km.toLocaleString("pt-BR") : blank(80)} &nbsp; Próxima revisão em: ${blank(80)} km ou ${blank(30)}/${blank(30)}/${blank(50)}</p>
  <p>Responsável pela revisão: ${blank(260)}</p>
  ${placeDate(doc)}
  ${signs([esc(s.name), "LOJA – RESPONSÁVEL"], buyerSign(c, "COMPRADOR(A) – CIENTE"))}`;
}

function deliveryProtocolBody(doc: SaleDocuments) {
  const s = doc.dealership, c = doc.customer, v = doc.vehicle;
  const ck = doc.checklist ?? {};
  const items: [string, boolean | undefined][] = [
    ["Veículo", true],
    ["Chave principal", true],
    ["Chave reserva", ck.keys?.done ?? (v.hasSpareKey ?? undefined)],
    ["Manual do proprietário", ck.manual?.done ?? (v.hasManual ?? undefined)],
    ["CRLV (documento do veículo)", ck.documents?.done],
    ["ATPV-e (autorização de transferência) assinado", ck.atpv?.done],
    ["Contrato de compra e venda", true],
    ["Nota fiscal de venda", undefined],
    ...(doc.warrantyDays ? [["Certificado de garantia", true] as [string, boolean]] : []),
    ...(doc.promissoryNotes.length ? [["Via do carnê / promissórias", undefined] as [string, undefined]] : []),
  ];
  return `
  ${head(doc, "PROTOCOLO DE ENTREGA DE VEÍCULO E DOCUMENTOS")}
  <p>Eu, <b>${esc(c.name)}</b>${c.document ? `, ${docLabel(c.document)} ${esc(formatDoc(c.document))}` : ""}, declaro que recebi de <b>${esc(s.name)}</b> o(a) ${vehicleKind(v.type)} ${vehicleLine(v)}, e os itens marcados abaixo:</p>
  <table>
    <tr><th>Item entregue</th><th style="width:12%" class="center">Recebido</th></tr>
    ${items.map(([t, d]) => `<tr><td>${esc(t)}</td><td class="center">${box(d)}</td></tr>`).join("")}
  </table>
  <table>
    <tr><th style="width:30%">Data e hora da entrega</th><td>${blank(30)}/${blank(30)}/${blank(50)} às ${blank(30)}:${blank(30)}</td></tr>
    <tr><th>Quilometragem na entrega</th><td>${v.km ? `${v.km.toLocaleString("pt-BR")} km` : blank(120) + " km"}</td></tr>
  </table>
  <p>Declaro que examinei o veículo, que ele está de acordo com o que me foi apresentado e que recebi os documentos listados.</p>
  <p>Observações: ${blank(560)}</p>
  <p style="margin-top:18px">${fill(s.city, 120)}, ${blank(160)}.</p>
  ${signs(buyerSign(c, "COMPRADOR(A) – RECEBI"), [esc(s.name), "LOJA – ENTREGUEI"])}`;
}

/** " (avaliação R$ 7.000,00, descontados Multas R$ 1.000,00)" quando o veículo da troca tinha débitos */
function tradeDebtsText(t: SaleDocuments["tradeIns"][number]) {
  if (!t.debts?.length) return "";
  const list = t.debts.map((d) => `${esc(d.label)}${d.description ? ` (${esc(d.description)})` : ""} ${brl(d.amount)}`).join(", ");
  return ` (avaliação ${brl(t.evaluation ?? t.value)}, descontados ${list})`;
}

function receiptBody(doc: SaleDocuments, noWarranty = false): [string, string] {
  const s = doc.dealership, c = doc.customer, v = doc.vehicle;
  const hour = timeOf(doc.createdAt);
  const garantia = noWarranty
    ? `<p>O veículo objeto deste recibo é vendido na modalidade REPASSE, no estado em que se encontra, SEM GARANTIA da VENDEDORA. O COMPRADOR declara que vistoriou o veículo, que o adquire ciente e de acordo com o seu estado de conservação e funcionamento, e que concorda integralmente com a não garantia.</p>`
    : `<p>Para os veículos usados a VENDEDORA fornece a garantia pelo tempo exigido por lei, e somente para os componente motor e caixa de câmbio, contudo, a mesma estará automaticamente cancelada, no caso de mau uso do veículo em questão, em caso deste último ter suas características originais (as quais são especificadas pelo fabricante do manual do veículo), alteradas, bem como, quando o mesmo for utilizado fora dos padrões e ou limites de carga e/ou de rotação especificados pelo fabricantes ou ainda, se for utilizado em competições de qualquer espécie ou natureza, além do que, se tiver sua manutenção negligenciada. Todo e qualquer serviço e ou conserto coberto por esta garantia deverá ser executado por assistência técnica ou oficina mecânica indicada por esta VENDEDORA e somente após orçamento aprovado pela VENDEDORA; Para os veículos novos, isto é, 0KM, a garantia é a de fábrica; Ficam de fora da presente garantia, os componentes eletro-eletrônicos e do sistema de arrefecimento do veículo, como por exemplo: sensores, módulos em geral, centrais, mangueiras, bomba d’água, fiações, etc. Do mesmo modo, também não são cobertos eventuais vazamentos de óleo advindos de falhas ou danos em juntas, vedações ou retentores, bem como quebras de correntes da falta de lubrificantes ou por uso indevido do veículo, bem como eventuais danos gerados pelo superaquecimento do motor, seja por falha da bomba d’água, falta de refrigeração ou ainda em decorrência da alteração do tipo de combustível utilizado pelo veículo, além do que, utilização de combustível adulterado. Estão fora da presente garantia, itens de desgaste natural e vida úteis pré-determinados, tais como: discos e platô de embreagem, discos, tambores, pastilhas e lonas de freio, cabos de vela, correias em geral, bateria, amortecedores e molas, entre outros, incluindo-se ainda os itens considerados de manutenção normal, como limpeza de bicos injetores, fluídos e óleos em geral. A garantia das peças eventualmente substituídas na vigência deste, finda-se com o término do mesmo. Todo e qualquer custo não relacionado diretamente com a garantia do veículo, tais como despesas com taxi, guincho, alimentação, hospedagem, etc, não é de responsabilidade da VENDEDORA;</p>`;
  const body = `<div class="ct">
  ${ctTop(doc)}
  <h1 class="center">RECIBO DE VENDA${noWarranty ? " – SEM GARANTIA" : ""}</h1>
  <p style="margin-top:6px"><b>${esc(s.name)}</b>, inscrita no CNPJ nº ${fill(formatDoc(s.cnpj), 150)}, com sede em ${fill(cityState(s), 120)}, na rua ${fill(s.street, 180)}, nº ${fill(s.number, 50)}, bairro ${fill(s.district, 120)}, CEP ${fill(formatZip(s.zip), 80)}, doravante denominada VENDEDORA, declara a quem possa interessar, para que surta os efeitos de lei, que recebemos de: <b>${esc(c.name)}</b>, RG/IE nº ${fill(c.rg, 110)} e inscrito no CPF/CNPJ sob o nº. ${fill(formatDoc(c.document), 130)}, com endereço em ${fill(c.address, 260)}, Telefone Celular: ${fill(formatPhone(c.phone), 110)}, doravante denominado COMPRADOR, a importância de <b>${num2(doc.price)}</b> (${moneyInWords(doc.price)}), para pagamento do veículo a seguir especificado:</p>
  ${ctSec("", "OBJETO:", ctObjectGrid(doc), false)}
  ${ctSec("CLÁUSULA SEGUNDA -", "DO PREÇO E FORMA DE PAGAMENTO", ctPayment(doc), false)}
  ${ctSec("", "DOCUMENTAÇÃO", `<p>Dados da transferencia: ${fill(doc.transferInfo, 200)}</p>`, false)}
  ${ctSec("", "OBSERVAÇÃO:", ctNotes(doc), false)}
  ${ctSec("", noWarranty ? "DA NÃO GARANTIA:" : "DA GARANTIA:", garantia)}
  ${ctSec("", "TERMO DE RESPONSABILIDADE:", `<p>A partir desta data ${shortDate(doc.soldAt)}${hour ? ` e ${esc(hour)} hora` : ""}, o COMPRADOR responsabiliza-se por quaisquer danos materiais, morais ou criminais decorrentes da utilização do veiculo ora adquirido, inclusive multas, sejam elas de âmbito Municipal, Estadual ou Federal, bem como, declara ainda:</p>
    <p>- ter vistoriado e avaliado o estado em que se encontra o veículo ora negociado, estando o mesmo em perfeitas condições de funcionamento e conservação;<br>- concordar que a transferência do bem objeto deste só se dará após a total quitação;</p>`)}
  ${ctSec("", "SITUAÇÃO DE REGULARIDADE", `<p>- valor aproximado dos tributos: ${blank(160)}<br>- furto: ${blank(160)}<br>- multas e taxas anuais em aberto: ${blank(160)}<br>- alienação fiduciaria: ${blank(160)}<br>- outros registros impeditivos a circulação do veículo: ${blank(160)}</p>`)}
  ${ctSec("", "DO FORO:", `<p>Para dirimir quaisquer dúvidas decorrentes do presente, as partes estabelecem desde já, com exclusividade, o foro da Comarca da sede da VENDEDORA, por mais privilegiado que outro possa ser. O COMPRADOR, de livre e espontânea vontade, RENUNCIA ao foro previsto no artigo 101, I do Código de Defesa do Consumidor. Por fim, a VENDEDORA declara que o veículo ora negociado está livre e desembaraçado de quaisquer ônus, declarando-me responsável pela origem do mesmo, bem como respondendo civil e ou criminalmente.</p>
    <p>E, para que produza seus legais efeitos, firmo o presente termo, na presença de 2 (duas) testemunhas.</p>`)}
  <div class="closing">
  <p class="when">${s.city ? `${esc(s.city)}, ` : ""}${dayLine(doc.soldAt)}</p>
  ${signs([`<b>${esc(c.name)}</b>`, c.document ? esc(formatDoc(c.document)) : ""], [`<b>${esc(s.name)}</b>`, s.cnpj ? esc(formatDoc(s.cnpj)) : ""], witness(1), witness(2))}
  <div class="end"></div>
  </div>
  </div>`;
  return [body, contractCss(s)];
}

function financedOutsideBody(doc: SaleDocuments) {
  const s = doc.dealership, c = doc.customer, v = doc.vehicle;
  const fin = doc.payments.find((p) => p.method === "financing" || p.method === "consortium");
  return `
  ${head(doc, "DECLARAÇÃO DE VEÍCULO FINANCIADO FORA DA LOJA")}
  <p>Eu, ${buyerParty(c)}, declaro para os devidos fins que o pagamento de ${fin ? `<b>${brl(fin.amount)}</b> (${moneyInWords(fin.amount)})` : `R$ ${blank(120)}`} referente à compra do(a) ${vehicleKind(v.type)} ${vehicleLine(v)}, junto a ${sellerParty(s)}, foi ${fin?.method === "consortium" ? "feito por carta de consórcio" : "financiado"} por minha conta e iniciativa diretamente com ${fill(fin?.bank, 200)}, sem intermediação da loja.</p>
  <p>Declaro estar ciente de que a loja não faz parte do contrato de financiamento, não responde por suas taxas, juros, parcelas, seguros e tarifas, nem pela aprovação ou recusa do crédito, e que a liberação do veículo ou a quitação da venda depende do pagamento integral do valor pela instituição financeira.</p>
  <p>Declaro também que as informações que prestei à instituição financeira são verdadeiras e de minha inteira responsabilidade.</p>
  ${placeDate(doc)}
  ${signs(buyerSign(c, "DECLARANTE"), storeSign(s, "LOJA – CIENTE"))}`;
}

function distratoBody(doc: SaleDocuments) {
  const s = doc.dealership, c = doc.customer, v = doc.vehicle;
  const refund = doc.refundAmount ?? 0;
  return `
  ${logo(s)}
  <h1>DISTRATO DE COMPRA E VENDA</h1>
  <p class="center muted">Referente ao contrato nº ${esc(doc.contractNumber)}, de ${shortDate(doc.soldAt)}</p>
  <p><b>DISTRATANTE VENDEDORA:</b> ${sellerParty(s)}.</p>
  <p><b>DISTRATANTE COMPRADOR(A):</b> ${buyerParty(c)}.</p>
  <p>As partes resolvem, de comum acordo, desfazer o contrato de compra e venda do(a) ${vehicleKind(v.type)} ${vehicleLine(v)}, firmado em ${shortDate(doc.soldAt)} pelo valor de ${brl(doc.price)}, nas condições abaixo:</p>
  <h2>1ª CLÁUSULA – DO MOTIVO</h2>
  <p>${fill(doc.cancelReason, 480)}</p>
  <h2>2ª CLÁUSULA – DA DEVOLUÇÃO DO VEÍCULO</h2>
  <p>O(A) COMPRADOR(A) devolve neste ato o veículo à VENDEDORA, com ${blank(90)} km, juntamente com chaves, documentos e acessórios recebidos, declarando que não há multas, débitos ou ocorrências em seu período de uso, pelos quais continua responsável até a data e hora deste distrato.</p>
  <h2>3ª CLÁUSULA – DOS VALORES</h2>
  <p>A VENDEDORA restituirá ao(à) COMPRADOR(A) o valor de ${refund ? `<b>${brl(refund)}</b> (${moneyInWords(refund)})` : `R$ ${blank(120)}`}, já descontados os valores previstos na cláusula de desistência do contrato original, no prazo de até 30 (trinta) dias a contar da devolução do veículo, por meio de ${blank(180)}.</p>
  <h2>4ª CLÁUSULA – DA QUITAÇÃO</h2>
  <p>Cumprido o disposto acima, as partes dão plena, geral e irrevogável quitação quanto ao contrato distratado, nada mais tendo a reclamar uma da outra a qualquer título.</p>
  <p style="margin-top:18px">${fill(s.city, 120)}, ${doc.canceledAt ? longDate(doc.canceledAt) : blank(200)}.</p>
  ${signs(storeSign(s, "VENDEDORA"), buyerSign(c), ["Testemunha 1", "Nome / CPF"], ["Testemunha 2", "Nome / CPF"])}`;
}

function envelopeBody(doc: SaleDocuments) {
  const s = doc.dealership, c = doc.customer, v = doc.vehicle;
  const docs = ["Contrato de compra e venda", "Recibo de venda", "Promissórias / duplicatas", "Certificado de garantia", "Checklist de saída", "Protocolo de entrega", "Procuração", "Termo de responsabilidade", "Requerimento de ATPV-e", "Cópia do CRLV", "Cópia do RG/CNH do comprador", "Comprovante de endereço do comprador", "Comprovantes de pagamento"];
  return `
  ${logo(s)}
  <div style="border:3px solid #111;padding:20px;margin-top:10px">
    <h1 style="font-size:24px">ENVELOPE DE SAÍDA</h1>
    <p class="center" style="font-size:16px">Contrato nº <b>${esc(doc.contractNumber)}</b> – ${shortDate(doc.soldAt)}</p>
    <table style="font-size:14px;margin-top:14px">
      <tr><th style="width:24%">Comprador</th><td style="font-size:14px"><b>${esc(c.name)}</b> – ${fill(formatDoc(c.document), 120)} – ${fill(formatPhone(c.phone), 100)}</td></tr>
      <tr><th>Veículo</th><td style="font-size:14px"><b>${esc(`${v.brand} ${modelName(v)}`)}</b> ${yearFabMod(v)} – ${esc(v.color ?? "")}</td></tr>
      <tr><th>Placa / Chassi</th><td style="font-size:14px">${fill(formatPlate(v.plate), 90)} / ${fill(v.chassis, 160)}</td></tr>
      <tr><th>Valor da venda</th><td style="font-size:14px">${brl(doc.price)}</td></tr>
      <tr><th>Vendedor</th><td style="font-size:14px">${esc(doc.seller)}</td></tr>
      <tr><th>Transferência</th><td style="font-size:14px">${fill(doc.transferInfo, 200)}</td></tr>
    </table>
    <h2>Documentos neste envelope</h2>
    <table>${Array.from({ length: Math.ceil(docs.length / 2) }, (_, i) => `<tr>${docs.slice(i * 2, i * 2 + 2).map((d) => `<td style="border:0">${box()}${esc(d)}</td>`).join("")}</tr>`).join("")}</table>
    <p>Conferido por: ${blank(240)} &nbsp; Data: ${blank(30)}/${blank(30)}/${blank(50)}</p>
  </div>`;
}

function powerOfAttorneyCommunicationBody(doc: SaleDocuments) {
  const s = doc.dealership, c = doc.customer, v = doc.vehicle;
  return `
  ${head(doc, "PROCURAÇÃO PARA COMUNICAÇÃO DE VENDA")}
  <p><b>OUTORGANTE:</b> ${sellerParty(s)}, proprietária do veículo abaixo, neste ato representada por ${blank(220)}.</p>
  <p><b>OUTORGADO(A):</b> ${blank(300)}, CPF ${blank(130)}, RG ${blank(110)}, com endereço em ${blank(300)}.</p>
  <p><b>PODERES:</b> para, junto ao DETRAN${s.state ? `-${esc(s.state)}` : ""} e demais órgãos de trânsito, efetuar a COMUNICAÇÃO DE VENDA do(a) ${vehicleKind(v.type)} ${vehicleLine(v)}, vendido em ${shortDate(doc.soldAt)} a <b>${esc(c.name)}</b>, ${docLabel(c.document)} ${fill(formatDoc(c.document), 130)}, podendo para isso assinar requerimentos, declarações e formulários, apresentar e retirar documentos, reconhecer firmas, pagar taxas e emolumentos, e praticar todos os demais atos necessários ao fiel cumprimento deste mandato.</p>
  <p>Validade: 90 (noventa) dias.</p>
  ${placeDate(doc)}
  ${signs(storeSign(s, "OUTORGANTE"))}`;
}

function powerOfAttorneySaleBody(doc: SaleDocuments) {
  const s = doc.dealership, c = doc.customer, v = doc.vehicle;
  return `
  ${head(doc, "PROCURAÇÃO")}
  <p><b>OUTORGANTE:</b> ${buyerParty(c)}.</p>
  <p><b>OUTORGADA:</b> ${sellerParty(s)}, por seus sócios, funcionários ou despachante por ela indicado.</p>
  <p><b>PODERES:</b> para, junto ao DETRAN${s.state ? `-${esc(s.state)}` : ""}, cartórios, CIRETRAN e demais órgãos de trânsito, tratar da TRANSFERÊNCIA DE PROPRIEDADE para o nome do(a) outorgante do(a) ${vehicleKind(v.type)} ${vehicleLine(v)}, adquirido em ${shortDate(doc.soldAt)}, podendo para isso assinar requerimentos e a ATPV-e, apresentar o veículo à vistoria, requerer emplacamento e placa Mercosul, solicitar a emissão do CRV/CRLV, pagar taxas, impostos e emolumentos, retirar documentos, reconhecer firmas e praticar todos os demais atos necessários ao fiel cumprimento deste mandato.</p>
  <p>Validade: 90 (noventa) dias.</p>
  ${placeDate(doc)}
  ${signs(buyerSign(c, "OUTORGANTE"))}`;
}

function receiptRequestAtpvBody(doc: SaleDocuments) {
  const s = doc.dealership, c = doc.customer, v = doc.vehicle;
  return `
  ${head(doc, "REQUERIMENTO DE GERAÇÃO DE ATPV-e – SAÍDA", `Autorização para Transferência de Propriedade de Veículo eletrônica`)}
  <p>Ao DEPARTAMENTO ESTADUAL DE TRÂNSITO${s.state ? ` – DETRAN-${esc(s.state)}` : ""}</p>
  <p>${sellerParty(s)}, proprietária do veículo abaixo, vem requerer a geração da ATPV-e (Autorização para Transferência de Propriedade de Veículo em meio eletrônico), em razão da venda a seguir:</p>
  <h2>Veículo</h2>
  ${vehicleTable(v)}
  <h2>Comprador</h2>
  <table>
    <tr><th style="width:24%">Nome</th><td colspan="3">${esc(c.name)}</td></tr>
    <tr><th>CPF/CNPJ</th><td>${fill(formatDoc(c.document), 130)}</td><th style="width:14%">RG/IE</th><td>${fill(c.rg, 110)}</td></tr>
    <tr><th>Endereço</th><td colspan="3">${fill(c.address, 320)}</td></tr>
    <tr><th>Telefone</th><td>${fill(formatPhone(c.phone), 110)}</td><th>E-mail</th><td>${fill(c.email, 150)}</td></tr>
  </table>
  <h2>Venda</h2>
  <table>
    <tr><th style="width:24%">Valor da venda</th><td>${brl(doc.price)} (${moneyInWords(doc.price)})</td></tr>
    <tr><th>Data da venda</th><td>${shortDate(doc.soldAt)}</td></tr>
    <tr><th>Hodômetro</th><td>${v.km ? `${v.km.toLocaleString("pt-BR")} km` : blank(100)}</td></tr>
  </table>
  <p>Declaro, sob as penas da lei, que as informações acima são verdadeiras.</p>
  ${placeDate(doc)}
  ${signs(storeSign(s, "VENDEDORA – REQUERENTE"), buyerSign(c, "COMPRADOR(A) – DE ACORDO"))}`;
}

function retentionOfTitleBody(doc: SaleDocuments) {
  const s = doc.dealership, c = doc.customer, v = doc.vehicle;
  const later = doc.payments.filter((p) => !RECEIVED_NOW.includes(p.method));
  const notes = doc.promissoryNotes;
  const balance = notes.length ? notes.reduce((a, n) => a + n.amount, 0) : later.reduce((a, p) => a + p.amount, 0);
  return `
  ${head(doc, "CONTRATO DE COMPRA E VENDA COM RESERVA DE DOMÍNIO")}
  <p><b>VENDEDORA:</b> ${sellerParty(s)}.</p>
  <p><b>COMPRADOR(A):</b> ${buyerParty(c)}.</p>
  <h2>1ª CLÁUSULA – DO OBJETO</h2>
  <p>O objeto deste contrato é o(a) ${vehicleKind(v.type)} ${vehicleLine(v)}, vendido pelo preço total de ${brl(doc.price)} (${moneyInWords(doc.price)}).</p>
  <h2>2ª CLÁUSULA – DO SALDO A PRAZO</h2>
  <p>O saldo de ${balance ? `<b>${brl(balance)}</b> (${moneyInWords(balance)})` : `R$ ${blank(120)}`} será pago ${notes.length ? `em ${notes.length} parcela(s), representadas por notas promissórias, com os seguintes vencimentos:` : "conforme o contrato de compra e venda."}</p>
  ${notes.length ? `<table><tr><th style="width:18%">Parcela</th><th>Vencimento</th><th style="width:30%">Valor</th></tr>${notes.map((n) => `<tr><td>${n.number}/${n.total}</td><td>${shortDate(n.dueDate)}</td><td>${brl(n.amount)}</td></tr>`).join("")}</table>` : ""}
  <h2>3ª CLÁUSULA – DA RESERVA DE DOMÍNIO</h2>
  <p>Nos termos dos arts. 521 a 528 do Código Civil, a VENDEDORA reserva para si a propriedade do veículo até que o preço esteja integralmente pago. O(A) COMPRADOR(A) recebe a posse do veículo nesta data e responde por ele como depositário, inclusive por multas, impostos, danos e riscos, a partir da entrega.</p>
  <h2>4ª CLÁUSULA – DO INADIMPLEMENTO</h2>
  <p>O atraso no pagamento sujeitará o(a) COMPRADOR(A) à multa de 2% (dois por cento) sobre a parcela e juros de mora de 1% (um por cento) ao mês. Constituído em mora, a VENDEDORA poderá cobrar as parcelas vencidas e vincendas ou recuperar a posse do veículo, na forma da lei.</p>
  <h2>5ª CLÁUSULA – DA TRANSFERÊNCIA</h2>
  <p>A transferência do veículo para o nome do(a) COMPRADOR(A) só será feita após a quitação integral do preço. O(A) COMPRADOR(A) não poderá vender, alugar ou dar o veículo em garantia antes da quitação.</p>
  ${placeDate(doc)}
  ${signs(storeSign(s, "VENDEDORA"), buyerSign(c), ["Testemunha 1", "Nome / CPF"], ["Testemunha 2", "Nome / CPF"])}`;
}

function exitRecordBody(doc: SaleDocuments) {
  const s = doc.dealership, c = doc.customer, v = doc.vehicle;
  return `
  ${head(doc, "REGISTRO DE SAÍDA DE VEÍCULO")}
  ${vehicleTable(v)}
  <table>
    <tr><th style="width:30%">Motivo da saída</th><td>Venda – contrato nº ${esc(doc.contractNumber)}</td></tr>
    <tr><th>Comprador</th><td>${esc(c.name)} – ${fill(formatDoc(c.document), 130)}</td></tr>
    <tr><th>Vendedor responsável</th><td>${esc(doc.seller)}</td></tr>
    <tr><th>Data e hora da saída</th><td>${blank(30)}/${blank(30)}/${blank(50)} às ${blank(30)}:${blank(30)}</td></tr>
    <tr><th>Km na saída</th><td>${v.km ? v.km.toLocaleString("pt-BR") : blank(100)}</td></tr>
    <tr><th>Combustível</th><td>${box()} Reserva &nbsp; ${box()} 1/4 &nbsp; ${box()} 1/2 &nbsp; ${box()} 3/4 &nbsp; ${box()} Cheio</td></tr>
    <tr><th>Retirado por</th><td>${blank(240)} &nbsp; Doc.: ${blank(120)}</td></tr>
    <tr><th>Saída autorizada por</th><td>${blank(240)}</td></tr>
  </table>
  <p>Observações: ${blank(560)}</p>
  ${signs(["Quem retirou", "Nome / documento"], [esc(s.name), "LOJA – AUTORIZOU"])}`;
}

function returnTermBody(doc: SaleDocuments) {
  const s = doc.dealership, c = doc.customer, v = doc.vehicle;
  return `
  ${head(doc, "TERMO DE DEVOLUÇÃO DE VEÍCULO")}
  <p>Eu, ${buyerParty(c)}, declaro que DEVOLVO nesta data a ${sellerParty(s)} o(a) ${vehicleKind(v.type)} ${vehicleLine(v)}, adquirido em ${shortDate(doc.soldAt)} pelo contrato acima.</p>
  <table>
    <tr><th style="width:30%">Data e hora da devolução</th><td>${blank(30)}/${blank(30)}/${blank(50)} às ${blank(30)}:${blank(30)}</td></tr>
    <tr><th>Km na devolução</th><td>${blank(120)}</td></tr>
    <tr><th>Motivo</th><td>${fill(doc.cancelReason, 360)}</td></tr>
    <tr><th>Itens devolvidos</th><td>${box()} Chave principal &nbsp; ${box()} Chave reserva &nbsp; ${box()} Manual &nbsp; ${box()} CRLV &nbsp; ${box()} ATPV-e</td></tr>
    <tr><th>Estado do veículo / avarias</th><td>${blank(360)}</td></tr>
  </table>
  <p>Declaro que continuo responsável por multas, débitos e ocorrências do período em que o veículo esteve comigo, até a data e hora desta devolução, e que estou ciente das condições de desistência previstas no contrato de compra e venda (5ª cláusula), inclusive quanto ao prazo de até 30 dias para o estorno do valor.</p>
  <p>Valor a ser restituído: ${doc.refundAmount ? `<b>${brl(doc.refundAmount)}</b> (${moneyInWords(doc.refundAmount)})` : `R$ ${blank(120)}`}</p>
  ${placeDate(doc)}
  ${signs(buyerSign(c, "DEVOLVI"), storeSign(s, "LOJA – RECEBI"))}`;
}

function responsibilityTermBody(doc: SaleDocuments) {
  const s = doc.dealership, c = doc.customer, v = doc.vehicle;
  const hour = timeOf(doc.createdAt);
  return `
  ${head(doc, "TERMO DE RESPONSABILIDADE – SAÍDA DE VEÍCULO")}
  <p>Eu, ${buyerParty(c)}, declaro que nesta data, ${shortDate(doc.soldAt)}, às ${fill(hour, 80)}, recebi de ${sellerParty(s)} o(a) ${vehicleKind(v.type)} ${vehicleLine(v)}, com ${v.km ? `${v.km.toLocaleString("pt-BR")} km` : blank(80) + " km"}.</p>
  <p>A partir desta data e hora, assumo integral responsabilidade civil e criminal pelo uso do veículo, por quaisquer danos causados a mim ou a terceiros, e por todas as multas, pontuações na CNH, impostos, taxas e débitos que vierem a ocorrer, em âmbito municipal, estadual ou federal, comprometendo-me a indicar o condutor infrator quando for o caso.</p>
  <p>Comprometo-me ainda a providenciar a transferência do veículo para o meu nome no prazo de 30 (trinta) dias, conforme o art. 123 do Código de Trânsito Brasileiro${doc.transferInfo ? ` (dados da transferência: ${esc(doc.transferInfo)})` : ""}, arcando com as taxas de cartório e DETRAN.</p>
  ${placeDate(doc)}
  ${signs(buyerSign(c, "COMPRADOR(A) – RESPONSÁVEL"), storeSign(s, "LOJA"))}`;
}

// ---------------- Catálogo de impressos ----------------

export interface SalePrint {
  id: string;
  title: string;
  /** Monta o conteúdo; devolve [corpo, css extra] */
  build: (doc: SaleDocuments) => string | [string, string];
  /** Motivo para não gerar (ex.: venda sem promissórias). null = disponível */
  unavailable?: (doc: SaleDocuments) => string | null;
}

const needsWarranty = (doc: SaleDocuments) => (doc.warrantyDays ? null : "Esta venda foi registrada sem garantia da loja.");
const needsNotes = (doc: SaleDocuments) => (doc.promissoryNotes.length ? null : "Esta venda não tem promissórias.");

/** Atalho "garantia" fora da lista: usa o modelo pelo tipo do veículo da venda */
const WARRANTY_AUTO: SalePrint = { id: "warranty-auto", title: "Certificado de Garantia Saída", build: (d) => warrantyBody(d), unavailable: needsWarranty };

/** Lista na mesma ordem da tela "Impressos de saída" */
export const SALE_PRINTS: SalePrint[] = [
  { id: "warranty", title: "Certificado de Garantia Saída - moto", build: (d) => warrantyBody(d, false, "moto"), unavailable: needsWarranty },
  { id: "warranty-car", title: "Certificado de Garantia Saída - carro", build: (d) => warrantyBody(d, false, "carro"), unavailable: needsWarranty },
  { id: "checklist-car", title: "Checklist de Saída - carro", build: (d) => checklistBody(d, "carro") },
  { id: "checklist-moto", title: "Checklist de Saída - moto", build: (d) => checklistBody(d, "moto") },
  { id: "contract", title: "Contrato de venda", build: (d) => contractBody(d, "default") },
  { id: "contract-photos", title: "Contrato de venda com fotos", build: (d) => contractBody(d, "photos") },
  { id: "contract-no-warranty", title: "Contrato de venda sem garantia", build: (d) => contractBody(d, "noWarranty") },
  { id: "financed-outside", title: "Declaração de veículos financiados fora da loja", build: financedOutsideBody },
  { id: "distrato", title: "Distrato de Compra e Venda", build: distratoBody },
  { id: "duplicata", title: "Duplicata", build: duplicataBody },
  { id: "envelope", title: "Envelope de saída", build: envelopeBody },
  { id: "poa-communication", title: "Procuração de Comunicação de Venda", build: powerOfAttorneyCommunicationBody },
  { id: "poa-sale", title: "Procuração na venda", build: powerOfAttorneySaleBody },
  { id: "promissory", title: "Promissória", build: (d) => [promissoryBody(d), npCss(d.dealership)], unavailable: needsNotes },
  { id: "promissory-down-rest", title: "Promissória do restante de entrada", build: (d) => [promissoryBody(d, { onlyRest: true }), npCss(d.dealership)],
    unavailable: (d) => (d.payments.some((p) => p.method === "down_rest") ? null : "Esta venda não tem restante de entrada.") },
  { id: "delivery", title: "Protocolo de entrega de veículo e documentos", build: deliveryProtocolBody },
  { id: "receipt", title: "Recibo de venda", build: (d) => receiptBody(d) },
  { id: "receipt-no-warranty", title: "Recibo de venda sem garantia", build: (d) => receiptBody(d, true) },
  { id: "exit-record", title: "Registro de saída", build: exitRecordBody },
  { id: "atpv-request", title: "REQUERIMENTO DE GERAÇÃO DE ATPV-e - SAÍDA", build: receiptRequestAtpvBody },
  { id: "retention-of-title", title: "Reserva de domínio", build: retentionOfTitleBody },
  { id: "revision", title: "Revisão de entrega", build: revisionBody },
  { id: "return", title: "Termo de devolução", build: returnTermBody },
  { id: "responsibility", title: "Termo de responsabilidade saida de veículo", build: responsibilityTermBody },
];

export type PrintFormat = "html" | "pdf" | "doc";

function renderPrint(print: SalePrint, doc: SaleDocuments) {
  const out = print.build(doc);
  const [body, css] = Array.isArray(out) ? out : [out, ""];
  return { body, css, title: `${print.title} – ${doc.contractNumber} – ${doc.customer.name}` };
}

/** Versão para o Word: sem a barra, com linhas em branco em sublinhado e sem layout flex */
function wordHtml(title: string, body: string, css: string) {
  const plain = body
    .replace(/<span class="blank" style="min-width:(\d+)px"><\/span>/g, (_, w) => "_".repeat(Math.max(4, Math.round(Number(w) / 7))))
    .replace(/<span class="box">(.*?)<\/span>/g, (_, x) => `[${x === "&nbsp;" ? "&nbsp;&nbsp;" : x}]`)
    .replace(/<div class="copy">.*?<\/div>/g, "")
    .replace(/<div class="np-wm">.*?<\/div>/g, "")
    .replace(/<td class="np-cut"><span>✂<\/span><\/td>/g, '<td class="np-cut" style="border-left:1px dashed #999;width:8pt"></td>');
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>${esc(title)}</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->
<style>
  @page WordSection1 { size: 21cm 29.7cm; margin: 1.6cm 1.4cm; }
  div.WordSection1 { page: WordSection1; }
  body { font-family: "Times New Roman", serif; font-size: 12pt; }
  h1 { font-size: 15pt; text-align: center; } h2 { font-size: 12pt; text-transform: uppercase; }
  p { text-align: justify; margin: 0 0 6pt; }
  table { border-collapse: collapse; width: 100%; } td, th { border: 1px solid #999; padding: 3pt 5pt; font-size: 11pt; vertical-align: top; text-align: left; }
  th { background: #f1f1f1; }
  table.signs td, .fields td, .photos td { border: none; }
  .sign-line { border-top: 1px solid #000; text-align: center; padding-top: 3pt; }
  .center { text-align: center; } .muted { color: #555; font-size: 10pt; }
  .np, .np-head, .np-foot { display: block; }
  ${css.includes(".np ") ? ".np { border: 1.5px solid #222; padding: 8pt; margin-bottom: 10pt; } .np-paid { color: #047857; font-weight: bold; }" : ""}
  ${css.includes(".ct ") ? css : ""}
</style></head>
<body><div class="WordSection1">${plain}</div></body></html>`;
}

function downloadFile(name: string, content: string, type: string) {
  const blob = new Blob(["﻿", content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const safeFileName = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w\- ]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 120);

/**
 * Gera um impresso da venda.
 * - html: abre numa aba nova
 * - pdf: abre numa aba nova já na janela de impressão (escolha "Salvar como PDF")
 * - doc: baixa um arquivo .doc que abre no Word/LibreOffice
 * A aba é aberta antes de buscar os dados para o navegador não bloquear como pop-up.
 */
export async function openSalePrint(saleId: string, printId: string, format: PrintFormat = "html", docData?: SaleDocuments) {
  const print = printId === WARRANTY_AUTO.id ? WARRANTY_AUTO : SALE_PRINTS.find((p) => p.id === printId);
  if (!print) throw new Error("Impresso não encontrado");
  const win = format === "doc" ? null : window.open("", "_blank");
  if (format !== "doc" && !win) throw new Error("O navegador bloqueou a nova aba. Libere os pop-ups para este site e tente de novo.");
  win?.document.write(`<p style="font-family:Arial;padding:24px;color:#555">Gerando documento...</p>`);
  try {
    const doc = docData ?? (await getSaleDocuments(saleId));
    const reason = print.unavailable?.(doc);
    if (reason) throw new Error(reason);
    const { body, css, title } = renderPrint(print, doc);
    if (format === "doc") {
      downloadFile(`${safeFileName(title)}.doc`, wordHtml(title, body, css), "application/msword");
      return;
    }
    win!.document.open();
    win!.document.write(shell(title, body, css, format === "pdf"));
    win!.document.close();
  } catch (e) {
    win?.close();
    throw e;
  }
}

// ---------------- Compatibilidade com os botões antigos ----------------

export type SaleDocumentKind = "contract" | "promissory" | "warranty" | "delivery" | "receipt";

export async function openSaleDocument(saleId: string, kind: SaleDocumentKind, opts: { onlyOpen?: boolean } = {}) {
  if (kind === "promissory" && opts.onlyOpen) {
    const win = window.open("", "_blank");
    if (!win) throw new Error("O navegador bloqueou a nova aba. Libere os pop-ups para este site e tente de novo.");
    try {
      const doc = await getSaleDocuments(saleId);
      win.document.open();
      win.document.write(shell(`Promissórias em aberto – ${doc.customer.name} – contrato ${doc.contractNumber}`, promissoryBody(doc, opts), npCss(doc.dealership)));
      win.document.close();
    } catch (e) { win.close(); throw e; }
    return;
  }
  return openSalePrint(saleId, kind === "warranty" ? WARRANTY_AUTO.id : kind, "html");
}

/** Usado pelos testes: HTML completo de um impresso */
export function salePrintHtml(printId: string, doc: SaleDocuments, format: PrintFormat = "html") {
  const print = SALE_PRINTS.find((p) => p.id === printId);
  if (!print) throw new Error("Impresso não encontrado");
  const { body, css, title } = renderPrint(print, doc);
  return format === "doc" ? wordHtml(title, body, css) : shell(title, body, css, format === "pdf");
}

// ---------------- PDF de verdade (para a assinatura eletrônica) ----------------

/** Prefixa as regras do CSS do impresso com .sp-root para não vazar no sistema */
function scopeCss(css: string) {
  // tira @page e @media (só servem para a impressão do navegador)
  let out = css;
  for (;;) {
    const i = out.search(/@(page|media)[^{]*\{/);
    if (i < 0) break;
    let depth = 0, j = out.indexOf("{", i);
    for (; j < out.length; j++) { if (out[j] === "{") depth++; else if (out[j] === "}" && --depth === 0) break; }
    out = out.slice(0, i) + out.slice(j + 1);
  }
  return out.replace(/([^{}]+)\{([^{}]*)\}/g, (_, sel: string, decl: string) => {
    const scoped = sel.split(",").map((s) => s.trim()).filter(Boolean).map((s) => {
      if (s === "body") return ".sp-root";
      if (s === "*") return ".sp-root, .sp-root *";
      return `.sp-root ${s}`;
    }).join(", ");
    return `${scoped} {${decl}}\n`;
  });
}

/** Gera o PDF (A4) de um impresso, no próprio navegador */
export async function salePrintPdf(printId: string, doc: SaleDocuments): Promise<Blob> {
  const print = SALE_PRINTS.find((p) => p.id === printId);
  if (!print) throw new Error("Impresso não encontrado");
  const reason = print.unavailable?.(doc);
  if (reason) throw new Error(reason);
  const { body, css } = renderPrint(print, doc);
  const { default: html2pdf } = await import("html2pdf.js");

  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-10000px;top:0;width:182mm;background:#fff;";
  host.innerHTML = `<style>${scopeCss(BASE_CSS + css)}
    .sp-root { position: relative; background: #fff; }
    .sp-root .copy { position: absolute; top: 300px; }
    .sp-root .page-break { height: 0; }</style>
    <div class="sp-root">${body}</div>`;
  document.body.appendChild(host);
  try {
    // espera logo e fotos carregarem (as que não carregarem ficam de fora)
    await Promise.all(Array.from(host.querySelectorAll("img")).map((img) => {
      img.crossOrigin = "anonymous";
      return img.complete ? Promise.resolve() : new Promise<void>((r) => { img.onload = img.onerror = () => r(); setTimeout(r, 8000); });
    }));
    const blob: Blob = await html2pdf()
      .set({
        margin: [14, 14, 14, 14],
        image: { type: "jpeg", quality: 0.92 },
        html2canvas: { scale: 2, useCORS: true, backgroundColor: "#ffffff", logging: false },
        jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
        pagebreak: { mode: ["css", "legacy"], before: ".page-break", avoid: ["p", "tr", ".np", "table.signs", "h2", "table.fields", ".sec", "table.parties", ".closing"] },
      })
      .from(host.querySelector(".sp-root") as HTMLElement)
      .outputPdf("blob");
    return blob;
  } finally {
    host.remove();
  }
}

// ---------------- Contrato de compra (a loja comprando o veículo) ----------------

export interface PurchaseDocuments {
  contractNumber: string;
  entryDate: string;
  createdAt?: string | null;
  ownershipType: "own" | "consigned" | string;
  purchaseValue: number;
  payoffValue: number;
  debtsValue: number;
  debts: { date?: string | null; description: string; amount: number }[];
  intermediary: string | null;
  notes: string | null;
  paymentMethod?: string | null;
  paymentDetails?: string | null;
  dealership: SaleDocuments["dealership"];
  supplier: { name: string; document: string | null; rg: string | null; phone: string | null; address: string | null; altContactName: string | null; altPhone: string | null };
  documentOwner: { name: string; document: string | null } | null;
  vehicle: {
    type: string; brand: string; model: string; version: string | null; year: number; manufactureYear: number | null;
    color: string | null; plate: string | null; chassis: string | null; renavam: string | null; km: number; fuel: string | null;
    hasSpareKey?: boolean | null; hasManual?: boolean | null;
  };
}

export const getPurchaseDocuments = (vehicleId: string) => request<PurchaseDocuments>(`/vehicles/${vehicleId}/acquisition/document`);

/** Motivo para não gerar o contrato de compra (ou null se pode) */
export function purchaseContractUnavailable(doc: { ownershipType: string; purchaseValue: number; supplierName: string }) {
  if (doc.ownershipType === "consigned") return "Veículo consignado: a loja não compra, só vende para o dono.";
  if (!doc.supplierName.trim()) return "Cadastre o fornecedor na entrada do veículo.";
  if (!(doc.purchaseValue > 0)) return "Informe o valor de entrada (compra) do veículo.";
  return null;
}

function purchaseContractBody(doc: PurchaseDocuments) {
  const s = doc.dealership, f = doc.supplier, v = doc.vehicle, o = doc.documentOwner;
  const at = doc.entryDate;
  const hour = timeOf(doc.createdAt);
  const field = (label: string, value: string) => `<tr><td>${label}:</td><td>${value}</td></tr>`;
  const net = Math.round((doc.purchaseValue - doc.payoffValue - doc.debtsValue) * 100) / 100;
  const ownerDiffers = !!o && (o.name.trim().toLowerCase() !== f.name.trim().toLowerCase()
    || (o.document ?? "").replace(/\D/g, "") !== (f.document ?? "").replace(/\D/g, ""));
  const KIND = vehicleKind(v.type).toUpperCase();

  return `
  ${logo(s)}
  <h1>CONTRATO DE COMPRA E VENDA DE ${KIND}</h1>
  <p class="center muted">Entrada no estoque – contrato nº ${esc(doc.contractNumber)}</p>

  <h2>VENDEDOR(A):</h2>
  <p><b>${esc(f.name)}</b>, RG/IE nº ${fill(f.rg, 110)}, inscrito(a) no CPF/CNPJ sob o nº ${fill(formatDoc(f.document), 130)}, com endereço em ${fill(f.address, 300)}, telefone ${fill(formatPhone(f.phone), 110)}${f.altPhone ? `, telefone para recado ${esc(formatPhone(f.altPhone))}${f.altContactName ? ` (${esc(f.altContactName)})` : ""}` : ""}.</p>

  <h2>COMPRADORA:</h2>
  <p>${sellerParty(s)}, neste ato representada na forma do seu contrato social.</p>

  <p>As partes acima qualificadas resolvem celebrar o presente contrato de compra e venda, pelo qual o(a) VENDEDOR(A) vende à COMPRADORA o veículo descrito abaixo, na forma e nos termos a seguir:</p>

  <h2>DO OBJETO</h2>
  <table class="fields">
    ${field("Marca", esc(v.brand.toUpperCase()))}
    ${field("Modelo", esc(modelName(v).toUpperCase()))}
    ${field("Ano Fab/Mod", yearFabMod(v))}
    ${field("Cor", fill(v.color?.toUpperCase(), 100))}
    ${field("Combustível", fill(fuelName(v.fuel), 100))}
    ${field("Km", v.km ? v.km.toLocaleString("pt-BR") : blank(80))}
    ${field("Placa", fill(formatPlate(v.plate), 100))}
    ${field("Renavam", fill(v.renavam, 120))}
    ${field("Chassi", fill(v.chassis, 160))}
    ${field("Data da compra", shortDate(at))}
    ${field("Hora", fill(hour, 80))}
    ${doc.intermediary ? field("Intermediário", esc(doc.intermediary)) : ""}
  </table>
  ${o && !ownerDiffers ? `<p>O veículo acima descrito encontra-se em nome de: <b>${esc(o.name)}</b>${o.document ? `, ${docLabel(o.document)} ${esc(formatDoc(o.document))}` : ""}.</p>` : ""}
  ${ownerDiffers ? `<p>O veículo acima descrito encontra-se em nome de <b>${esc(o!.name)}</b>${o!.document ? `, ${docLabel(o!.document)} ${esc(formatDoc(o!.document))}` : ""}, que assina este contrato como ANUENTE, concordando com a venda e comprometendo-se a assinar a transferência para a COMPRADORA.</p>` : ""}

  <h2>DO PREÇO E FORMA DE PAGAMENTO</h2>
  <table style="width:70%">
    <tr><td>Valor avaliado</td><td style="text-align:right">${brl(doc.purchaseValue)}</td></tr>
    <tr><td>Valor de quitação</td><td style="text-align:right">${brl(doc.payoffValue)}</td></tr>
    <tr><td>Valor dos débitos</td><td style="text-align:right">${brl(doc.debtsValue)}</td></tr>
    <tr><th>Valor líquido a pagar</th><th style="text-align:right">${brl(net)}</th></tr>
  </table>
  <p>Valor líquido por extenso: ${moneyInWords(Math.max(net, 0))}.</p>
  ${doc.payoffValue > 0 ? `<p>O valor de quitação refere-se ao financiamento/alienação que pesa sobre o veículo e será pago pela COMPRADORA diretamente à instituição credora, sendo descontado do valor avaliado.</p>` : ""}
  ${doc.debtsValue > 0 ? `<p>Descrição dos débitos, pagos pela COMPRADORA e descontados do valor avaliado:</p>
  ${doc.debts.length ? `<table><tr><th>Débito</th><th style="width:22%">Data</th><th style="width:22%">Valor</th></tr>${doc.debts.map((d) => `<tr><td>${esc(d.description)}</td><td>${d.date ? shortDate(d.date) : ""}</td><td>${brl(Number(d.amount) || 0)}</td></tr>`).join("")}</table>` : `<p>${blank(320)}</p>`}` : ""}
  <p>Forma de pagamento: ${doc.paymentMethod || doc.paymentDetails ? `<b>${esc([doc.paymentMethod, doc.paymentDetails].filter(Boolean).join(" — "))}</b>` : blank(320)}</p>
  <p>Com o recebimento do valor acima, o(a) VENDEDOR(A) dá à COMPRADORA plena, geral e irrevogável quitação do preço.</p>

  ${doc.notes ? `<h2>OBSERVAÇÕES</h2><p>${esc(doc.notes).replace(/\n/g, "<br>")}</p>` : ""}

  <h2>1ª CLÁUSULA – DA PROPRIEDADE E ORIGEM DO BEM</h2>
  <p>O(A) VENDEDOR(A) declara ser legítimo(a) proprietário(a) ou possuidor(a) do veículo, que o bem é de origem lícita, não possui adulteração de chassi, motor ou numeração, e que está livre de penhora, busca e apreensão, restrição judicial ou administrativa${doc.payoffValue > 0 ? ", com exceção da alienação fiduciária mencionada neste contrato" : ""}, respondendo pela evicção na forma da lei.</p>

  <h2>2ª CLÁUSULA – DA VISTORIA E AVALIAÇÃO DO VEÍCULO</h2>
  <p>A COMPRADORA declara ter vistoriado e avaliado o estado em que se encontra o veículo ora negociado, e o valor avaliado leva em conta esse estado de conservação e funcionamento. Vícios ocultos, de origem ou de documentação não aparentes na vistoria continuam sob a responsabilidade do(a) VENDEDOR(A).</p>

  <h2>3ª CLÁUSULA – DA RESPONSABILIDADE CIVIL E CRIMINAL</h2>
  <p>Até a data ${shortDate(at)}${hour ? ` e hora ${hour}` : ""}, o(a) VENDEDOR(A) responde por quaisquer danos, no âmbito civil ou criminal, decorrentes da utilização do veículo, bem como por impostos (IPVA), licenciamento, taxas e demais débitos gerados até este momento, ainda que lançados ou cobrados depois (as multas seguem a 4ª cláusula). A partir desta data e hora, a responsabilidade passa a ser da COMPRADORA. O presente instrumento, firmado pelas partes e por duas testemunhas, é título executivo extrajudicial nos termos do artigo 784, III do CPC, podendo a COMPRADORA cobrar do(a) VENDEDOR(A) os valores que pagar referentes a esse período (multas de trânsito, IPVA, licenciamento e outros), cujo valor depende de simples cálculo a partir dos comprovantes.</p>

  <h2>4ª CLÁUSULA – DAS MULTAS E INFRAÇÕES ANTERIORES À COMPRA</h2>
  <p>Toda multa, infração ou pontuação cuja data da infração seja anterior à data e hora deste contrato (${shortDate(at)}${hour ? `, às ${hour}` : ""}) é de responsabilidade exclusiva do(a) VENDEDOR(A), ainda que a notificação chegue depois da venda ou seja enviada em nome da COMPRADORA ou de terceiro. Para isso, as partes ajustam que:</p>
  <p>a) a data e a hora deste contrato servem como prova de quem estava com o veículo no momento da infração;</p>
  <p>b) o(a) VENDEDOR(A) autoriza a COMPRADORA a indicá-lo(a) como condutor(a) infrator(a) junto ao órgão de trânsito e se compromete a assinar o formulário de indicação de condutor e a fornecer cópia da CNH sempre que solicitado, dentro do prazo da notificação;</p>
  <p>c) se a COMPRADORA, ou quem dela adquirir o veículo, pagar qualquer multa, juros ou encargo referente a esse período, inclusive a multa por não indicação do condutor, o(a) VENDEDOR(A) fará o reembolso em até 10 (dez) dias após ser comunicado(a), com a apresentação do comprovante;</p>
  <p>d) o(a) VENDEDOR(A) mantém atualizados o endereço e os telefones informados neste contrato, para ser localizado(a) em caso de notificação.</p>

  <h2>5ª CLÁUSULA – DA ENTREGA E DA TRANSFERÊNCIA</h2>
  <p>O(A) VENDEDOR(A) entrega neste ato o veículo, ${v.hasSpareKey ? "as chaves (inclusive a reserva)" : "a(s) chave(s)"}${v.hasManual ? ", o manual" : ""} e os documentos do bem, e se compromete a assinar a autorização de transferência (ATPV-e/CRV) em favor da COMPRADORA ou de quem ela indicar, comparecendo ao cartório quando necessário.</p>

  <h2>6ª CLÁUSULA – DO RASTREADOR</h2>
  <p><b>O(A) VENDEDOR(A) comunicou no ato da venda que o veículo tem rastreador?</b> &nbsp; SIM ${box()} &nbsp; NÃO ${box()}</p>
  <p>Caso o veículo tenha rastreador e o(a) VENDEDOR(A) não comunique, a COMPRADORA não se responsabiliza por nenhum dano financeiro decorrente dele (mensalidades, bloqueios ou cobranças), que ficam a cargo do(a) VENDEDOR(A).</p>

  <h2>7ª CLÁUSULA – LEI GERAL DE PROTEÇÃO DE DADOS</h2>
  <p>A COMPRADORA está em conformidade com a Lei 13.709/2018 – LGPD. Os dados pessoais fornecidos pelo(a) VENDEDOR(A) serão usados somente para elaborar este documento e realizar a transferência do bem, com base no artigo 7º, inciso I e artigo 8º, § 1º da referida Lei.</p>

  <h2>8ª CLÁUSULA – DO FORO</h2>
  <p>As partes elegem o foro da comarca de ${fill(cityState(s), 140)} para resolver qualquer questão referente a este contrato.</p>

  <p style="margin-top:18px">E, para que produza seus legais efeitos, firmam o presente termo com assinatura entre as partes e as testemunhas.</p>
  <p>${fill(s.city, 120)}, ${longDate(at)}.</p>

  ${signs(
    [esc(f.name), `VENDEDOR(A)${f.document ? ` – ${docLabel(f.document)} ${esc(formatDoc(f.document))}` : ""}`],
    storeSign(s, "COMPRADORA"),
    ...(ownerDiffers ? [[esc(o!.name), `ANUENTE (proprietário no documento)${o!.document ? ` – ${docLabel(o!.document)} ${esc(formatDoc(o!.document))}` : ""}`] as [string, string]] : []),
    ["TESTEMUNHA 1", "Nome e CPF"],
    ["TESTEMUNHA 2", "Nome e CPF"],
  )}`;
}

const purchaseTitle = (doc: PurchaseDocuments) => `Contrato de compra – ${doc.contractNumber} – ${doc.supplier.name}`;

/** Abre o contrato de compra em HTML/PDF ou baixa em DOC */
export async function openPurchaseContract(vehicleId: string, format: PrintFormat = "html") {
  const win = format === "doc" ? null : window.open("", "_blank");
  if (format !== "doc" && !win) throw new Error("O navegador bloqueou a nova aba. Libere os pop-ups para este site e tente de novo.");
  win?.document.write(`<p style="font-family:Arial;padding:24px;color:#555">Gerando documento...</p>`);
  try {
    const doc = await getPurchaseDocuments(vehicleId);
    const reason = purchaseContractUnavailable({ ...doc, supplierName: doc.supplier.name });
    if (reason) throw new Error(reason);
    const title = purchaseTitle(doc), body = purchaseContractBody(doc);
    if (format === "doc") {
      downloadFile(`${safeFileName(title)}.doc`, wordHtml(title, body, ""), "application/msword");
      return;
    }
    win!.document.open();
    win!.document.write(shell(title, body, "", format === "pdf"));
    win!.document.close();
  } catch (e) {
    win?.close();
    throw e;
  }
}

/** Usado pelos testes: HTML completo do contrato de compra */
export function purchaseContractHtml(doc: PurchaseDocuments, format: PrintFormat = "html") {
  const title = purchaseTitle(doc), body = purchaseContractBody(doc);
  return format === "doc" ? wordHtml(title, body, "") : shell(title, body, "", format === "pdf");
}
