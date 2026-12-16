import { useCallback, useEffect, useRef, useState } from "react";
import { Search, Plus, Phone, Mail, Edit2, Trash2, X, Tag, Loader2, ChevronLeft, ChevronRight } from "lucide-react";
import * as api from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { CustomerDetail } from "./CustomerDetail";

const HOW_MET_OPTIONS = [
  "Indicação", "Instagram", "Facebook", "WhatsApp", "Site",
  "OLX", "Webmotors", "Passando na loja", "Google", "Outro",
];

const GENDER_OPTIONS = ["Masculino", "Feminino", "Outro", "Prefiro não informar"];

const TAG_OPTIONS = [
  "Comprador frequente", "Indicador", "Financiado", "À vista",
  "VIP", "Primeira compra", "Interessado em troca",
];

const TAG_COLORS: Record<string, { bg: string; color: string }> = {
  "Comprador frequente": { bg: "#EAF3DE", color: "#27500A" },
  "VIP": { bg: "#EDE9FE", color: "#7C3AED" },
  "Indicador": { bg: "#EBF2FA", color: "#185FA5" },
  "Financiado": { bg: "#FEF3C7", color: "#D97706" },
  "À vista": { bg: "#EAF3DE", color: "#27500A" },
  "Primeira compra": { bg: "#F4F6F9", color: "#6B7280" },
  "Interessado em troca": { bg: "#FEE2E2", color: "#DC2626" },
};

function age(birthDate: string): number {
  const diff = Date.now() - new Date(birthDate).getTime();
  return Math.floor(diff / (1000 * 60 * 60 * 24 * 365.25));
}

const onlyDigits = (v: string) => v.replace(/\D/g, "");

function maskDocument(v: string) {
  const d = onlyDigits(v).slice(0, 14);
  if (d.length <= 11) {
    return d.replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d{1,2})$/, "$1-$2");
  }
  return d.replace(/^(\d{2})(\d)/, "$1.$2").replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1/$2").replace(/(\d{4})(\d)/, "$1-$2");
}

