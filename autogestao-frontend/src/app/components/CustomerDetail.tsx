import { useEffect, useState } from "react";
import { X, Edit2, Phone, Mail, MapPin, User, FileText, Loader2, Car, Bike } from "lucide-react";
import * as api from "../../lib/api";
import { plateText, vehicleTitle } from "../../lib/vehicle-name";

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dia = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "—");

const PAGAMENTO: Record<string, string> = {
  pix: "PIX", cash: "Dinheiro", transfer: "Transferência", card_credit: "Cartão de crédito", card_debit: "Cartão de débito",
  financing: "Financiamento", consortium: "Consórcio", promissory: "Promissórias", other: "Outro",
  deposit: "Sinal da reserva", down_rest: "Restante de entrada",
};
const ETAPA: Record<string, { t: string; bg: string; c: string }> = {
  new: { t: "Novo", bg: "#EBF2FA", c: "#185FA5" },
  contacted: { t: "Contatado", bg: "#EBF2FA", c: "#185FA5" },
  negotiating: { t: "Negociando", bg: "#FEF3C7", c: "#B45309" },
  won: { t: "Comprou", bg: "#EAF3DE", c: "#27500A" },
  lost: { t: "Perdido", bg: "#FEE2E2", c: "#B91C1C" },
};
const RESERVA: Record<string, string> = { active: "Ativa", converted: "Virou venda", canceled: "Cancelada" };

/** 720 → "720 dias (1 ano e 11 meses)" */
function diasTexto(d: number) {
  if (d <= 0) return "em dia";
  const base = `${d} ${d === 1 ? "dia" : "dias"}`;
  if (d < 60) return base;
  const meses = Math.floor(d / 30.44), anos = Math.floor(meses / 12), resto = meses % 12;
  const partes = [anos ? `${anos} ${anos === 1 ? "ano" : "anos"}` : "", resto ? `${resto} ${resto === 1 ? "mês" : "meses"}` : ""].filter(Boolean);
  return `${base} (${partes.join(" e ")})`;
}

function veiculo(v: api.HistoryVehicle | null) {
  if (!v) return "—";
  return `${vehicleTitle(v)} ${v.year}${v.color ? ` ${v.color}` : ""}`;
}

