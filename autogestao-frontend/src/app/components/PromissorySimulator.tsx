// Simulador de promissórias: o cliente diz quanto quer pagar por mês e o sistema mostra
// em quantas vezes cabe, pela tabela de juros da loja (a mesma conta de "Gerar promissórias").
import { useEffect, useMemo, useState } from "react";
import { Calculator, Check, Copy, AlertTriangle } from "lucide-react";
import * as api from "../../lib/api";
import { request } from "../../lib/api";
import { maskMoney, parseMoney, moneyInputText } from "../../lib/money";

interface Option { installments: number; rate: number; installmentValue: number; total: number; fits: boolean }
interface Simulation {
  vehiclePrice: number; minDownPercent: number; minDownPayment: number; downPayment: number; financed: number;
  belowMinimum: boolean; targetInstallment: number | null; best: Option | null; neededDownPayment: number | null; options: Option[];
}

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
/** "1.234,56" ou "1234.56" -> 1234.56 */
const parse = (t: string) => parseMoney(t);
/** "Honda CG 160 2020 · placa ABC1D23": a placa separa motos iguais do estoque */
const vehicleLabel = (v: api.Vehicle) =>
  [[v.brand, v.model, v.year].filter(Boolean).join(" "), v.plate ? `placa ${v.plate.toUpperCase()}` : "sem placa"].join(" · ");
const card: React.CSSProperties = { background: "#fff", border: "0.5px solid rgba(0,0,0,0.08)", borderRadius: 12 };
const input: React.CSSProperties = { width: "100%", border: "1px solid #D1D5DB", borderRadius: 8, padding: "10px 12px", fontSize: 15, background: "#fff" };
const label: React.CSSProperties = { fontSize: 13, color: "#374151", display: "block", marginBottom: 6, fontWeight: 500 };