function maskCep(v: string) {
  const d = onlyDigits(v).slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

function maskPhone(v: string) {
  const d = onlyDigits(v);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 3)} ${d.slice(3, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return v;
}

interface AddressParts { cep: string; street: string; number: string; complement: string; district: string; city: string; state: string; }
const EMPTY_ADDRESS: AddressParts = { cep: "", street: "", number: "", complement: "", district: "", city: "", state: "" };

/** Junta as partes no texto salvo no cadastro (é o que sai no contrato) */
function joinAddress(a: AddressParts): string {
  const line1 = [a.street.trim(), [a.number.trim(), a.complement.trim()].filter(Boolean).join(" - ")].filter(Boolean).join(", ");
  const cityUf = [a.city.trim(), a.state.trim()].filter(Boolean).join("/");
  const cep = onlyDigits(a.cep).length === 8 ? `CEP ${maskCep(a.cep)}` : "";
  return [line1, a.district.trim(), cityUf, cep].filter(Boolean).join(", ");
}

/** Separa um endereço salvo por joinAddress; se não reconhecer, deixa tudo no logradouro */
function splitAddress(text: string | null | undefined): AddressParts {
  if (!text) return { ...EMPTY_ADDRESS };
  const m = text.match(/^(.+?), ([^,]*?)(?: - ([^,]*))?, ([^,]+), ([^,/]+)\/([A-Z]{2})(?:, CEP (\d{5}-\d{3}))?$/);
  if (!m) return { ...EMPTY_ADDRESS, street: text };
  return { street: m[1], number: m[2] ?? "", complement: m[3] ?? "", district: m[4], city: m[5], state: m[6], cep: m[7] ?? "" };
}

export function Customers() {
  const auth = useAuth();
  const canDelete = auth.user?.role === "owner" || auth.user?.role === "admin";
  const [customers, setCustomers] = useState<api.Customer[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [modal, setModal] = useState<api.Customer | "new" | null>(null);
  // Ficha aberta (clique na linha)
  const [detail, setDetail] = useState<api.Customer | null>(null);
  // Páginas de 100 clientes
  const PAGE_SIZE = 100;
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const topRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setTimeout(() => { setDebouncedSearch(search); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const fetchCustomers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listCustomers({ search: debouncedSearch || undefined, page, pageSize: PAGE_SIZE });
      setCustomers(res.items);
      setTotal(res.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao carregar clientes");
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, page]);

  const goTo = (p: number) => {
    setPage(Math.min(Math.max(1, p), pages));
    topRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  };

  useEffect(() => { fetchCustomers(); }, [fetchCustomers]);

  const handleDelete = async (c: api.Customer) => {
    if (!window.confirm(`Remover ${c.name}?`)) return;
    try {
      await api.deleteCustomer(c.id);
      fetchCustomers();
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "Erro ao remover cliente");
    }
  };

  return (
    <div className="size-full flex flex-col overflow-hidden" style={{ background: "var(--background)" }}>
      <div className="px-6 py-4 flex-shrink-0" style={{ background: "#fff", borderBottom: "0.5px solid rgba(0,0,0,0.08)" }}>
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <h2>Clientes</h2>
            <span className="px-2 py-0.5 rounded-full" style={{ background: "#EBF2FA", color: "#185FA5", fontSize: 12, fontWeight: 500 }}>{total}</span>
          </div>
          <button onClick={() => setModal("new")} className="px-4 py-2 rounded-lg flex items-center gap-2"
            style={{ background: "#185FA5", color: "#fff", fontSize: 13 }}>
            <Plus size={16} /> Novo Cliente
          </button>
        </div>
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ background: "#F4F6F9" }}>
          <Search size={16} style={{ color: "#9CA3AF" }} />
          <input type="text" placeholder="Buscar por nome, CPF, telefone ou e-mail..."
            value={search} onChange={(e) => setSearch(e.target.value)}
            className="flex-1 bg-transparent outline-none" style={{ fontSize: 13 }} />
        </div>
      </div>

      {error && (
        <div className="px-6 pt-4">
          <div className="rounded-lg px-4 py-3 flex items-center justify-between" style={{ background: "#FEE2E2", color: "#991B1B", fontSize: 13 }}>
            <span>{error}</span>
            <button onClick={fetchCustomers} style={{ fontWeight: 500 }}>Tentar novamente</button>
          </div>
        </div>
      )}

      <div ref={topRef} className="flex-1 overflow-auto px-6 py-4">
        <div className="rounded-xl overflow-hidden" style={{ background: "#fff", border: "0.5px solid rgba(0,0,0,0.08)" }}>
          <table className="w-full" style={{ borderCollapse: "collapse" }}>
            <thead style={{ background: "#F9FAFB", borderBottom: "0.5px solid rgba(0,0,0,0.08)" }}>
              <tr>
                {["Nome", "Documento", "Contato", "Origem", "Tags", "Cadastro", "Ações"].map(h => (
                  <th key={h} className="text-left px-4 py-3" style={{ fontSize: 12, color: "#6B7280", fontWeight: 500 }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {!loading && customers.length === 0 && (
                <tr><td colSpan={7} style={{ padding: "32px 16px", textAlign: "center", fontSize: 13, color: "#9CA3AF" }}>Nenhum cliente encontrado.</td></tr>
              )}
              {customers.map((c, i) => (
                <tr key={c.id} onClick={() => setDetail(c)} className="cursor-pointer hover:bg-gray-50" title="Abrir ficha do cliente"
                  style={{ borderBottom: i < customers.length - 1 ? "0.5px solid rgba(0,0,0,0.06)" : "none" }}>
                  <td className="px-4 py-3">
                    <div style={{ fontSize: 13, fontWeight: 500, color: "#374151" }}>{c.name}</div>
                    {c.birthDate && (
                      <div style={{ fontSize: 11, color: "#9CA3AF" }}>{age(c.birthDate)} anos</div>
                    )}
                  </td>
                  <td className="px-4 py-3" style={{ fontSize: 13, color: "#6B7280" }}>{c.document ?? "—"}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col gap-1">
                      {c.phone && <div className="flex items-center gap-1.5"><Phone size={12} style={{ color: "#9CA3AF" }} /><span style={{ fontSize: 12 }}>{c.phone}</span></div>}
                      {c.email && <div className="flex items-center gap-1.5"><Mail size={12} style={{ color: "#9CA3AF" }} /><span style={{ fontSize: 12 }}>{c.email}</span></div>}
                      {!c.phone && !c.email && <span style={{ fontSize: 12, color: "#9CA3AF" }}>—</span>}
                    </div>
                  </td>
                  <td className="px-4 py-3" style={{ fontSize: 13, color: "#6B7280" }}>{c.howMet ?? "—"}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {c.tags?.slice(0, 2).map(tag => {
                        const style = TAG_COLORS[tag] ?? { bg: "#F4F6F9", color: "#6B7280" };
                        return (
                          <span key={tag} className="px-2 py-0.5 rounded-full" style={{ fontSize: 11, fontWeight: 500, background: style.bg, color: style.color }}>
                            {tag}
                          </span>
                        );
                      })}
                      {(c.tags?.length ?? 0) > 2 && (
                        <span style={{ fontSize: 11, color: "#9CA3AF" }}>+{c.tags.length - 2}</span>
                      )}
                      {(!c.tags || c.tags.length === 0) && <span style={{ fontSize: 12, color: "#9CA3AF" }}>—</span>}
                    </div>
                  </td>
                  <td className="px-4 py-3" style={{ fontSize: 13, color: "#6B7280" }}>{new Date(c.createdAt).toLocaleDateString("pt-BR")}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                      <button onClick={() => setModal(c)} className="p-1.5 rounded" style={{ color: "#6B7280", background: "#F4F6F9" }}><Edit2 size={13} /></button>
                      {canDelete && <button onClick={() => handleDelete(c)} className="p-1.5 rounded" style={{ color: "#DC2626", background: "#FEE2E2" }}><Trash2 size={13} /></button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 mt-4">
            <span style={{ fontSize: 13, color: "#6B7280" }}>
              Mostrando {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} de {total.toLocaleString("pt-BR")} clientes
            </span>
            {pages > 1 && (
              <div className="flex items-center gap-1">
                <button onClick={() => goTo(page - 1)} disabled={page === 1 || loading} className="flex items-center gap-1 px-3 py-1.5 rounded-lg"
                  style={{ fontSize: 13, background: "#fff", border: "0.5px solid rgba(0,0,0,0.12)", color: page === 1 ? "#D1D5DB" : "#374151" }}>
                  <ChevronLeft size={15} /> Anterior
                </button>
                {pageList(page, pages).map((p, i) => p === 0
                  ? <span key={`g${i}`} style={{ padding: "0 4px", color: "#9CA3AF" }}>…</span>
                  : <button key={p} onClick={() => goTo(p)} disabled={loading} className="px-3 py-1.5 rounded-lg"
                      style={{ fontSize: 13, minWidth: 36, fontWeight: p === page ? 600 : 400, background: p === page ? "#185FA5" : "#fff", color: p === page ? "#fff" : "#374151", border: p === page ? "none" : "0.5px solid rgba(0,0,0,0.12)" }}>
                      {p}
                    </button>)}
                <button onClick={() => goTo(page + 1)} disabled={page === pages || loading} className="flex items-center gap-1 px-3 py-1.5 rounded-lg"
                  style={{ fontSize: 13, background: "#fff", border: "0.5px solid rgba(0,0,0,0.12)", color: page === pages ? "#D1D5DB" : "#374151" }}>
                  Próxima <ChevronRight size={15} />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {detail && (
        <CustomerDetail customer={detail} onClose={() => setDetail(null)} onEdit={() => setModal(detail)} />
      )}

      {modal !== null && (
        <CustomerModal key={modal === "new" ? "new" : modal.id}
          initial={modal === "new" ? null : modal}
          onClose={() => setModal(null)}
          onSaved={async () => {
            const id = modal === "new" ? null : modal.id;
            setModal(null); fetchCustomers();
            // Ficha aberta: mostra os dados novos
            if (id && detail?.id === id) setDetail(await api.getCustomer(id).catch(() => detail));
          }} />
      )}
    </div>
  );
}

/** Números das páginas com "…": 1 … 4 5 6 … 30 (0 = reticências) */
function pageList(page: number, pages: number): number[] {
  const set = new Set([1, pages, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pages));
  const sorted = [...set].sort((a, b) => a - b);
  const out: number[] = [];
  sorted.forEach((p, i) => { if (i && p - sorted[i - 1] > 1) out.push(0); out.push(p); });
  return out;
}

const inputStyle = { border: "0.5px solid rgba(0,0,0,0.12)", fontSize: 13, outline: "none" as const, background: "#FAFAFA" };

function CustomerModal({ initial, onClose, onSaved }: { initial: api.Customer | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(initial?.name ?? "");
  const [document, setDocument] = useState(initial?.document ?? "");
  const [rg, setRg] = useState(initial?.rg ?? "");
  const [phone, setPhone] = useState(initial?.phone ?? "");
  const [email, setEmail] = useState(initial?.email ?? "");
  // Contato de recado: outra pessoa/telefone para falar com o cliente
  const [altContactName, setAltContactName] = useState(initial?.altContactName ?? "");
  const [altPhone, setAltPhone] = useState(initial?.altPhone ?? "");
  const [addr, setAddr] = useState<AddressParts>(() => splitAddress(initial?.address));
  const setAddrField = (field: keyof AddressParts, value: string) => setAddr(prev => ({ ...prev, [field]: value }));
  const numberRef = useRef<HTMLInputElement>(null);
  // Consulta automática do CPF/CNPJ e do CEP
  const [docStatus, setDocStatus] = useState<{ kind: "loading" | "ok" | "warn" | "error"; text: string } | null>(null);
  const [cepStatus, setCepStatus] = useState<{ kind: "loading" | "error"; text: string } | null>(null);
  const lastDocLookup = useRef(onlyDigits(initial?.document ?? ""));
  const lastCepLookup = useRef(onlyDigits(splitAddress(initial?.address).cep));
  const [birthDate, setBirthDate] = useState(
    initial?.birthDate ? initial.birthDate.split("T")[0] : ""
  );
  const [gender, setGender] = useState(initial?.gender ?? "");
  const [howMet, setHowMet] = useState(initial?.howMet ?? "");
  const [selectedTags, setSelectedTags] = useState<string[]>(initial?.tags ?? []);
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDocumentChange = async (value: string) => {
    const masked = maskDocument(value);
    setDocument(masked);
    const digits = onlyDigits(masked);
    if (digits.length !== 11 && digits.length !== 14) { setDocStatus(null); return; }
    if (digits === lastDocLookup.current) return;
    lastDocLookup.current = digits;
    setDocStatus({ kind: "loading", text: digits.length === 11 ? "Consultando CPF..." : "Consultando CNPJ..." });
    try {
      const r = await api.lookupDocument(digits);
      if (lastDocLookup.current !== digits) return; // digitou outro documento enquanto buscava
      if (r.existingCustomer) {
        setDocStatus({ kind: "warn", text: `Já existe um cliente com esse documento: ${r.existingCustomer.name}` });
        return;
      }
      if (r.name) setName(r.name);
      if (r.birthDate) setBirthDate(r.birthDate);
      if (r.phone) setPhone(prev => prev || maskPhone(r.phone!));
      if (r.email) setEmail(prev => prev || r.email!);
      if (r.address) {
        const a = r.address;
        setAddr(prev => (prev.street || prev.cep ? prev : { cep: maskCep(a.cep), street: a.street, number: a.number, complement: a.complement, district: a.district, city: a.city, state: a.state }));
        lastCepLookup.current = onlyDigits(a.cep);
      }
      const situation = r.situation?.toUpperCase();
      const irregular = situation && !["REGULAR", "ATIVA"].includes(situation);
      setDocStatus(irregular
        ? { kind: "warn", text: `Atenção: situação na Receita é ${situation}` }
        : { kind: "ok", text: `Dados preenchidos pela Receita${situation ? ` (${situation})` : ""}` });
    } catch (e) {
      if (lastDocLookup.current !== digits) return;
      lastDocLookup.current = ""; // deixa tentar de novo
      setDocStatus({ kind: "error", text: e instanceof Error ? e.message : "Não foi possível consultar." });
    }
  };

  const handleCepChange = async (value: string) => {
    const masked = maskCep(value);
    setAddrField("cep", masked);
    const digits = onlyDigits(masked);
    if (digits.length !== 8) { setCepStatus(null); return; }
    if (digits === lastCepLookup.current) return;
    lastCepLookup.current = digits;
    setCepStatus({ kind: "loading", text: "Buscando endereço..." });
    try {
      const r = await api.lookupCep(digits);
      if (lastCepLookup.current !== digits) return;
      setAddr(prev => ({ ...prev, street: r.street || prev.street, district: r.district || prev.district, city: r.city, state: r.state }));
      setCepStatus(null);
      numberRef.current?.focus();
    } catch (e) {
      if (lastCepLookup.current !== digits) return;
      lastCepLookup.current = "";
      setCepStatus({ kind: "error", text: e instanceof Error ? e.message : "CEP não encontrado." });
    }
  };

  const toggleTag = (tag: string) =>
    setSelectedTags(prev => prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]);

  const handleSubmit = async () => {
    if (!name.trim()) { setError("Nome é obrigatório"); return; }
    setSaving(true);
    setError(null);
    try {
      const payload: api.CustomerInput = {
        name: name.trim(),
        document: document || undefined,
        rg: rg.trim() || undefined,
        phone: phone || undefined,
        email: email || undefined,
        // Na edição manda "" para poder apagar o recado
        altContactName: initial ? altContactName.trim() : altContactName.trim() || undefined,
        altPhone: initial ? altPhone : altPhone || undefined,
        address: joinAddress(addr) || undefined,
        birthDate: birthDate || undefined,
        gender: gender || undefined,
        howMet: howMet || undefined,
        tags: selectedTags,
        notes: notes || undefined,
      };
      if (initial) await api.updateCustomer(initial.id, payload);
      else await api.createCustomer(payload);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao salvar");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 flex items-center justify-center z-50" style={{ background: "rgba(0,0,0,0.5)" }}
      onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-h-[90vh] overflow-y-auto" style={{ background: "#fff", borderRadius: 16, maxWidth: 540, margin: 16 }}>
        <div className="flex items-center justify-between px-6 py-4 sticky top-0"
          style={{ background: "#fff", borderBottom: "0.5px solid rgba(0,0,0,0.08)", zIndex: 1 }}>
          <h3>{initial ? "Editar cliente" : "Novo cliente"}</h3>
          <button onClick={onClose} style={{ color: "#6B7280" }}><X size={20} /></button>
        </div>

        <div className="px-6 py-5 space-y-5">
          {error && <div className="rounded-lg px-3 py-2" style={{ background: "#FEE2E2", color: "#991B1B", fontSize: 13 }}>{error}</div>}

          {/* Dados pessoais */}
          <div>
            <p style={{ fontSize: 12, fontWeight: 600, color: "#9CA3AF", textTransform: "uppercase", letterSpacing: 1, marginBottom: 12 }}>Dados pessoais</p>
            <div className="flex flex-col gap-3">
              <div>
                <label style={{ fontSize: 13, color: "#374151", display: "block", marginBottom: 6 }}>CPF / CNPJ</label>
                <div className="relative">
                  <input placeholder="Digite o CPF ou CNPJ para preencher sozinho" value={document} inputMode="numeric"
                    onChange={(e) => handleDocumentChange(e.target.value)}
                    className="w-full rounded-lg px-3 py-2.5" style={inputStyle} />
                  {docStatus?.kind === "loading" && <Loader2 size={16} className="animate-spin absolute right-3 top-3" style={{ color: "#185FA5" }} />}
                </div>
                {docStatus && <StatusLine status={docStatus} />}
              </div>
              <div>
                <label style={{ fontSize: 13, color: "#374151", display: "block", marginBottom: 6 }}>Nome completo *</label>
                <input placeholder="Nome completo" value={name} onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg px-3 py-2.5" style={inputStyle} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label style={{ fontSize: 13, color: "#374151", display: "block", marginBottom: 6 }}>RG / IE</label>
                  <input placeholder="RG ou inscrição estadual" value={rg} onChange={(e) => setRg(e.target.value)}
                    className="w-full rounded-lg px-3 py-2.5" style={inputStyle} />
                </div>
                <div>
                  <label style={{ fontSize: 13, color: "#374151", display: "block", marginBottom: 6 }}>Data de nascimento</label>
                  <input type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)}
                    className="w-full rounded-lg px-3 py-2.5" style={inputStyle} />
                </div>
              </div>
              <div>
                <label style={{ fontSize: 13, color: "#374151", display: "block", marginBottom: 6 }}>Gênero</label>
                <select value={gender} onChange={(e) => setGender(e.target.value)}
                  className="w-full rounded-lg px-3 py-2.5" style={{ ...inputStyle, background: "#fff" }}>
                  <option value="">Selecionar</option>
                  {GENDER_OPTIONS.map(g => <option key={g} value={g}>{g}</option>)}
                </select>
              </div>
            </div>
          </div>

          {/* Contato */}
          <div>
            <p style={{ fontSize: 12, fontWeight: 600, color: "#9CA3AF", textTransform: "uppercase", letterSpacing: 1, marginBottom: 12 }}>Contato</p>
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label style={{ fontSize: 13, color: "#374151", display: "block", marginBottom: 6 }}>Telefone</label>
                  <input placeholder="(11) 9 9999-9999" value={phone} onChange={(e) => setPhone(e.target.value)}
                    className="w-full rounded-lg px-3 py-2.5" style={inputStyle} />
                </div>
                <div>
                  <label style={{ fontSize: 13, color: "#374151", display: "block", marginBottom: 6 }}>E-mail</label>
                  <input type="email" placeholder="nome@email.com" value={email} onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-lg px-3 py-2.5" style={inputStyle} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label style={{ fontSize: 13, color: "#374151", display: "block", marginBottom: 6 }}>Contato de recado</label>
                  <input placeholder="Nome (ex.: Maria, esposa)" value={altContactName} onChange={(e) => setAltContactName(e.target.value)}
                    className="w-full rounded-lg px-3 py-2.5" style={inputStyle} />
                </div>
                <div>
                  <label style={{ fontSize: 13, color: "#374151", display: "block", marginBottom: 6 }}>Telefone do recado</label>
                  <input placeholder="(85) 9 9999-9999" value={altPhone} onChange={(e) => setAltPhone(e.target.value)} inputMode="tel"
                    className="w-full rounded-lg px-3 py-2.5" style={inputStyle} />
                </div>
              </div>
            </div>
          </div>

          {/* Endereço */}
          <div>
            <p style={{ fontSize: 12, fontWeight: 600, color: "#9CA3AF", textTransform: "uppercase", letterSpacing: 1, marginBottom: 12 }}>Endereço</p>
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label style={{ fontSize: 13, color: "#374151", display: "block", marginBottom: 6 }}>CEP</label>
                  <div className="relative">
                    <input placeholder="00000-000" value={addr.cep} inputMode="numeric" onChange={(e) => handleCepChange(e.target.value)}
                      className="w-full rounded-lg px-3 py-2.5" style={inputStyle} />
                    {cepStatus?.kind === "loading" && <Loader2 size={16} className="animate-spin absolute right-3 top-3" style={{ color: "#185FA5" }} />}
                  </div>
                </div>
                <div className="col-span-2">
                  <label style={{ fontSize: 13, color: "#374151", display: "block", marginBottom: 6 }}>Rua</label>
                  <input placeholder="Rua, avenida..." value={addr.street} onChange={(e) => setAddrField("street", e.target.value)}
                    className="w-full rounded-lg px-3 py-2.5" style={inputStyle} />
                </div>
              </div>
              {cepStatus?.kind === "error" && <StatusLine status={cepStatus} />}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label style={{ fontSize: 13, color: "#374151", display: "block", marginBottom: 6 }}>Número</label>
                  <input ref={numberRef} placeholder="Nº" value={addr.number} onChange={(e) => setAddrField("number", e.target.value)}
                    className="w-full rounded-lg px-3 py-2.5" style={inputStyle} />
                </div>
                <div className="col-span-2">
                  <label style={{ fontSize: 13, color: "#374151", display: "block", marginBottom: 6 }}>Complemento</label>
                  <input placeholder="Apto, bloco, referência" value={addr.complement} onChange={(e) => setAddrField("complement", e.target.value)}
                    className="w-full rounded-lg px-3 py-2.5" style={inputStyle} />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label style={{ fontSize: 13, color: "#374151", display: "block", marginBottom: 6 }}>Bairro</label>
                  <input placeholder="Bairro" value={addr.district} onChange={(e) => setAddrField("district", e.target.value)}
                    className="w-full rounded-lg px-3 py-2.5" style={inputStyle} />
                </div>
                <div>
                  <label style={{ fontSize: 13, color: "#374151", display: "block", marginBottom: 6 }}>Cidade</label>
                  <input placeholder="Cidade" value={addr.city} onChange={(e) => setAddrField("city", e.target.value)}
                    className="w-full rounded-lg px-3 py-2.5" style={inputStyle} />
                </div>
                <div>
                  <label style={{ fontSize: 13, color: "#374151", display: "block", marginBottom: 6 }}>UF</label>
                  <input placeholder="CE" maxLength={2} value={addr.state} onChange={(e) => setAddrField("state", e.target.value.toUpperCase())}
                    className="w-full rounded-lg px-3 py-2.5" style={inputStyle} />
                </div>
              </div>
            </div>
          </div>

          {/* Como conheceu */}
          <div>
            <p style={{ fontSize: 12, fontWeight: 600, color: "#9CA3AF", textTransform: "uppercase", letterSpacing: 1, marginBottom: 12 }}>Como conheceu a loja</p>
            <div className="flex flex-wrap gap-2">
              {HOW_MET_OPTIONS.map(opt => (
                <button key={opt} onClick={() => setHowMet(howMet === opt ? "" : opt)}
                  className="px-3 py-1.5 rounded-lg"
                  style={{
                    fontSize: 12,
                    border: howMet === opt ? "1px solid #185FA5" : "0.5px solid rgba(0,0,0,0.1)",
                    background: howMet === opt ? "#EBF2FA" : "#FAFAFA",
                    color: howMet === opt ? "#185FA5" : "#6B7280",
                  }}>
                  {howMet === opt ? "✓ " : ""}{opt}
                </button>
              ))}
            </div>
          </div>

          {/* Tags */}
          <div>
            <p style={{ fontSize: 12, fontWeight: 600, color: "#9CA3AF", textTransform: "uppercase", letterSpacing: 1, marginBottom: 12 }}>
              <Tag size={11} style={{ display: "inline", marginRight: 4 }} />Tags
            </p>
            <div className="flex flex-wrap gap-2">
              {TAG_OPTIONS.map(tag => {
                const active = selectedTags.includes(tag);
                const style = TAG_COLORS[tag] ?? { bg: "#F4F6F9", color: "#6B7280" };
                return (
                  <button key={tag} onClick={() => toggleTag(tag)}
                    className="px-3 py-1.5 rounded-lg"
                    style={{
                      fontSize: 12,
                      border: active ? `1px solid ${style.color}` : "0.5px solid rgba(0,0,0,0.1)",
                      background: active ? style.bg : "#FAFAFA",
                      color: active ? style.color : "#6B7280",
                    }}>
                    {active ? "✓ " : ""}{tag}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Observações */}
          <div>
            <p style={{ fontSize: 12, fontWeight: 600, color: "#9CA3AF", textTransform: "uppercase", letterSpacing: 1, marginBottom: 12 }}>Observações internas</p>
            <textarea placeholder="Notas sobre o cliente (visíveis apenas para você)" rows={3}
              value={notes} onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg px-3 py-2.5"
              style={{ ...inputStyle, resize: "vertical" as const }} />
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4" style={{ borderTop: "0.5px solid rgba(0,0,0,0.08)" }}>
          <button onClick={onClose} className="px-5 py-2 rounded-lg"
            style={{ border: "0.5px solid rgba(0,0,0,0.1)", fontSize: 13, color: "#374151" }}>Cancelar</button>
          <button onClick={handleSubmit} disabled={saving} className="px-6 py-2 rounded-lg"
            style={{ background: "#185FA5", color: "#fff", fontSize: 13, fontWeight: 500, opacity: saving ? 0.7 : 1 }}>
            {saving ? "Salvando..." : initial ? "Salvar" : "Cadastrar"}
          </button>
        </div>
      </div>
    </div>
  );
}
function StatusLine({ status }: { status: { kind: "loading" | "ok" | "warn" | "error"; text: string } }) {
  const color = { loading: "#6B7280", ok: "#27500A", warn: "#D97706", error: "#DC2626" }[status.kind];
  return <p style={{ fontSize: 12, color, marginTop: 6 }}>{status.text}</p>;
}