/** Ficha do cliente: dados principais e histórico com a revenda */
export function CustomerDetail({ customer, onClose, onEdit }: { customer: api.Customer; onClose: () => void; onEdit: () => void }) {
  const [aba, setAba] = useState<"info" | "historico">("info");
  const [hist, setHist] = useState<api.CustomerHistory | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    setHist(null); setErro(null);
    api.getCustomerHistory(customer.id).then(setHist).catch((e) => setErro(e instanceof Error ? e.message : "Erro ao carregar o histórico"));
  }, [customer.id]);

  const c = customer;
  const idade = c.birthDate ? Math.floor((Date.now() - new Date(c.birthDate).getTime()) / (365.25 * 864e5)) : null;
  const campo = (rotulo: string, valor: React.ReactNode, icone?: React.ReactNode) => (
    <div>
      <p style={{ fontSize: 11, color: "#9CA3AF", textTransform: "uppercase", fontWeight: 600, letterSpacing: 0.3 }}>{rotulo}</p>
      <p className="flex items-start gap-1.5" style={{ fontSize: 14, color: valor ? "#1F2937" : "#9CA3AF", marginTop: 2 }}>
        {icone}{valor || "—"}
      </p>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex justify-end" style={{ background: "rgba(0,0,0,0.35)" }} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="bg-white h-full w-full flex flex-col shadow-2xl" style={{ maxWidth: 720 }}>
        <div className="px-6 pt-5 pb-3" style={{ borderBottom: "0.5px solid rgba(0,0,0,0.08)" }}>
          <div className="flex justify-between items-start gap-3">
            <div>
              <p style={{ fontSize: 20, fontWeight: 600, color: "#111827" }}>{c.name}</p>
              <p style={{ fontSize: 13, color: "#6B7280" }}>
                Cliente desde {dia(c.createdAt)}
                {hist && hist.summary.purchases > 0 && ` · ${hist.summary.purchases} ${hist.summary.purchases === 1 ? "compra" : "compras"}`}
              </p>
            </div>
            <div className="flex gap-2">
              <button onClick={onEdit} className="flex items-center gap-1.5 px-3 py-2 rounded-lg" style={{ fontSize: 13, background: "#F4F6F9", color: "#374151" }}>
                <Edit2 size={14} /> Editar
              </button>
              <button onClick={onClose} className="p-2 rounded-lg hover:bg-gray-100" style={{ color: "#6B7280" }}><X size={20} /></button>
            </div>
          </div>
          <div className="flex gap-1 mt-4">
            {([["info", "Informações"], ["historico", "Histórico com a revenda"]] as const).map(([k, t]) => (
              <button key={k} onClick={() => setAba(k)} className="px-4 py-2 rounded-lg"
                style={{ fontSize: 14, fontWeight: 500, background: aba === k ? "#EBF2FA" : "transparent", color: aba === k ? "#185FA5" : "#6B7280" }}>
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {aba === "info" && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-x-6 gap-y-4">
                {campo("CPF / CNPJ", c.document, <FileText size={14} style={{ color: "#9CA3AF", marginTop: 3 }} />)}
                {campo("RG", c.rg)}
                {campo("Telefone", c.phone, <Phone size={14} style={{ color: "#9CA3AF", marginTop: 3 }} />)}
                {campo("E-mail", c.email, <Mail size={14} style={{ color: "#9CA3AF", marginTop: 3 }} />)}
                {campo("Contato de recado", [c.altContactName, c.altPhone].filter(Boolean).join(" · "), <User size={14} style={{ color: "#9CA3AF", marginTop: 3 }} />)}
                {campo("Nascimento", c.birthDate ? `${dia(c.birthDate)}${idade != null ? ` (${idade} anos)` : ""}` : null)}
                <div className="col-span-2">{campo("Endereço", c.address, <MapPin size={14} style={{ color: "#9CA3AF", marginTop: 3 }} />)}</div>
                {campo("Gênero", c.gender)}
                {campo("Como conheceu", c.howMet)}
              </div>
              {c.tags?.length > 0 && (
                <div>
                  <p style={{ fontSize: 11, color: "#9CA3AF", textTransform: "uppercase", fontWeight: 600 }}>Tags</p>
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {c.tags.map((t) => <span key={t} className="px-2.5 py-0.5 rounded-full" style={{ fontSize: 12, background: "#F4F6F9", color: "#374151" }}>{t}</span>)}
                  </div>
                </div>
              )}
              {c.notes && (
                <div>
                  <p style={{ fontSize: 11, color: "#9CA3AF", textTransform: "uppercase", fontWeight: 600 }}>Observações</p>
                  <p style={{ fontSize: 14, color: "#374151", whiteSpace: "pre-wrap", marginTop: 4 }}>{c.notes}</p>
                </div>
              )}
              {hist && (
                <div className="grid grid-cols-3 gap-3">
                  <Resumo rotulo="Compras" valor={String(hist.summary.purchases)} />
                  <Resumo rotulo="Total comprado" valor={brl(hist.summary.totalSpent)} />
                  <Resumo rotulo="Última compra" valor={dia(hist.summary.lastPurchase)} />
                </div>
              )}
            </div>
          )}

          {aba === "historico" && (
            <div className="space-y-6">
              {erro && <p style={{ fontSize: 13, color: "#DC2626" }}>{erro}</p>}
              {!hist && !erro && <p className="flex items-center gap-2" style={{ fontSize: 13, color: "#6B7280" }}><Loader2 size={14} className="animate-spin" /> Carregando histórico...</p>}
              {hist && (
                <>
                  <div className="grid grid-cols-4 gap-3">
                    <Resumo rotulo="Compras" valor={String(hist.summary.purchases)} />
                    <Resumo rotulo="Total comprado" valor={brl(hist.summary.totalSpent)} />
                    <Resumo rotulo="Promissórias em aberto" valor={brl(hist.summary.openPromissory)} />
                    <Resumo rotulo="Vencidas" valor={brl(hist.summary.overduePromissory)} alerta={hist.summary.overduePromissory > 0} />
                  </div>
                  {hist.summary.paidNotes > 0 && (
                    <div className="rounded-xl px-4 py-3" style={{ background: hist.summary.lateNotes ? "#FFF7ED" : "#F0FDF4", border: `0.5px solid ${hist.summary.lateNotes ? "#FED7AA" : "#BBF7D0"}` }}>
                      <p style={{ fontSize: 12, fontWeight: 600, color: hist.summary.lateNotes ? "#C2410C" : "#15803D" }}>Pontualidade nas promissórias</p>
                      <p style={{ fontSize: 13, color: "#374151", marginTop: 2 }}>
                        {hist.summary.lateNotes === 0
                          ? `Pagou todas as ${hist.summary.paidNotes} parcelas em dia.`
                          : `Pagou ${hist.summary.lateNotes} de ${hist.summary.paidNotes} parcelas com atraso · atraso médio de ${diasTexto(hist.summary.avgDaysLate)} · maior atraso: ${diasTexto(hist.summary.maxDaysLate)}.`}
                      </p>
                    </div>
                  )}

                  <Secao titulo="Compras">
                    {hist.sales.length === 0 && <Vazio texto="Nenhuma compra na loja." />}
                    {hist.sales.map((s) => {
                      const cancelada = s.status === "canceled";
                      const Icone = s.vehicle.type === "moto" ? Bike : Car;
                      return (
                        <div key={s.id} className="rounded-xl p-4" style={{ border: "0.5px solid rgba(0,0,0,0.1)", opacity: cancelada ? 0.7 : 1 }}>
                          <div className="flex justify-between gap-3">
                            <div className="flex gap-3">
                              <div className="rounded-lg flex items-center justify-center" style={{ width: 36, height: 36, background: "#EBF2FA", color: "#185FA5", flexShrink: 0 }}><Icone size={18} /></div>
                              <div>
                                <p style={{ fontSize: 14, fontWeight: 600, color: "#111827" }}>{veiculo(s.vehicle)}</p>
                                <p style={{ fontSize: 12, color: "#6B7280" }}>
                                  {plateText(s.vehicle.plate) || "sem placa"} · {dia(s.soldAt)}{s.seller ? ` · vendedor ${s.seller.name}` : ""}{s.contractNumber ? ` · contrato ${s.contractNumber}` : ""}
                                </p>
                              </div>
                            </div>
                            <div className="text-right">
                              <p style={{ fontSize: 15, fontWeight: 600, color: cancelada ? "#9CA3AF" : "#111827", textDecoration: cancelada ? "line-through" : "none" }}>{brl(s.price)}</p>
                              {cancelada && <span className="px-2 py-0.5 rounded-full" style={{ fontSize: 11, background: "#FEE2E2", color: "#B91C1C" }}>Cancelada {dia(s.canceledAt)}</span>}
                            </div>
                          </div>
                          {cancelada && s.cancelReason && <p style={{ fontSize: 12, color: "#B91C1C", marginTop: 6 }}>Motivo: {s.cancelReason}</p>}
                          <div className="flex flex-wrap gap-1.5 mt-3">
                            {(s.payments.length ? s.payments : s.paymentMethod ? [{ method: s.paymentMethod, amount: 0 }] : []).map((p, i) => (
                              <span key={i} className="px-2 py-0.5 rounded-md" style={{ fontSize: 12, background: "#F4F6F9", color: "#374151" }}>
                                {PAGAMENTO[p.method] ?? p.method}{p.amount ? `: ${brl(p.amount)}` : ""}
                              </span>
                            ))}
                            {s.warrantyDays ? <span className="px-2 py-0.5 rounded-md" style={{ fontSize: 12, background: "#EAF3DE", color: "#27500A" }}>Garantia {s.warrantyDays} dias</span> : null}
                          </div>
                          {s.tradeIns.length > 0 && (
                            <p style={{ fontSize: 12, color: "#6B7280", marginTop: 8 }}>
                              Deu na troca: {s.tradeIns.map((t) => `${veiculo(t)} (${plateText(t.plate) || "sem placa"})`).join(", ")}{s.tradeInValue ? ` — ${brl(s.tradeInValue)}` : ""}
                            </p>
                          )}
                          {s.promissory && (
                            <div className="mt-3 rounded-lg px-3 py-2 flex flex-wrap gap-x-4 gap-y-1" style={{ background: s.promissory.overdueCount ? "#FEF2F2" : s.promissory.lateCount || s.promissory.payoffDelayDays ? "#FFF7ED" : "#F9FAFB", fontSize: 12, color: "#374151" }}>
                              <span>Promissórias: <b>{s.promissory.paid}/{s.promissory.total}</b> pagas</span>
                              {s.promissory.openAmount > 0 && <span>Em aberto: <b>{brl(s.promissory.openAmount)}</b></span>}
                              {s.promissory.overdueCount > 0 && <span style={{ color: "#B91C1C" }}>{s.promissory.overdueCount} vencida(s): <b>{brl(s.promissory.overdueAmount)}</b></span>}
                              {s.promissory.nextDue && <span>Próximo vencimento: <b>{dia(s.promissory.nextDue)}</b></span>}
                              {s.promissory.openAmount === 0 && <span style={{ color: "#27500A" }}>Quitadas</span>}
                              {s.promissory.expectedEnd && (
                                <span className="w-full" style={{ marginTop: 2 }}>
                                  Última parcela prevista: <b>{dia(s.promissory.expectedEnd)}</b>
                                  {s.promissory.paidOffAt && (
                                    <> · quitou em <b>{dia(s.promissory.paidOffAt)}</b>{" "}
                                      {s.promissory.payoffDelayDays
                                        ? <span style={{ color: "#B91C1C", fontWeight: 600 }}>— {diasTexto(s.promissory.payoffDelayDays)} depois do previsto</span>
                                        : <span style={{ color: "#27500A", fontWeight: 600 }}>— no prazo</span>}
                                    </>
                                  )}
                                  {!s.promissory.paidOffAt && s.promissory.currentDaysOverdue > 0 && (
                                    <span style={{ color: "#B91C1C" }}> · parcela mais antiga atrasada há <b>{diasTexto(s.promissory.currentDaysOverdue)}</b></span>
                                  )}
                                </span>
                              )}
                              {s.promissory.lateCount > 0 && (
                                <span className="w-full">
                                  Pagou <b>{s.promissory.lateCount}</b> {s.promissory.lateCount === 1 ? "parcela" : "parcelas"} com atraso · média de {diasTexto(s.promissory.avgDaysLate)} · maior atraso: <b>{diasTexto(s.promissory.maxDaysLate)}</b>
                                </span>
                              )}
                              {s.promissory.paidWithoutDate > 0 && (
                                <span className="w-full" style={{ color: "#9CA3AF" }}>{s.promissory.paidWithoutDate} parcela(s) paga(s) sem data registrada não entram na conta do atraso.</span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </Secao>

                  {hist.reservations.length > 0 && (
                    <Secao titulo="Reservas">
                      {hist.reservations.map((r) => (
                        <Linha key={r.id} esquerda={veiculo(r.vehicle)} sub={`${plateText(r.vehicle.plate) || "sem placa"} · ${dia(r.createdAt)}${r.deposit ? ` · sinal ${brl(r.deposit)}` : ""}`}
                          direita={RESERVA[r.status] ?? r.status} />
                      ))}
                    </Secao>
                  )}

                  {hist.leads.length > 0 && (
                    <Secao titulo="Atendimentos (CRM)">
                      {hist.leads.map((l) => {
                        const e = ETAPA[l.stage] ?? { t: l.stage, bg: "#F4F6F9", c: "#374151" };
                        return (
                          <Linha key={l.id} esquerda={l.vehicle ? veiculo(l.vehicle) : "Sem veículo definido"}
                            sub={`${dia(l.createdAt)}${l.source ? ` · ${l.source}` : ""}${l.lostReason ? ` · ${l.lostReason}` : ""}`}
                            direita={<span className="px-2 py-0.5 rounded-full" style={{ fontSize: 11, background: e.bg, color: e.c }}>{e.t}</span>} />
                        );
                      })}
                    </Secao>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Resumo({ rotulo, valor, alerta }: { rotulo: string; valor: string; alerta?: boolean }) {
  return (
    <div className="rounded-xl px-3 py-2.5" style={{ background: alerta ? "#FEF2F2" : "#F4F6F9" }}>
      <p style={{ fontSize: 11, color: alerta ? "#B91C1C" : "#6B7280" }}>{rotulo}</p>
      <p style={{ fontSize: 16, fontWeight: 600, color: alerta ? "#B91C1C" : "#111827" }}>{valor}</p>
    </div>
  );
}
function Secao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return <div><p style={{ fontSize: 14, fontWeight: 600, color: "#374151", marginBottom: 8 }}>{titulo}</p><div className="space-y-2">{children}</div></div>;
}
function Vazio({ texto }: { texto: string }) {
  return <p style={{ fontSize: 13, color: "#9CA3AF" }}>{texto}</p>;
}
function Linha({ esquerda, sub, direita }: { esquerda: string; sub: string; direita: React.ReactNode }) {
  return (
    <div className="flex justify-between items-center gap-3 rounded-lg px-3 py-2.5" style={{ border: "0.5px solid rgba(0,0,0,0.08)" }}>
      <div><p style={{ fontSize: 13, fontWeight: 500, color: "#1F2937" }}>{esquerda}</p><p style={{ fontSize: 12, color: "#6B7280" }}>{sub}</p></div>
      <div style={{ fontSize: 12, color: "#374151" }}>{direita}</div>
    </div>
  );
}