export function PromissorySimulator() {
  const [vehicles, setVehicles] = useState<api.Vehicle[]>([]);
  const [vehicleId, setVehicleId] = useState("");
  const [priceText, setPriceText] = useState("");
  const [downText, setDownText] = useState("");      // vazio = entrada mínima da loja
  const [targetText, setTargetText] = useState("");
  const [sim, setSim] = useState<Simulation | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [plateText, setPlateText] = useState("");

  useEffect(() => { api.listVehicles({ status: "stock", pageSize: 200 }).then((r) => setVehicles(r.items)).catch(() => setVehicles([])); }, []);
  const vehicle = vehicles.find((v) => v.id === vehicleId);
  // Placa digitada: acha a moto do estoque (separa motos do mesmo modelo)
  const plateKey = plateText.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const plateMatch = plateKey.length === 7 ? vehicles.find((v) => (v.plate ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "") === plateKey) : undefined;
  const changePlate = (text: string) => {
    const t = text.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 8);
    setPlateText(t);
    const key = t.replace(/-/g, "");
    const found = key.length === 7 ? vehicles.find((v) => (v.plate ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "") === key) : undefined;
    if (found) setVehicleId(found.id);
    else if (vehicle) setVehicleId("");
  };
  const chooseVehicle = (id: string) => {
    setVehicleId(id);
    const v = vehicles.find((x) => x.id === id);
    setPlateText(v?.plate ? v.plate.toUpperCase() : "");
  };
  const price = vehicle ? Number(vehicle.price) : parse(priceText);
  const down = downText.trim() ? parse(downText) : undefined;
  const target = targetText.trim() ? parse(targetText) : undefined;

  // Recalcula sozinho a cada mudança (com uma pequena espera enquanto digita)
  useEffect(() => {
    setError("");
    if (!(price > 0)) { setSim(null); return; }
    const t = setTimeout(() => {
      const q = new URLSearchParams({ vehiclePrice: String(price) });
      if (down !== undefined && Number.isFinite(down)) q.set("downPayment", String(down));
      if (target !== undefined && target > 0) q.set("targetInstallment", String(target));
      request<Simulation>(`/interest-rates/simulate?${q}`).then(setSim).catch((e) => { setSim(null); setError(e instanceof Error ? e.message : "Não foi possível simular."); });
    }, 350);
    return () => clearTimeout(t);
  }, [price, down, target]);

  // Valor digitado com placa de fora do estoque: a placa vai no texto do cliente mesmo assim
  const vehicleName = vehicle ? vehicleLabel(vehicle) : plateKey ? `Placa ${plateText}` : "";
  const summary = useMemo(() => {
    if (!sim) return "";
    const o = sim.best;
    if (!o) return "";
    return [
      vehicleName ? `*${vehicleName}*` : null,
      `Valor: ${brl(sim.vehiclePrice)}`,
      `Entrada: ${brl(sim.downPayment)}`,
      `Restante em ${o.installments}x de ${brl(o.installmentValue)} na promissória`,
      `Total: ${brl(sim.downPayment + o.total)}`,
    ].filter(Boolean).join("\n");
  }, [sim, vehicleName]);
  const copy = async () => { try { await navigator.clipboard.writeText(summary); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* sem permissão */ } };

  return (
    <div className="size-full overflow-auto" style={{ background: "var(--background)" }}>
      <div className="px-6 py-4" style={{ background: "#fff", borderBottom: "1px solid var(--border)" }}>
        <div className="flex items-center gap-3">
          <div className="flex items-center justify-center rounded-lg" style={{ width: 36, height: 36, background: "#EBF2FA", color: "#185FA5" }}><Calculator size={18} /></div>
          <div>
            <h2>Simular promissória</h2>
            <p style={{ fontSize: 13, color: "#6B7280" }}>Coloque quanto o cliente quer pagar por mês e veja em quantas vezes fica.</p>
          </div>
        </div>
      </div>

      <div className="p-6" style={{ maxWidth: 880, margin: "0 auto" }}>
        <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", alignItems: "start" }}>
          {/* ===== Dados ===== */}
          <div className="p-5 space-y-4" style={card}>
            <div>
              <label style={label}>Placa</label>
              <input value={plateText} onChange={(e) => changePlate(e.target.value)} placeholder="ABC1D23" maxLength={8}
                style={{ ...input, textTransform: "uppercase", letterSpacing: 1.5, fontWeight: 600 }} />
              {plateKey.length === 7 && (
                <p style={{ fontSize: 12, marginTop: 4, color: plateMatch ? "#27500A" : "#6B7280" }}>
                  {plateMatch ? `✓ ${vehicleLabel(plateMatch)}` : "Nenhum veículo do estoque com essa placa. Digite o valor abaixo."}
                </p>
              )}
            </div>
            <div>
              <label style={label}>Veículo</label>
              <select value={vehicleId} onChange={(e) => chooseVehicle(e.target.value)} style={input}>
                <option value="">Digitar o valor</option>
                {vehicles.map((v) => <option key={v.id} value={v.id}>{vehicleLabel(v)} · {brl(Number(v.price))}</option>)}
              </select>
            </div>
            {!vehicle && (
              <div>
                <label style={label}>Valor do veículo</label>
                <input value={priceText} onChange={(e) => setPriceText(maskMoney(e.target.value))} inputMode="decimal" placeholder="Ex.: 23.900" style={input} />
              </div>
            )}
            <div>
              <label style={label}>Entrada</label>
              <input value={downText} onChange={(e) => setDownText(maskMoney(e.target.value))} inputMode="decimal"
                placeholder={sim?.minDownPayment ? `${brl(sim.minDownPayment)} (mínimo da loja)` : "Valor da entrada"} style={input} />
              <p style={{ fontSize: 12, color: "#6B7280", marginTop: 4 }}>
                {sim?.minDownPercent ? `Entrada mínima da loja: ${sim.minDownPercent}% (${brl(sim.minDownPayment)}). Em branco, usa o mínimo.` : "Dinheiro, PIX, cartão ou troca."}
              </p>
            </div>
            <div>
              <label style={label}>Parcela que o cliente quer pagar</label>
              <input value={targetText} onChange={(e) => setTargetText(maskMoney(e.target.value))} inputMode="decimal" placeholder="Ex.: 600" style={{ ...input, borderColor: "#185FA5", borderWidth: 2 }} />
            </div>
          </div>

          {/* ===== Resultado ===== */}
          <div className="space-y-3">
            {error && <div className="rounded-lg px-3 py-2" style={{ background: "#FEE2E2", color: "#991B1B", fontSize: 13 }}>{error}</div>}
            {!sim && !error && <div className="p-5" style={{ ...card, color: "#6B7280", fontSize: 14 }}>Escolha o veículo (ou digite o valor) para simular.</div>}
            {sim && (
              <>
                <div className="p-4" style={{ ...card, fontSize: 14 }}>
                  <div className="flex justify-between"><span style={{ color: "#6B7280" }}>Valor do veículo</span><b>{brl(sim.vehiclePrice)}</b></div>
                  <div className="flex justify-between"><span style={{ color: "#6B7280" }}>Entrada</span><b>{brl(sim.downPayment)}</b></div>
                  <div className="flex justify-between"><span style={{ color: "#6B7280" }}>Fica na promissória</span><b>{brl(sim.financed)}</b></div>
                  {sim.belowMinimum && (
                    <p className="flex items-center gap-1.5 mt-2" style={{ fontSize: 12, color: "#B45309" }}><AlertTriangle size={14} /> Entrada abaixo do mínimo da loja ({brl(sim.minDownPayment)}).</p>
                  )}
                </div>

                {sim.targetInstallment != null && sim.best && (
                  <div className="p-5" style={{ ...card, background: "#EAF3DE", border: "1px solid #27500A" }}>
                    <p style={{ fontSize: 13, color: "#27500A", fontWeight: 600 }}>✓ Cabe na parcela de {brl(sim.targetInstallment)}</p>
                    <p style={{ fontSize: 28, fontWeight: 700, color: "#14320A", margin: "4px 0" }}>{sim.best.installments}x de {brl(sim.best.installmentValue)}</p>
                    <p style={{ fontSize: 13, color: "#27500A" }}>Promissórias: {brl(sim.best.total)} · Total da venda: {brl(sim.downPayment + sim.best.total)}</p>
                    <button onClick={copy} className="mt-3 flex items-center gap-2 px-3 py-2 rounded-lg" style={{ background: "#27500A", color: "#fff", fontSize: 13, fontWeight: 500 }}>
                      {copied ? <><Check size={15} /> Copiado</> : <><Copy size={15} /> Copiar para mandar ao cliente</>}
                    </button>
                  </div>
                )}

                {sim.targetInstallment != null && !sim.best && (
                  <div className="p-5" style={{ ...card, background: "#FEF3C7", border: "1px solid #B45309" }}>
                    <p style={{ fontSize: 14, color: "#92400E", fontWeight: 600 }}>Não cabe em {brl(sim.targetInstallment)} com essa entrada</p>
                    <p style={{ fontSize: 13, color: "#92400E", marginTop: 4 }}>
                      No prazo máximo ({sim.options[sim.options.length - 1]?.installments}x), a parcela fica {brl(sim.options[sim.options.length - 1]?.installmentValue ?? 0)}.
                    </p>
                    {sim.neededDownPayment != null && sim.neededDownPayment < sim.vehiclePrice && (
                      <>
                        <p style={{ fontSize: 14, color: "#92400E", marginTop: 8 }}>Para caber, a entrada precisa ser de <b>{brl(sim.neededDownPayment)}</b>.</p>
                        <button onClick={() => setDownText(String(sim.neededDownPayment))} className="mt-2 px-3 py-2 rounded-lg" style={{ background: "#B45309", color: "#fff", fontSize: 13, fontWeight: 500 }}>
                          Usar essa entrada
                        </button>
                      </>
                    )}
                  </div>
                )}

                <div style={{ ...card, overflow: "hidden" }}>
                  <div className="px-4 py-2" style={{ fontSize: 13, fontWeight: 600, color: "#374151", borderBottom: "1px solid #EEF0F3" }}>Todas as opções</div>
                  <div style={{ maxHeight: 320, overflowY: "auto" }}>
                    {sim.options.map((o) => {
                      const isBest = sim.best?.installments === o.installments;
                      return (
                        <div key={o.installments} className="flex items-center justify-between px-4 py-2" style={{
                          fontSize: 14, borderBottom: "1px solid #F3F4F6",
                          background: isBest ? "#EAF3DE" : "transparent",
                          color: sim.targetInstallment != null && !o.fits ? "#9CA3AF" : "#111827",
                        }}>
                          <span style={{ fontWeight: isBest ? 700 : 500 }}>{o.installments}x de {brl(o.installmentValue)}</span>
                          <span style={{ fontSize: 12, color: "#6B7280" }}>total {brl(o.total)}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
