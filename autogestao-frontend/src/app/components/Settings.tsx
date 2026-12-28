import { useCallback, useEffect, useRef, useState } from "react";
import {
  Store, Percent, FileText, Plug, UserCircle, Users, Upload, Trash2, Plus, Check, X, Pencil,
  CheckCircle2, AlertCircle, Eye, EyeOff, Image as ImageIcon, Lock, MessageCircle, Instagram, Facebook, Youtube, Music2, Globe,
  BarChart3,
} from "lucide-react";
import { ReportsTab } from "./ReportsTab";
import * as s from "../../lib/settings-api";
import * as wa from "../../lib/whatsapp-api";
import * as meta from "../../lib/meta-api";
import { launchEmbeddedSignup, loadSdk } from "../../lib/meta-embedded-signup";
import { useAuth } from "../../lib/auth-context";
import { usePlan } from "../../lib/plan-context";
import { navItems, sellerNavItems } from "./Sidebar";
import { maskMoney, parseMoney, moneyInputText } from "../../lib/money";

type Tab = "loja" | "usuarios" | "juros" | "fiscal" | "integracoes" | "relatorios" | "conta";

const BLUE = "#185FA5";
const card: React.CSSProperties = { background: "#fff", border: "1px solid var(--border, rgba(0,0,0,0.08))", borderRadius: 12, padding: 20 };
const inputStyle: React.CSSProperties = { width: "100%", border: "0.5px solid rgba(0,0,0,0.15)", borderRadius: 8, padding: "8px 10px", fontSize: 13, background: "#fff" };
const labelStyle: React.CSSProperties = { fontSize: 12, color: "#4B5563", fontWeight: 500, display: "block", marginBottom: 4 };
const primaryBtn: React.CSSProperties = { background: BLUE, color: "#fff", fontSize: 13, fontWeight: 500, borderRadius: 8, padding: "8px 16px" };
const ghostBtn: React.CSSProperties = { border: "0.5px solid rgba(0,0,0,0.15)", fontSize: 13, borderRadius: 8, padding: "7px 14px", background: "#fff" };

const msg = (e: unknown) => (e instanceof Error ? e.message : "Algo deu errado. Tente de novo.");
const onlyDigits = (v: string) => v.replace(/\D/g, "");
const truncPct = (v: number) => Math.floor(v * 100) / 100;
const pct = (v: number) => truncPct(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function maskCnpj(v: string) {
  const d = onlyDigits(v).slice(0, 14);
  return d.replace(/^(\d{2})(\d)/, "$1.$2").replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1/$2").replace(/(\d{4})(\d)/, "$1-$2");
}
function maskPhone(v: string) {
  const d = onlyDigits(v).slice(0, 11);
  if (d.length <= 10) return d.replace(/^(\d{2})(\d)/, "($1) $2").replace(/(\d{4})(\d)/, "$1-$2");
  return d.replace(/^(\d{2})(\d)/, "($1) $2").replace(/(\d{5})(\d)/, "$1-$2");
}
function maskCep(v: string) {
  return onlyDigits(v).slice(0, 8).replace(/^(\d{5})(\d)/, "$1-$2");
}

// ---------- Pequenos componentes ----------
function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label style={{ display: "block" }}>
      <span style={labelStyle}>{label}</span>
      {children}
      {hint && <span style={{ fontSize: 11, color: "#9CA3AF", marginTop: 3, display: "block" }}>{hint}</span>}
    </label>
  );
}

function Notice({ kind, text, onClose }: { kind: "ok" | "error"; text: string; onClose?: () => void }) {
  const ok = kind === "ok";
  return (
    <div className="flex items-center gap-2" style={{
      background: ok ? "#ECFDF5" : "#FEF2F2", color: ok ? "#047857" : "#B91C1C",
      border: `1px solid ${ok ? "#A7F3D0" : "#FECACA"}`, borderRadius: 8, padding: "8px 12px", fontSize: 13,
    }}>
      {ok ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
      <span style={{ flex: 1 }}>{text}</span>
      {onClose && <button onClick={onClose} aria-label="Fechar"><X size={14} /></button>}
    </div>
  );
}

function useNotice() {
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const show = (kind: "ok" | "error", text: string) => {
    setNotice({ kind, text });
    window.clearTimeout(timer.current);
    if (kind === "ok") timer.current = window.setTimeout(() => setNotice(null), 3500);
  };
  const el = notice ? <Notice kind={notice.kind} text={notice.text} onClose={() => setNotice(null)} /> : null;
  return { show, el };
}

function SectionTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <h3 style={{ fontSize: 15, fontWeight: 600 }}>{title}</h3>
      {subtitle && <p style={{ fontSize: 13, color: "#6B7280", marginTop: 2 }}>{subtitle}</p>}
    </div>
  );
}

// =====================================================================
export function Settings({ onNavigate }: { onNavigate?: (page: string) => void }) {
  const auth = useAuth();
  const plan = usePlan();
  const [data, setData] = useState<s.SettingsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const d = await s.getSettings();
      setData(d);
      setTab((t) => t ?? (d.canEdit && !(auth.user?.pages && !auth.user.pages.includes("settings")) ? "loja" : "conta"));
    } catch (e) {
      setError(msg(e));
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const onSaved = (d: s.SettingsData) => {
    setData(d);
    auth.refresh(); // atualiza o nome da loja/usuário no menu lateral
  };

  const tabs: { id: Tab; label: string; icon: typeof Store; managerOnly?: boolean }[] = [
    { id: "loja", label: "Loja", icon: Store, managerOnly: true },
    { id: "juros", label: "Promissórias e comissão", icon: Percent },
    { id: "fiscal", label: "Nota fiscal", icon: FileText, managerOnly: true },
    { id: "integracoes", label: "Integrações", icon: Plug, managerOnly: true },
    { id: "usuarios", label: "Usuários", icon: Users, managerOnly: true },
    { id: "relatorios", label: "Relatórios", icon: BarChart3, managerOnly: true },
    { id: "conta", label: "Minha conta", icon: UserCircle },
  ];
  // A aba de nota fiscal só aparece se o plano tiver NF-e
  // Acesso escolhido pelo dono sem "Configurações da loja": fica só a Minha conta
  const onlyAccount = !!auth.user?.pages && !auth.user.pages.includes("settings");
  const visibleTabs = tabs.filter((t) => (onlyAccount ? t.id === "conta" : (!t.managerOnly || data?.canEdit) && (t.id !== "fiscal" || plan.has("nfe"))));

  return (
    <div className="size-full flex flex-col overflow-hidden" style={{ background: "var(--background)" }}>
      <div className="px-6 pt-4 flex-shrink-0" style={{ background: "#fff", borderBottom: "1px solid var(--border)" }}>
        <h2>Configurações</h2>
        <p style={{ fontSize: 13, color: "#6B7280", marginTop: 2 }}>
          {data?.canEdit ? "Dados da loja, juros, nota fiscal e sua conta" : "Seus dados de acesso e a tabela de juros"}
        </p>
        <div className="flex gap-1 mt-3" style={{ overflowX: "auto" }}>
          {visibleTabs.map((t) => {
            const active = tab === t.id;
            return (
              <button key={t.id} onClick={() => setTab(t.id)} className="flex items-center gap-2"
                style={{
                  padding: "10px 14px", fontSize: 13, whiteSpace: "nowrap", flexShrink: 0,
                  color: active ? BLUE : "#6B7280", fontWeight: active ? 600 : 400,
                  borderBottom: `2px solid ${active ? BLUE : "transparent"}`,
                }}>
                <t.icon size={15} /> {t.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex-1 overflow-auto p-6">
        <div style={{ maxWidth: 860, margin: "0 auto" }}>
          {error && <Notice kind="error" text={error} />}
          {!data && !error && <p style={{ fontSize: 13, color: "#6B7280" }}>Carregando...</p>}
          {data && tab === "loja" && <StoreTab data={data} onSaved={onSaved} />}
          {data && tab === "juros" && <InterestTab canEdit={data.canEdit} store={data.dealership} onSaved={onSaved} />}
          {data && tab === "fiscal" && data.fiscal && <FiscalTab fiscal={data.fiscal} onSaved={onSaved} />}
          {data && tab === "integracoes" && <IntegrationsTab data={data} onNavigate={onNavigate} onGo={setTab} has={plan.has} />}
          {data && tab === "usuarios" && <UsersTab me={data.me} onNavigate={onNavigate} />}
          {data && tab === "relatorios" && <ReportsTab />}
          {data && tab === "conta" && <AccountTab data={data} onSaved={onSaved} />}
        </div>
      </div>
    </div>
  );
}

// =========================== Loja ===========================
function StoreTab({ data, onSaved }: { data: s.SettingsData; onSaved: (d: s.SettingsData) => void }) {
  const d = data.dealership;
  const [form, setForm] = useState({
    name: d.name, cnpj: maskCnpj(d.cnpj ?? ""), phone: maskPhone(d.phone ?? ""),
    city: d.city ?? "", state: d.state ?? "", primaryColor: d.primaryColor ?? BLUE,
    street: d.street ?? "", number: d.number ?? "", district: d.district ?? "", zip: maskCep(d.zip ?? ""),
    slug: d.slug,
  });
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<"logo" | "cover" | null>(null);
  const auth = useAuth();
  const isOwner = auth.user?.role === "owner";
  const siteUrl = `${window.location.origin}/loja/${form.slug}`;
  const n = useNotice();
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  const save = async () => {
    setSaving(true);
    try {
      onSaved(await s.updateStore({
        name: form.name, cnpj: onlyDigits(form.cnpj), phone: onlyDigits(form.phone),
        city: form.city, state: form.state.toUpperCase(), primaryColor: form.primaryColor,
        street: form.street, number: form.number, district: form.district, zip: onlyDigits(form.zip),
        ...(form.slug !== d.slug ? { slug: form.slug } : {}),
      }));
      n.show("ok", form.slug !== d.slug ? "Dados salvos. O endereço do site mudou: o link antigo parou de funcionar." : "Dados da loja salvos.");
      if (form.slug !== d.slug) auth.refresh();
    } catch (e) { n.show("error", msg(e)); } finally { setSaving(false); }
  };

  const sendImage = async (kind: "logo" | "cover", file?: File) => {
    if (!file) return;
    setUploading(kind);
    try {
      onSaved(await s.uploadStoreImage(kind, file));
      n.show("ok", kind === "logo" ? "Logo atualizada." : "Capa atualizada.");
    } catch (e) { n.show("error", msg(e)); } finally { setUploading(null); }
  };

  const removeImage = async (kind: "logo" | "cover") => {
    if (!confirm(kind === "logo" ? "Remover a logo?" : "Remover a capa?")) return;
    try { onSaved(await s.removeStoreImage(kind)); } catch (e) { n.show("error", msg(e)); }
  };

  return (
    <div className="flex flex-col gap-4">
      {n.el}
      <div style={card}>
        <SectionTitle title="Dados da loja" subtitle="Aparecem no sistema, no site, no contrato de venda e nas promissórias" />
        <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
          <Field label="Nome da loja"><input style={inputStyle} value={form.name} onChange={set("name")} /></Field>
          <Field label="CNPJ"><input style={inputStyle} value={form.cnpj} placeholder="00.000.000/0000-00"
            onChange={(e) => setForm({ ...form, cnpj: maskCnpj(e.target.value) })} /></Field>
          <Field label="Telefone"><input style={inputStyle} value={form.phone} placeholder="(00) 00000-0000"
            onChange={(e) => setForm({ ...form, phone: maskPhone(e.target.value) })} /></Field>
          <Field label="CEP"><input style={inputStyle} value={form.zip} placeholder="00000-000" onChange={(e) => setForm({ ...form, zip: maskCep(e.target.value) })} /></Field>
          <Field label="Rua"><input style={inputStyle} value={form.street} onChange={set("street")} /></Field>
          <Field label="Número"><input style={inputStyle} value={form.number} onChange={set("number")} /></Field>
          <Field label="Bairro"><input style={inputStyle} value={form.district} onChange={set("district")} /></Field>
          <Field label="Cidade"><input style={inputStyle} value={form.city} onChange={set("city")} /></Field>
          <Field label="UF"><input style={inputStyle} value={form.state} maxLength={2} placeholder="SP"
            onChange={(e) => setForm({ ...form, state: e.target.value.toUpperCase() })} /></Field>
          <Field label="Endereço do site" hint={isOwner ? "Se mudar, o link antigo para de funcionar" : "Só o dono pode alterar"}>
            <div className="flex items-center rounded-lg" style={{ ...inputStyle, padding: 0, overflow: "hidden", background: isOwner ? "#fff" : "#F9FAFB" }}>
              <span style={{ fontSize: 12, color: "#9CA3AF", padding: "0 0 0 10px", whiteSpace: "nowrap" }}>{window.location.host}/loja/</span>
              <input style={{ border: "none", outline: "none", flex: 1, minWidth: 0, padding: "9px 10px 9px 2px", fontSize: 13, background: "transparent" }} value={form.slug} readOnly={!isOwner}
                onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9-]/g, "-").replace(/-{2,}/g, "-") })} />
            </div>
            <a href={siteUrl} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: "#185FA5", marginTop: 4, display: "inline-block" }}>Abrir meu site ↗</a>
          </Field>
        </div>
        <div className="flex items-end gap-3 mt-3">
          <Field label="Cor principal (site)">
            <div className="flex items-center gap-2">
              <input type="color" value={form.primaryColor} onChange={set("primaryColor")}
                style={{ width: 40, height: 34, border: "none", background: "none", padding: 0, cursor: "pointer" }} />
              <input style={{ ...inputStyle, width: 110 }} value={form.primaryColor} onChange={set("primaryColor")} />
            </div>
          </Field>
          <div style={{ flex: 1 }} />
          <button onClick={save} disabled={saving} style={{ ...primaryBtn, opacity: saving ? 0.6 : 1 }}>
            {saving ? "Salvando..." : "Salvar"}
          </button>
        </div>
      </div>

      <SocialCard data={data} onSaved={onSaved} />

      <div style={card}>
        <SectionTitle title="Logo e capa" subtitle="JPG, PNG ou WEBP de até 10 MB" />
        <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
          <ImageSlot label="Logo" url={d.logoUrl} square busy={uploading === "logo"}
            onPick={(f) => sendImage("logo", f)} onRemove={() => removeImage("logo")} />
          <ImageSlot label="Capa do site" url={d.coverUrl} busy={uploading === "cover"}
            onPick={(f) => sendImage("cover", f)} onRemove={() => removeImage("cover")} />
        </div>
      </div>
    </div>
  );
}

// WhatsApp e redes sociais: aparecem no site da loja e nas mensagens prontas do CRM
const SOCIAL_FIELDS: { key: keyof s.SocialLinks; label: string; icon: typeof Globe; placeholder: string; hint: string }[] = [
  { key: "whatsapp", label: "WhatsApp da loja", icon: MessageCircle, placeholder: "(85) 99999-8888", hint: "Número que atende os clientes. Os botões do site usam este." },
  { key: "instagram", label: "Instagram", icon: Instagram, placeholder: "@chronosauto ou o link", hint: "" },
  { key: "facebook", label: "Facebook", icon: Facebook, placeholder: "facebook.com/chronosauto", hint: "" },
  { key: "tiktok", label: "TikTok", icon: Music2, placeholder: "@chronosauto ou o link", hint: "" },
  { key: "youtube", label: "YouTube", icon: Youtube, placeholder: "@chronosauto ou o link", hint: "" },
  { key: "website", label: "Outro site", icon: Globe, placeholder: "www.seusite.com.br", hint: "Se a loja tiver outro site além deste." },
];
const socialView = (key: keyof s.SocialLinks, v?: string | null) => {
  if (!v) return "";
  if (key === "whatsapp") return maskPhone(v);
  if (key === "instagram" || key === "tiktok") return `@${v}`;
  return v;
};
const socialLink = (key: keyof s.SocialLinks, v?: string | null) => {
  if (!v) return null;
  return { whatsapp: `https://wa.me/55${v}`, instagram: `https://instagram.com/${v}`, facebook: `https://facebook.com/${v}`, tiktok: `https://tiktok.com/@${v}`, youtube: `https://youtube.com/${v}`, website: v }[key];
};

function SocialCard({ data, onSaved }: { data: s.SettingsData; onSaved: (d: s.SettingsData) => void }) {
  const links = data.dealership.socialLinks ?? {};
  const [form, setForm] = useState<Record<string, string>>(() => Object.fromEntries(SOCIAL_FIELDS.map((f) => [f.key, socialView(f.key, links[f.key])])));
  const [saving, setSaving] = useState(false);
  const n = useNotice();
  const save = async () => {
    setSaving(true);
    try {
      const d = await s.updateStore({ socialLinks: Object.fromEntries(SOCIAL_FIELDS.map((f) => [f.key, form[f.key]?.trim() || null])) });
      const saved = d.dealership.socialLinks ?? {};
      setForm(Object.fromEntries(SOCIAL_FIELDS.map((f) => [f.key, socialView(f.key, saved[f.key])])));
      onSaved(d);
      n.show("ok", "WhatsApp e redes sociais salvos. Já aparecem no seu site.");
    } catch (e) { n.show("error", msg(e)); } finally { setSaving(false); }
  };
  return (
    <div style={card}>
      {n.el}
      <SectionTitle title="WhatsApp e redes sociais" subtitle="Aparecem no seu site e podem ir nas mensagens prontas do CRM. Pode colar o link ou só o @." />
      <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
        {SOCIAL_FIELDS.map((f) => {
          const Icon = f.icon; const link = socialLink(f.key, links[f.key]);
          return (
            <Field key={f.key} label={f.label} hint={f.hint || undefined}>
              <div className="flex items-center gap-2">
                <span className="flex items-center justify-center" style={{ width: 34, height: 34, borderRadius: 8, background: "#F4F6F9", color: "#374151", flexShrink: 0 }}><Icon size={16} /></span>
                <input style={inputStyle} value={form[f.key] ?? ""} placeholder={f.placeholder}
                  onChange={(e) => setForm({ ...form, [f.key]: f.key === "whatsapp" ? maskPhone(e.target.value) : e.target.value })} />
                {link && <a href={link} target="_blank" rel="noreferrer" title="Abrir" style={{ fontSize: 12, color: BLUE, whiteSpace: "nowrap" }}>Abrir ↗</a>}
              </div>
            </Field>
          );
        })}
      </div>
      <div className="flex items-center justify-between mt-3 gap-3 flex-wrap">
        <p style={{ fontSize: 12, color: "#6B7280", maxWidth: 560 }}>
          Guardar os perfis aqui não traz as mensagens para o CRM sozinho. Para isso, conecte o WhatsApp oficial em <b>Integrações</b>.
        </p>
        <button onClick={save} disabled={saving} style={{ ...primaryBtn, opacity: saving ? 0.6 : 1 }}>{saving ? "Salvando..." : "Salvar redes"}</button>
      </div>
    </div>
  );
}

function ImageSlot({ label, url, square, busy, onPick, onRemove }: {
  label: string; url: string | null; square?: boolean; busy: boolean;
  onPick: (f?: File) => void; onRemove: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div>
      <span style={labelStyle}>{label}</span>
      <div className="flex items-center justify-center overflow-hidden"
        style={{ height: 130, width: square ? 130 : "100%", borderRadius: 10, background: "#F4F6F9", border: "1px dashed rgba(0,0,0,0.15)" }}>
        {url ? <img src={url} alt={label} style={{ width: "100%", height: "100%", objectFit: square ? "contain" : "cover" }} />
          : <ImageIcon size={28} style={{ color: "#9CA3AF" }} />}
      </div>
      <input ref={ref} type="file" accept="image/jpeg,image/png,image/webp" hidden
        onChange={(e) => { onPick(e.target.files?.[0]); e.target.value = ""; }} />
      <div className="flex gap-2 mt-2">
        <button onClick={() => ref.current?.click()} disabled={busy} className="flex items-center gap-1" style={ghostBtn}>
          <Upload size={14} /> {busy ? "Enviando..." : url ? "Trocar" : "Enviar"}
        </button>
        {url && <button onClick={onRemove} className="flex items-center gap-1" style={{ ...ghostBtn, color: "#B91C1C" }}><Trash2 size={14} /> Remover</button>}
      </div>
    </div>
  );
}

// =========================== Juros ===========================
type BandRow = { min: string; max: string; rate: string };

function InterestTab({ canEdit, store, onSaved }: { canEdit: boolean; store: s.StoreInfo; onSaved: (d: s.SettingsData) => void }) {
  const [bands, setBands] = useState<s.InterestBand[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null); // id ou "new"
  const [row, setRow] = useState<BandRow>({ min: "", max: "", rate: "" });
  const [busy, setBusy] = useState(false);
  const n = useNotice();

  useEffect(() => {
    s.listBands().then((b) => setBands(b.sort((a, c) => a.minInstallments - c.minInstallments))).catch((e) => n.show("error", msg(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startNew = () => {
    const lastMax = bands?.length ? Math.max(...bands.map((b) => b.maxInstallments)) : 0;
    setRow({ min: String(lastMax + 1), max: String(lastMax + 3), rate: "" });
    setEditing("new");
  };
  const startEdit = (b: s.InterestBand) => {
    setRow({ min: String(b.minInstallments), max: String(b.maxInstallments), rate: String(Number(b.rate)).replace(".", ",") });
    setEditing(b.id);
  };

  const save = async () => {
    const input = { minInstallments: parseInt(row.min, 10), maxInstallments: parseInt(row.max, 10), rate: Number(row.rate.replace(",", ".")) };
    if (!input.minInstallments || !input.maxInstallments || !Number.isFinite(input.rate) || row.rate.trim() === "") {
      n.show("error", "Preencha as parcelas (de / até) e a porcentagem.");
      return;
    }
    setBusy(true);
    try {
      const list = editing === "new" ? await s.createBand(input) : await s.updateBand(editing!, input);
      setBands(list);
      setEditing(null);
      n.show("ok", "Tabela de juros salva. Já vale para as próximas vendas.");
    } catch (e) { n.show("error", msg(e)); } finally { setBusy(false); }
  };

  const remove = async (b: s.InterestBand) => {
    if (!confirm(`Apagar a faixa de ${b.minInstallments}x a ${b.maxInstallments}x?`)) return;
    try { setBands(await s.deleteBand(b.id)); n.show("ok", "Faixa apagada."); } catch (e) { n.show("error", msg(e)); }
  };

  const preview = (() => {
    const max = parseInt(row.max, 10); const rate = Number(row.rate.replace(",", "."));
    return max > 0 && Number.isFinite(rate) && row.rate ? `${pct(rate / max)}% ao mês` : "—";
  })();

  const editRow = (
    <tr style={{ background: "#F8FBFF" }}>
      <td style={td}>
        <div className="flex items-center gap-1">
          <input style={{ ...inputStyle, width: 56 }} inputMode="numeric" value={row.min} onChange={(e) => setRow({ ...row, min: onlyDigits(e.target.value) })} />
          <span style={{ color: "#6B7280" }}>a</span>
          <input style={{ ...inputStyle, width: 56 }} inputMode="numeric" value={row.max} onChange={(e) => setRow({ ...row, max: onlyDigits(e.target.value) })} />
          <span style={{ color: "#6B7280" }}>x</span>
        </div>
      </td>
      <td style={td}>
        <div className="flex items-center gap-1">
          <input style={{ ...inputStyle, width: 80 }} inputMode="decimal" placeholder="Ex.: 95" value={row.rate}
            onChange={(e) => setRow({ ...row, rate: e.target.value.replace(/[^\d,.]/g, "") })} autoFocus />
          <span style={{ color: "#6B7280" }}>%</span>
        </div>
      </td>
      <td style={{ ...td, color: "#6B7280" }}>{preview}</td>
      <td style={{ ...td, textAlign: "right" }}>
        <div className="flex justify-end gap-1">
          <button onClick={save} disabled={busy} title="Salvar" style={{ ...iconBtn, background: BLUE, color: "#fff" }}><Check size={15} /></button>
          <button onClick={() => setEditing(null)} title="Cancelar" style={iconBtn}><X size={15} /></button>
        </div>
      </td>
    </tr>
  );

  return (
    <div className="flex flex-col gap-4">
      {n.el}
      <MinDownPaymentCard canEdit={canEdit} store={store} onSaved={onSaved} />
      <CommissionRulesCard canEdit={canEdit} store={store} onSaved={onSaved} />
      <HatTrickCard canEdit={canEdit} store={store} onSaved={onSaved} />
      <PresaleDeadlineCard canEdit={canEdit} store={store} onSaved={onSaved} />
      <div style={card}>
        <SectionTitle title="Juros das promissórias"
          subtitle="O juro é aplicado sobre o valor parcelado: total = valor × (1 + juros). O vendedor vê essa tabela na hora da venda." />
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ color: "#6B7280", textAlign: "left" }}>
                <th style={th}>Parcelas</th><th style={th}>Juros total</th><th style={th}>Equivale a</th><th style={th}></th>
              </tr>
            </thead>
            <tbody>
              {bands === null && <tr><td style={td} colSpan={4}>Carregando...</td></tr>}
              {bands?.map((b) => editing === b.id ? <FragmentRow key={b.id}>{editRow}</FragmentRow> : (
                <tr key={b.id} style={{ borderTop: "1px solid rgba(0,0,0,0.06)" }}>
                  <td style={td}><strong>{b.minInstallments}x</strong> a <strong>{b.maxInstallments}x</strong></td>
                  <td style={td}>{pct(Number(b.rate))}%</td>
                  <td style={{ ...td, color: "#6B7280" }}>{pct(Number(b.rate) / b.maxInstallments)}% ao mês</td>
                  <td style={{ ...td, textAlign: "right" }}>
                    {canEdit && editing === null && (
                      <div className="flex justify-end gap-1">
                        <button onClick={() => startEdit(b)} title="Editar" style={iconBtn}><Pencil size={14} /></button>
                        <button onClick={() => remove(b)} title="Apagar" style={{ ...iconBtn, color: "#B91C1C" }}><Trash2 size={14} /></button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {editing === "new" && editRow}
            </tbody>
          </table>
        </div>
        {canEdit ? (
          editing === null && (
            <button onClick={startNew} className="flex items-center gap-1 mt-3" style={ghostBtn}>
              <Plus size={14} /> Adicionar faixa (ex.: 19x a 21x)
            </button>
          )
        ) : (
          <p className="flex items-center gap-1 mt-3" style={{ fontSize: 12, color: "#6B7280" }}>
            <Lock size={13} /> Só o dono ou o administrador pode mudar a tabela.
          </p>
        )}
        <p style={{ fontSize: 12, color: "#9CA3AF", marginTop: 12 }}>
          Exemplo: faixa de 4x a 6x com 40% → R$ 10.000,00 parcelado vira R$ 14.000,00. Para quantidades de parcelas fora da tabela,
          o dono pode digitar o juros na hora da venda.
        </p>
      </div>
    </div>
  );
}

const FragmentRow = ({ children }: { children: React.ReactNode }) => <>{children}</>;
const th: React.CSSProperties = { padding: "8px 10px", fontWeight: 500, fontSize: 12 };
const td: React.CSSProperties = { padding: "10px" };
const iconBtn: React.CSSProperties = { width: 30, height: 30, borderRadius: 8, border: "0.5px solid rgba(0,0,0,0.12)", display: "inline-flex", alignItems: "center", justifyContent: "center", background: "#fff" };

// =========================== Nota fiscal ===========================
function FiscalTab({ fiscal, onSaved }: { fiscal: s.FiscalInfo; onSaved: (d: s.SettingsData) => void }) {
  const [form, setForm] = useState({
    token: "", cnpj: maskCnpj(fiscal.cnpj ?? ""), ambiente: (fiscal.ambiente ?? "homologacao") as "homologacao" | "producao",
    inscricaoEstadual: fiscal.inscricaoEstadual ?? "", regimeTributario: fiscal.regimeTributario ? String(fiscal.regimeTributario) : "1",
    logradouro: fiscal.logradouro ?? "", numero: fiscal.numero ?? "", bairro: fiscal.bairro ?? "",
    municipio: fiscal.municipio ?? "", uf: fiscal.uf ?? "", cep: maskCep(fiscal.cep ?? ""),
  });
  const [showToken, setShowToken] = useState(false);
  const [saving, setSaving] = useState(false);
  const n = useNotice();
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });

  const save = async () => {
    if (form.ambiente === "producao" && !confirm("Em PRODUÇÃO as notas têm valor fiscal de verdade. Confirmar?")) return;
    setSaving(true);
    try {
      onSaved(await s.updateFiscal({
        ...form, token: form.token.trim() || undefined, cnpj: onlyDigits(form.cnpj),
        regimeTributario: Number(form.regimeTributario), uf: form.uf.toUpperCase(),
        inscricaoEstadual: form.inscricaoEstadual || undefined,
      }));
      setForm((f) => ({ ...f, token: "" }));
      n.show("ok", "Configuração da nota fiscal salva.");
    } catch (e) { n.show("error", msg(e)); } finally { setSaving(false); }
  };

  return (
    <div className="flex flex-col gap-4">
      {n.el}
      <div style={card}>
        <SectionTitle title="Nota fiscal (Focus NFe)" subtitle="Dados usados para emitir as notas de entrada e saída dos veículos" />
        <div className="flex items-center gap-2 mb-4" style={{
          fontSize: 13, padding: "8px 12px", borderRadius: 8,
          background: fiscal.configured ? "#ECFDF5" : "#FFFBEB", color: fiscal.configured ? "#047857" : "#92400E",
        }}>
          {fiscal.configured ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          {fiscal.configured
            ? `Conectado — ambiente de ${fiscal.ambiente === "producao" ? "produção" : "homologação (testes)"}`
            : "Ainda não configurado. Pegue o token no painel da Focus NFe."}
        </div>

        <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
          <Field label="Token da Focus NFe" hint={fiscal.configured ? "Deixe em branco para manter o atual" : undefined}>
            <div style={{ position: "relative" }}>
              <input style={{ ...inputStyle, paddingRight: 34 }} type={showToken ? "text" : "password"} autoComplete="off"
                value={form.token} onChange={set("token")} placeholder={fiscal.configured ? "•••••••• (guardado)" : "Cole o token aqui"} />
              <button type="button" onClick={() => setShowToken(!showToken)} style={{ position: "absolute", right: 8, top: 8, color: "#6B7280" }}
                aria-label="Mostrar token">{showToken ? <EyeOff size={16} /> : <Eye size={16} />}</button>
            </div>
          </Field>
          <Field label="Ambiente">
            <select style={inputStyle} value={form.ambiente} onChange={set("ambiente")}>
              <option value="homologacao">Homologação (testes)</option>
              <option value="producao">Produção (notas reais)</option>
            </select>
          </Field>
          <Field label="CNPJ"><input style={inputStyle} value={form.cnpj} onChange={(e) => setForm({ ...form, cnpj: maskCnpj(e.target.value) })} /></Field>
          <Field label="Inscrição estadual"><input style={inputStyle} value={form.inscricaoEstadual} onChange={set("inscricaoEstadual")} /></Field>
          <Field label="Regime tributário">
            <select style={inputStyle} value={form.regimeTributario} onChange={set("regimeTributario")}>
              <option value="1">Simples Nacional</option>
              <option value="2">Simples Nacional – excesso de sublimite</option>
              <option value="3">Regime normal</option>
            </select>
          </Field>
          <Field label="CEP"><input style={inputStyle} value={form.cep} placeholder="00000-000" onChange={(e) => setForm({ ...form, cep: maskCep(e.target.value) })} /></Field>
          <Field label="Rua"><input style={inputStyle} value={form.logradouro} onChange={set("logradouro")} /></Field>
          <Field label="Número"><input style={inputStyle} value={form.numero} onChange={set("numero")} /></Field>
          <Field label="Bairro"><input style={inputStyle} value={form.bairro} onChange={set("bairro")} /></Field>
          <Field label="Cidade"><input style={inputStyle} value={form.municipio} onChange={set("municipio")} /></Field>
          <Field label="UF"><input style={inputStyle} value={form.uf} maxLength={2} onChange={(e) => setForm({ ...form, uf: e.target.value.toUpperCase() })} /></Field>
        </div>
        <div className="flex justify-end mt-4">
          <button onClick={save} disabled={saving} style={{ ...primaryBtn, opacity: saving ? 0.6 : 1 }}>{saving ? "Salvando..." : "Salvar"}</button>
        </div>
      </div>
    </div>
  );
}

// =========================== Integrações ===========================
function IntegrationsTab({ data, onNavigate, onGo, has }: {
  data: s.SettingsData; onNavigate?: (p: string) => void; onGo: (t: Tab) => void; has: (f: "nfe" | "renave" | "assistant" | "chat") => boolean;
}) {
  const i = data.integrations;
  const notInPlan = { ok: false, text: "Não faz parte do seu plano", action: onNavigate ? { label: "Ver planos", run: () => onNavigate("plans") } : undefined };
  const all = [
    {
      name: "Nota fiscal (Focus NFe)", ok: i.nfe.configured,
      text: i.nfe.configured ? `Conectado (${i.nfe.ambiente === "producao" ? "produção" : "homologação"})` : "Não configurado",
      action: { label: "Configurar", run: () => onGo("fiscal") },
    },
    {
      name: "RENAVE", ok: !!i.renave?.active,
      text: i.renave ? `${i.renave.partner ?? "Parceiro"} — ${i.renave.active ? "ativo" : i.renave.status}` : "Não configurado",
      action: onNavigate ? { label: "Abrir RENAVE", run: () => onNavigate("renave") } : undefined,
    },
    {
      name: "Assistente de IA", ok: i.assistant.enabled,
      text: i.assistant.enabled ? "Ligada" : "Desligada — falta a ANTHROPIC_API_KEY no .env do backend",
    },
    {
      name: "Consulta de placa", ok: i.plateLookup.enabled,
      text: i.plateLookup.enabled ? "Ligada" : "Desligada — falta o PLACAS_API_TOKEN no .env do backend",
    },
    {
      name: "Chat com clientes", ok: i.chat.provider !== "demo",
      text: i.chat.provider === "demo" ? "Modo demonstração" : `Conectado (${i.chat.provider})`,
    },
  ];
  const FEATURE_OF: Record<string, "nfe" | "renave" | "assistant" | "chat" | undefined> = {
    "Nota fiscal (Focus NFe)": "nfe", RENAVE: "renave", "Assistente de IA": "assistant", "Chat com clientes": "chat",
  };
  const items = all.map((it) => {
    const f = FEATURE_OF[it.name];
    return f && !has(f) ? { ...it, ...notInPlan } : it;
  });
  return (
    <div className="flex flex-col gap-4">
    <WhatsappCard />
    <MetaCard />
    <div style={card}>
      <SectionTitle title="Integrações" subtitle="O que está ligado no sistema. Chaves secretas ficam só no servidor, nunca aparecem aqui." />
      <div className="flex flex-col">
        {items.map((it) => (
          <div key={it.name} className="flex items-center gap-3" style={{ padding: "12px 0", borderTop: "1px solid rgba(0,0,0,0.06)" }}>
            <span style={{ width: 10, height: 10, borderRadius: 99, background: it.ok ? "#10B981" : "#D1D5DB", flexShrink: 0 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 500 }}>{it.name}</div>
              <div style={{ fontSize: 12, color: "#6B7280" }}>{it.text}</div>
            </div>
            {it.action && <button onClick={it.action.run} style={ghostBtn}>{it.action.label}</button>}
          </div>
        ))}
      </div>
    </div>
    </div>
  );
}

// Facebook e Instagram: lead do formulário dos anúncios e mensagem do direct viram lead no CRM
function MetaCard() {
  const [p, setP] = useState<meta.MetaPageInfo | null>(null);
  const [editing, setEditing] = useState(false);
  const [pageId, setPageId] = useState(""), [token, setToken] = useState(""), [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false), [copied, setCopied] = useState("");
  const n = useNotice();
  const load = () => meta.getMetaPage().then((x) => { setP(x); setPageId(x.pageId ?? ""); if (!x.pageId) setEditing(true); }).catch((e) => n.show("error", msg(e)));
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const copy = async (label: string, v?: string) => { if (!v) return; try { await navigator.clipboard.writeText(v); setCopied(label); setTimeout(() => setCopied(""), 1500); } catch { n.show("error", "Não foi possível copiar."); } };
  const save = async () => {
    setBusy(true);
    try {
      const r = await meta.connectMetaPage({ pageId: pageId.trim(), accessToken: token.trim() || undefined, appSecret: secret.trim() || undefined });
      setP(r); setToken(""); setSecret("");
      if (r.connected) { setEditing(false); n.show("ok", `Página ${r.pageName ?? ""} conectada${r.instagramUsername ? ` (Instagram @${r.instagramUsername})` : ""}. Falta só cadastrar o webhook no painel da Meta.`); }
      else n.show("error", r.lastError ?? "Não foi possível conectar. Confira os dados.");
    } catch (e) { n.show("error", msg(e)); } finally { setBusy(false); }
  };
  const remove = async () => { if (!confirm("Desconectar o Facebook/Instagram? Os leads que já chegaram continuam no CRM.")) return; try { await meta.removeMetaPage(); setPageId(""); await load(); } catch (e) { n.show("error", msg(e)); } };
  const status = !p?.pageId ? ["Não conectado", "#9CA3AF"] : p.status === "connected" ? ["Conectado", "#10B981"] : p.status === "error" ? ["Com erro", "#DC2626"] : ["Aguardando", "#F59E0B"];
  const row = (label: string, value?: string, key?: string) => value ? (
    <div className="flex items-center gap-2" style={{ fontSize: 12, marginTop: 6 }}>
      <span style={{ color: "#6B7280", minWidth: 150 }}>{label}</span>
      <code style={{ background: "#F3F4F6", borderRadius: 6, padding: "3px 8px", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{value}</code>
      <button onClick={() => copy(key ?? label, value)} style={{ ...ghostBtn, padding: "3px 10px", fontSize: 12 }}>{copied === (key ?? label) ? "Copiado" : "Copiar"}</button>
    </div>
  ) : null;
  return (
    <div style={card}>
      {n.el}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <SectionTitle title="Facebook e Instagram" subtitle="Quem preencher o formulário de um anúncio ou mandar mensagem no direct da página/Instagram vira lead no CRM, com o vendedor do rodízio. As respostas são feitas pelo Instagram/Messenger." />
        <span className="flex items-center gap-2" style={{ fontSize: 13, fontWeight: 600, color: status[1] }}><span style={{ width: 9, height: 9, borderRadius: 99, background: status[1] }} />{status[0]}</span>
      </div>
      {p?.pageId && p.status === "connected" && (
        <div className="rounded-lg px-3 py-2 mb-3" style={{ background: "#ECFDF5", fontSize: 13, color: "#065F46" }}>
          <b>{p.pageName ?? `Página ${p.pageId}`}</b>{p.instagramUsername ? ` · Instagram @${p.instagramUsername}` : " · sem Instagram profissional ligado à página"}
          {p.lastWebhookAt ? ` · último aviso da Meta em ${new Date(p.lastWebhookAt).toLocaleString("pt-BR")}` : " · a Meta ainda não mandou nenhum aviso (cadastre o webhook)"}
        </div>
      )}
      {p?.lastError && p.status !== "connected" && <div className="rounded-lg px-3 py-2 mb-3" style={{ background: "#FEF2F2", fontSize: 13, color: "#991B1B" }}>{p.lastError}</div>}
      {editing ? (
        <div className="flex flex-col gap-3" style={{ maxWidth: 560 }}>
          <label style={{ fontSize: 12, color: "#6B7280" }}>ID da página do Facebook
            <input value={pageId} onChange={(e) => setPageId(e.target.value.replace(/\D/g, ""))} placeholder="Ex.: 104567890123456" style={{ ...inputStyle, marginTop: 4 }} /></label>
          <label style={{ fontSize: 12, color: "#6B7280" }}>Token de acesso da página (permanente){p?.pageId ? " — deixe vazio para manter o atual" : ""}
            <input value={token} onChange={(e) => setToken(e.target.value)} type="password" autoComplete="off" placeholder="EAAG..." style={{ ...inputStyle, marginTop: 4 }} /></label>
          {!p?.hasGlobalSecret && (
            <label style={{ fontSize: 12, color: "#6B7280" }}>Chave secreta do app (App secret){p?.hasAppSecret ? " — deixe vazio para manter a atual" : ""}
              <input value={secret} onChange={(e) => setSecret(e.target.value)} type="password" autoComplete="off" style={{ ...inputStyle, marginTop: 4 }} /></label>
          )}
          <div className="flex gap-2">
            <button onClick={save} disabled={busy || !pageId} style={{ ...primaryBtn, opacity: busy || !pageId ? 0.6 : 1 }}>{busy ? "Conectando..." : "Conectar e testar"}</button>
            {p?.pageId && <button onClick={() => setEditing(false)} style={ghostBtn}>Cancelar</button>}
          </div>
        </div>
      ) : (
        <div className="flex gap-2 flex-wrap">
          <button onClick={() => setEditing(true)} style={ghostBtn}>Trocar página ou token</button>
          <button onClick={remove} style={{ ...ghostBtn, color: "#DC2626" }}>Desconectar</button>
        </div>
      )}
      {p?.pageId && (
        <div className="rounded-lg px-3 py-3 mt-4" style={{ background: "#F9FAFB", border: "1px solid rgba(0,0,0,0.06)" }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 2 }}>Webhook no painel da Meta (app → Webhooks → objetos "Page" e "Instagram")</div>
          {row("URL de retorno", p.webhookUrl, "url")}
          {!p.usesGlobalToken && row("Token de verificação", p.verifyToken, "verify")}
          <div style={{ fontSize: 12, color: "#6B7280", marginTop: 8 }}>Em "Page" marque <b>leadgen</b> e <b>messages</b>; em "Instagram" marque <b>messages</b>.</div>
        </div>
      )}
    </div>
  );
}

// WhatsApp oficial (Meta): cada mensagem que chega vira lead no CRM
function WhatsappCard() {
  const [a, setA] = useState<wa.WhatsappAccount | null>(null);
  const [editing, setEditing] = useState(false);
  const [phoneNumberId, setPhoneNumberId] = useState(""), [wabaId, setWabaId] = useState(""), [token, setToken] = useState(""), [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false), [copied, setCopied] = useState("");
  const [es, setEs] = useState<wa.EmbeddedConfig | null>(null);
  const n = useNotice();
  const load = () => wa.getWhatsappAccount().then((x) => { setA(x); setPhoneNumberId(x.phoneNumberId ?? ""); setWabaId(x.wabaId ?? ""); if (!x.configured) setEditing(true); }).catch((e) => n.show("error", msg(e)));
  useEffect(() => { void load(); wa.getEmbeddedConfig().then(setEs).catch(() => setEs({ enabled: false })); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const oneClick = !!es?.enabled;
  // Com o botão disponível, a conexão manual fica escondida até a loja pedir
  useEffect(() => { if (es?.appId) loadSdk(es.appId, es.graphVersion || "v25.0").catch(() => undefined); }, [es?.appId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (oneClick && a && !a.configured) setEditing(false); }, [oneClick, a?.configured]); // eslint-disable-line react-hooks/exhaustive-deps
  // Botão "Conectar WhatsApp": a janela da Meta faz tudo, sem copiar códigos
  const connect = async () => {
    if (!es?.appId || !es.configId) return;
    setBusy(true);
    try {
      const r = await launchEmbeddedSignup({ appId: es.appId, configId: es.configId, graphVersion: es.graphVersion });
      const acc = await wa.connectEmbedded(r);
      setA(acc); setEditing(false);
      if (acc.status !== "connected") n.show("error", acc.lastError ?? "Não foi possível conectar. Tente de novo.");
      else n.show(acc.warning ? "error" : "ok", acc.warning ?? "WhatsApp conectado! As mensagens dos clientes já começam a cair no CRM.");
    } catch (e) { n.show("error", msg(e)); } finally { setBusy(false); }
  };
  const copy = async (label: string, v?: string) => { if (!v) return; try { await navigator.clipboard.writeText(v); setCopied(label); setTimeout(() => setCopied(""), 1500); } catch { n.show("error", "Não foi possível copiar."); } };
  const save = async () => {
    setBusy(true);
    try {
      const r = await wa.saveWhatsappAccount({ phoneNumberId: phoneNumberId.trim(), wabaId: wabaId.trim() || undefined, accessToken: token.trim() || undefined, appSecret: secret.trim() || undefined });
      setA(r); setToken(""); setSecret("");
      if (r.status === "connected") { setEditing(false); n.show("ok", "WhatsApp conectado! Agora cadastre o webhook no painel da Meta (passo abaixo)."); }
      else n.show("error", r.lastError ?? "Não foi possível conectar. Confira os dados.");
    } catch (e) { n.show("error", msg(e)); } finally { setBusy(false); }
  };
  const test = async () => { setBusy(true); try { const r = await wa.testWhatsappAccount(); setA(r); n.show(r.status === "connected" ? "ok" : "error", r.status === "connected" ? "Conexão com a Meta funcionando." : r.lastError ?? "Falhou."); } catch (e) { n.show("error", msg(e)); } finally { setBusy(false); } };
  const remove = async () => { if (!confirm("Desconectar o WhatsApp oficial? As mensagens já recebidas continuam no CRM.")) return; try { await wa.removeWhatsappAccount(); setToken(""); setSecret(""); await load(); } catch (e) { n.show("error", msg(e)); } };
  const status = !a?.configured ? ["Não conectado", "#9CA3AF"] : a.status === "connected" ? ["Conectado", "#10B981"] : a.status === "error" ? ["Com erro", "#DC2626"] : ["Aguardando teste", "#F59E0B"];
  return (
    <div style={card}>
      {n.el}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <SectionTitle title="WhatsApp oficial (Meta)" subtitle="Cada mensagem que chegar no WhatsApp da loja vira lead no CRM, e o vendedor responde de dentro do sistema." />
        <span className="flex items-center gap-2" style={{ fontSize: 13, fontWeight: 600, color: status[1] }}><span style={{ width: 9, height: 9, borderRadius: 99, background: status[1] }} />{status[0]}</span>
      </div>
      {a?.configured && a.status === "connected" && (
        <div className="rounded-lg px-3 py-2 mb-3" style={{ background: "#ECFDF5", fontSize: 13, color: "#065F46" }}>
          <b>{a.verifiedName ?? "Número conectado"}</b>{a.displayPhone ? ` · ${a.displayPhone}` : ""}
          {a.lastWebhookAt ? ` · último aviso da Meta em ${new Date(a.lastWebhookAt).toLocaleString("pt-BR")}` : a.connectMode === "embedded" ? " · esperando a primeira mensagem de cliente" : " · a Meta ainda não mandou nenhum aviso (cadastre o webhook)"}
        </div>
      )}
      {a?.lastError && a.status !== "connected" && <div className="rounded-lg px-3 py-2 mb-3" style={{ background: "#FEF2F2", fontSize: 13, color: "#991B1B" }}>{a.lastError}</div>}
      {a?.connectMode === "embedded" && a.tokenExpiresAt && new Date(a.tokenExpiresAt).getTime() - Date.now() < 10 * 86400000 && (
        <div className="rounded-lg px-3 py-2 mb-3" style={{ background: "#FFFBEB", fontSize: 13, color: "#92400E" }}>
          A autorização da Meta vence em {new Date(a.tokenExpiresAt).toLocaleDateString("pt-BR")}. Clique em <b>Reconectar WhatsApp</b> para renovar e não parar de receber mensagens.
        </div>
      )}
      {oneClick && !editing && (
        <div className="flex items-center gap-3 flex-wrap mb-3">
          <button onClick={connect} disabled={busy} style={{ ...primaryBtn, background: "#25D366", opacity: busy ? 0.6 : 1 }}>{busy ? "Conectando..." : !a?.configured ? "Conectar WhatsApp" : a.connectMode === "embedded" ? "Reconectar WhatsApp" : "Usar conexão com um clique"}</button>
          {!a?.configured && <span style={{ fontSize: 12, color: "#6B7280" }}>Abre uma janela da Meta: entre com o Facebook da loja, escolha ou cadastre o número e confirme o código que chega por SMS.</span>}
        </div>
      )}
      {oneClick && !a?.configured && (
        <button onClick={() => setEditing((v) => !v)} style={{ ...ghostBtn, fontSize: 12, marginBottom: editing ? 12 : 0 }}>{editing ? "Esconder conexão manual" : "Conectar manualmente (avançado)"}</button>
      )}
      {(oneClick && !a?.configured && !editing) ? null : a?.connectMode === "embedded" && !editing ? (
        <div className="flex gap-2 flex-wrap">
          <button onClick={test} disabled={busy} style={ghostBtn}>{busy ? "Testando..." : "Testar conexão"}</button>
          <button onClick={remove} style={{ ...ghostBtn, color: "#B91C1C" }}>Desconectar</button>
        </div>
      ) : editing ? (
        <>
          <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
            <Field label="Identificação do número (Phone number ID)" hint="Painel da Meta → WhatsApp → Configuração da API"><input style={inputStyle} name="wa-phone-number-id" autoComplete="off" inputMode="numeric" value={phoneNumberId} onChange={(e) => setPhoneNumberId(e.target.value.replace(/\D/g, ""))} placeholder="Só números" /></Field>
            <Field label="Identificação da conta (WABA ID)" hint="Opcional"><input style={inputStyle} name="wa-waba-id" autoComplete="off" inputMode="numeric" value={wabaId} onChange={(e) => setWabaId(e.target.value.replace(/\D/g, ""))} placeholder="Só números" /></Field>
            <Field label="Token de acesso permanente" hint={a?.configured ? "Em branco = mantém o atual" : "Do usuário do sistema (não use o token temporário de 24h)"}><input style={inputStyle} type="password" name="wa-access-token" autoComplete="new-password" data-lpignore="true" data-1p-ignore value={token} onChange={(e) => setToken(e.target.value)} placeholder={a?.configured ? "••••••••" : "EAA..."} /></Field>
            <Field label="Chave secreta do app (App Secret)" hint={a?.configured ? "Em branco = mantém a atual" : "Configurações do app → Básico"}><input style={inputStyle} type="password" name="wa-app-secret" autoComplete="new-password" data-lpignore="true" data-1p-ignore value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={a?.configured ? "••••••••" : ""} /></Field>
          </div>
          <div className="flex justify-end gap-2 mt-3">
            {a?.configured && <button onClick={() => setEditing(false)} style={ghostBtn}>Cancelar</button>}
            <button onClick={save} disabled={busy || !phoneNumberId} style={{ ...primaryBtn, opacity: busy || !phoneNumberId ? 0.6 : 1 }}>{busy ? "Conectando..." : "Salvar e testar"}</button>
          </div>
        </>
      ) : (
        <div className="flex gap-2 flex-wrap">
          <button onClick={test} disabled={busy} style={ghostBtn}>{busy ? "Testando..." : "Testar conexão"}</button>
          <button onClick={() => setEditing(true)} style={ghostBtn}>Alterar dados</button>
          <button onClick={remove} style={{ ...ghostBtn, color: "#B91C1C" }}>Desconectar</button>
        </div>
      )}
      {a?.configured && a.verifyToken && (
        <div className="rounded-lg p-3 mt-4" style={{ background: "#F9FAFB", border: "1px solid rgba(0,0,0,0.06)" }}>
          <p style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Cadastre no painel da Meta (WhatsApp → Configuração → Webhook)</p>
          {[["URL de retorno (Callback URL)", a.webhookUrl], ["Token de verificação (Verify token)", a.verifyToken]].map(([l, v]) => (
            <div key={l} className="flex items-center gap-2 mt-2 flex-wrap">
              <span style={{ fontSize: 12, color: "#6B7280", minWidth: 210 }}>{l}</span>
              <code style={{ fontSize: 12, background: "#fff", border: "1px solid rgba(0,0,0,0.08)", borderRadius: 6, padding: "4px 8px", flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{v}</code>
              <button onClick={() => copy(l!, v)} style={ghostBtn}>{copied === l ? "Copiado!" : "Copiar"}</button>
            </div>
          ))}
          <p style={{ fontSize: 12, color: "#6B7280", marginTop: 8 }}>Depois de salvar, clique em <b>Gerenciar</b> e marque o campo <b>messages</b>. Sem isso a Meta não manda as mensagens.</p>
        </div>
      )}
      {a?.configured && <SellerAlertBox a={a} onSaved={setA} />}
    </div>
  );
}

/** Aviso no WhatsApp dos vendedores quando um cliente do chat do site pede vendedor */
function SellerAlertBox({ a, onSaved }: { a: wa.WhatsappAccount; onSaved: (a: wa.WhatsappAccount) => void }) {
  const [template, setTemplate] = useState(a.sellerAlertTemplate ?? "");
  const [busy, setBusy] = useState(false);
  const n = useNotice();
  const save = async () => {
    setBusy(true);
    try { onSaved(await wa.saveSellerAlert(template.trim())); n.show("ok", template.trim() ? "Aviso dos vendedores ligado." : "Aviso dos vendedores desligado."); }
    catch (e) { n.show("error", msg(e)); } finally { setBusy(false); }
  };
  return (
    <div className="rounded-lg p-3 mt-4" style={{ background: "#F9FAFB", border: "1px solid rgba(0,0,0,0.06)" }}>
      {n.el}
      <p style={{ fontSize: 13, fontWeight: 600 }}>Avisar os vendedores no WhatsApp</p>
      <p style={{ fontSize: 12, color: "#6B7280", marginTop: 4 }}>
        Quando um cliente do chat do site clicar em “Falar com vendedor”, todos os vendedores ativos com telefone recebem um aviso.
        A Meta só deixa a loja mandar esse tipo de mensagem usando um <b>modelo aprovado</b>. Crie no Gerenciador do WhatsApp (Modelos de mensagem → Criar, categoria <b>Utilidade</b>, idioma <b>Português (BR)</b>) com 3 variáveis, por exemplo:
      </p>
      <code style={{ display: "block", whiteSpace: "pre-wrap", fontSize: 12, background: "#fff", border: "1px solid rgba(0,0,0,0.08)", borderRadius: 6, padding: "8px 10px", marginTop: 8 }}>
        {"Cliente esperando atendimento no site: {{1}}.\nO que ele procura: {{2}}.\nAtenda pelo sistema: {{3}}"}
      </code>
      <div className="flex items-end gap-2 mt-3 flex-wrap">
        <Field label="Nome do modelo aprovado" hint="Igual aparece na Meta. Em branco = desligado">
          <input style={inputStyle} value={template} onChange={(e) => setTemplate(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_"))} placeholder="aviso_vendedor" />
        </Field>
        <button onClick={save} disabled={busy} style={{ ...primaryBtn, opacity: busy ? 0.6 : 1 }}>{busy ? "Salvando..." : "Salvar"}</button>
      </div>
    </div>
  );
}

// =========================== Minha conta ===========================
const ROLE_NAMES = { owner: "Dono", admin: "Administrador", seller: "Vendedor" } as const;

function AccountTab({ data, onSaved }: { data: s.SettingsData; onSaved: (d: s.SettingsData) => void }) {
  const [name, setName] = useState(data.me.name);
  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });
  const [savingName, setSavingName] = useState(false);
  const [savingPw, setSavingPw] = useState(false);
  const n = useNotice();

  const saveName = async () => {
    setSavingName(true);
    try { onSaved(await s.updateMe(name)); n.show("ok", "Nome atualizado."); }
    catch (e) { n.show("error", msg(e)); } finally { setSavingName(false); }
  };

  const savePw = async () => {
    if (pw.next.length < 8) return n.show("error", "A nova senha precisa ter pelo menos 8 caracteres.");
    if (pw.next !== pw.confirm) return n.show("error", "A confirmação não bate com a nova senha.");
    setSavingPw(true);
    try {
      await s.changePassword(pw.current, pw.next);
      setPw({ current: "", next: "", confirm: "" });
      n.show("ok", "Senha trocada com sucesso.");
    } catch (e) { n.show("error", msg(e)); } finally { setSavingPw(false); }
  };

  return (
    <div className="flex flex-col gap-4">
      {n.el}
      <div style={card}>
        <SectionTitle title="Meus dados" />
        <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
          <Field label="Nome"><input style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="E-mail de acesso"><input style={{ ...inputStyle, background: "#F9FAFB", color: "#6B7280" }} value={data.me.email} readOnly /></Field>
          <Field label="Função"><input style={{ ...inputStyle, background: "#F9FAFB", color: "#6B7280" }} value={ROLE_NAMES[data.me.role]} readOnly /></Field>
        </div>
        <div className="flex justify-end mt-4">
          <button onClick={saveName} disabled={savingName || name.trim().length < 2} style={{ ...primaryBtn, opacity: savingName ? 0.6 : 1 }}>
            {savingName ? "Salvando..." : "Salvar"}
          </button>
        </div>
      </div>

      <div style={card}>
        <SectionTitle title="Trocar senha" subtitle="Mínimo de 8 caracteres" />
        <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
          <Field label="Senha atual"><input style={inputStyle} type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field>
          <Field label="Nova senha"><input style={inputStyle} type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></Field>
          <Field label="Repita a nova senha"><input style={inputStyle} type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} /></Field>
        </div>
        <div className="flex justify-end mt-4">
          <button onClick={savePw} disabled={savingPw || !pw.current || !pw.next} style={{ ...primaryBtn, opacity: savingPw || !pw.current || !pw.next ? 0.6 : 1 }}>
            {savingPw ? "Trocando..." : "Trocar senha"}
          </button>
        </div>
      </div>
    </div>
  );
}

// =========================== Usuários ===========================
function UsersTab({ me, onNavigate }: { me: s.SettingsData["me"]; onNavigate?: (p: string) => void }) {
  const [data, setData] = useState<s.UsersData | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const n = useNotice();
  const plan = usePlan();

  useEffect(() => { s.listUsers().then(setData).catch((e) => n.show("error", msg(e))); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const [pagesFor, setPagesFor] = useState<s.StoreUser | null>(null);
  const change = async (u: s.StoreUser, patch: { active?: boolean; role?: "admin" | "seller"; pages?: string[] | null }, question?: string) => {
    if (question && !confirm(question)) return;
    setBusy(u.id);
    try {
      setData(await s.updateUser(u.id, patch));
      plan.refresh(); // atualiza a contagem de usuários na tela de Planos
      n.show("ok", patch.active === false ? `${u.name} foi desativado e não consegue mais entrar.` : patch.active ? `${u.name} foi reativado.` : patch.pages !== undefined ? `Telas de ${u.name} salvas. Vale no próximo clique dela no sistema.` : "Função alterada.");
    } catch (e) { n.show("error", msg(e)); } finally { setBusy(null); }
  };

  const full = data?.limit != null && data.activeCount >= data.limit;

  return (
    <div className="flex flex-col gap-4">
      {n.el}
      {pagesFor && <PagesDialog user={pagesFor} onClose={() => setPagesFor(null)}
        onSave={async (pages) => { await change(pagesFor, { pages }); setPagesFor(null); }} />}
      <div style={card}>
        <div className="flex items-start justify-between gap-3 flex-wrap" style={{ marginBottom: 16 }}>
          <div>
            <h3 style={{ fontSize: 15, fontWeight: 600 }}>Usuários da loja</h3>
            <p style={{ fontSize: 13, color: "#6B7280", marginTop: 2 }}>
              Todo mundo que acessa o sistema conta no limite do plano: você (dono), administradores e vendedores.
            </p>
          </div>
          {data?.limit != null && (
            <span style={{
              fontSize: 13, fontWeight: 600, padding: "6px 12px", borderRadius: 99, whiteSpace: "nowrap",
              background: full ? "#FEF3C7" : "#EBF2FA", color: full ? "#B45309" : BLUE,
            }}>
              {data.activeCount} de {data.limit} usuários ativos · plano {data.planName}
            </span>
          )}
        </div>

        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ color: "#6B7280", textAlign: "left" }}>
                <th style={th}>Usuário</th><th style={th}>Função</th><th style={th}>Situação</th><th style={th}></th>
              </tr>
            </thead>
            <tbody>
              {!data && <tr><td style={td} colSpan={4}>Carregando...</td></tr>}
              {data?.users.map((u) => {
                const locked = u.role === "owner" || u.id === me.id;
                const canEditRole = me.role === "owner" && !locked;
                const canToggle = !locked && (me.role === "owner" || u.role === "seller");
                return (
                  <tr key={u.id} style={{ borderTop: "1px solid rgba(0,0,0,0.06)", opacity: u.active ? 1 : 0.55 }}>
                    <td style={{ ...td, minWidth: 220 }}>
                      <strong>{u.name}</strong>{u.id === me.id && <span style={{ color: "#6B7280" }}> (você)</span>}
                      <div style={{ fontSize: 12, color: "#4B5563", wordBreak: "break-all" }}>{u.email}</div>
                      {u.jobTitle && <div style={{ fontSize: 12, color: "#9CA3AF" }}>{u.jobTitle}</div>}
                    </td>
                    <td style={td}>
                      {canEditRole ? (
                        <select value={u.role} disabled={busy === u.id} style={{ ...inputStyle, width: "auto", padding: "5px 8px" }}
                          onChange={(e) => change(u, { role: e.target.value as "admin" | "seller" },
                            e.target.value === "admin" ? `${u.name} vai poder mexer em tudo da loja (menos no plano e nos administradores). Confirmar?` : undefined)}>
                          <option value="admin">Administrador</option>
                          <option value="seller">Vendedor</option>
                        </select>
                      ) : ROLE_NAMES[u.role]}
                      {u.pages && <div style={{ fontSize: 11, color: "#B45309", marginTop: 3 }}>Acesso personalizado · {u.pages.length} tela{u.pages.length === 1 ? "" : "s"}</div>}
                    </td>
                    <td style={{ ...td, whiteSpace: "nowrap" }}>
                      <span style={{ fontSize: 12, fontWeight: 500, padding: "3px 8px", borderRadius: 99,
                        background: u.active ? "#ECFDF5" : "#F3F4F6", color: u.active ? "#047857" : "#6B7280" }}>
                        {u.active ? "Ativo" : "Desativado"}
                      </span>
                    </td>
                    <td style={{ ...td, textAlign: "right" }}>
                      <div className="flex items-center justify-end gap-1.5 flex-wrap">
                      {canEditRole && <button disabled={busy === u.id} style={ghostBtn} onClick={() => setPagesFor(u)}>Telas</button>}
                      {canToggle && (u.active ? (
                        <button disabled={busy === u.id} style={{ ...ghostBtn, color: "#B91C1C" }}
                          onClick={() => change(u, { active: false }, `Desativar ${u.name}? Ele perde o acesso na hora, mas as vendas dele continuam no histórico.`)}>
                          Desativar
                        </button>
                      ) : (
                        <button disabled={busy === u.id || full} title={full ? "O plano está no limite de usuários" : undefined}
                          style={{ ...ghostBtn, opacity: full ? 0.5 : 1 }} onClick={() => change(u, { active: true })}>
                          Reativar
                        </button>
                      ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p style={{ fontSize: 12, color: "#9CA3AF", marginTop: 12 }}>
          Para cadastrar um vendedor novo, use a tela{" "}
          {onNavigate ? <button onClick={() => onNavigate("sellers")} style={{ color: BLUE, fontWeight: 500 }}>Vendedores</button> : "Vendedores"}.
          {" "}Usuários desativados não contam no limite do plano.
        </p>
      </div>
    </div>
  );
}

// Comissão igual para todos os vendedores
function CommissionRulesCard({ canEdit, store, onSaved }: { canEdit: boolean; store: s.StoreInfo; onSaved: (d: s.SettingsData) => void }) {
  const r = store.commissionRules;
  const txt = (v?: number) => (v != null ? String(v).replace(".", ",") : "");
  const [f, setF] = useState({ cash: txt(r?.cash), financing: txt(r?.financing), promissoryHigh: txt(r?.promissoryHigh), promissoryHighMinDown: txt(r?.promissoryHighMinDown ?? 65), promissoryLow: txt(r?.promissoryLow) });
  const [saving, setSaving] = useState(false);
  const n = useNotice();
  const minDown = store.minDownPaymentPercent;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value.replace(/[^\d,.]/g, "") });
  const pctInput = (k: keyof typeof f, w = 80) => (
    <span className="inline-flex items-center gap-1">
      <input style={{ ...inputStyle, width: w, textAlign: "right" }} inputMode="decimal" disabled={!canEdit} value={f[k]} onChange={set(k)} placeholder="0" />
      <span style={{ color: "#6B7280" }}>%</span>
    </span>
  );
  const save = async (off = false) => {
    let rules: s.CommissionRules | null = null;
    if (!off) {
      const v = Object.fromEntries(Object.entries(f).map(([k, x]) => [k, Number(x.replace(",", "."))])) as unknown as s.CommissionRules;
      if (Object.entries(f).some(([, x]) => !x.trim()) || Object.values(v).some((x) => !Number.isFinite(x) || x < 0 || x > 100)) return n.show("error", "Preencha todas as porcentagens (de 0 a 100).");
      rules = v;
    }
    setSaving(true);
    try { onSaved(await s.updateStore({ commissionRules: rules })); n.show("ok", off ? "Cada vendedor volta a usar a comissão do próprio cadastro." : "Comissão da loja salva. Vale para as próximas vendas."); }
    catch (e) { n.show("error", msg(e)); } finally { setSaving(false); }
  };
  const row = (label: React.ReactNode, input: React.ReactNode) => (
    <div className="flex items-center justify-between gap-3 py-2" style={{ borderBottom: "1px solid rgba(0,0,0,0.05)" }}>
      <span style={{ fontSize: 14, color: "#374151" }}>{label}</span>{input}
    </div>
  );
  return (
    <div style={card}>
      <SectionTitle title="Comissão dos vendedores"
        subtitle="Igual para todos os vendedores. A % muda conforme a forma de pagamento e é calculada sobre o lucro do veículo: valor da venda − custo de compra − gastos do veículo." />
      {n.el && <div style={{ marginBottom: 12 }}>{n.el}</div>}
      <div style={{ maxWidth: 560 }}>
        {row("À vista (dinheiro, PIX, cartão, transferência)", pctInput("cash"))}
        {row("Financiada ou consórcio", pctInput("financing"))}
        {row(<>Promissória com entrada a partir de {pctInput("promissoryHighMinDown", 64)}</>, pctInput("promissoryHigh"))}
        {row(<>Promissória com entrada menor{minDown ? ` (mínimo da loja: ${String(minDown).replace(".", ",")}%)` : ""}</>, pctInput("promissoryLow"))}
      </div>
      <p style={{ fontSize: 12, color: "#6B7280", marginTop: 8 }}>
        Entrada = tudo que o cliente paga fora das promissórias (dinheiro, PIX, cartão, troca). Se a venda tiver financiamento, vale a comissão de financiada.
        {!minDown && " Para bloquear vendas com entrada muito baixa, defina a Entrada mínima acima."}
      </p>
      {canEdit && (
        <div className="flex gap-2 mt-3">
          <button onClick={() => save()} disabled={saving} style={{ ...primaryBtn, opacity: saving ? 0.6 : 1 }}>{saving ? "Salvando..." : "Salvar comissão"}</button>
          {r && <button onClick={() => save(true)} disabled={saving} style={ghostBtn}>Usar a comissão de cada vendedor</button>}
        </div>
      )}
    </div>
  );
}

// Pré-venda: prazo para o vendedor entregar o contrato assinado
function PresaleDeadlineCard({ canEdit, store, onSaved }: { canEdit: boolean; store: s.StoreInfo; onSaved: (d: s.SettingsData) => void }) {
  const [value, setValue] = useState(String(store.presaleDeadlineDays ?? 3));
  const [saving, setSaving] = useState(false);
  const n = useNotice();
  const save = async () => {
    const v = Number(value);
    if (!Number.isInteger(v) || v < 1 || v > 60) return n.show("error", "Use de 1 a 60 dias.");
    setSaving(true);
    try { onSaved(await s.updateStore({ presaleDeadlineDays: v })); n.show("ok", "Prazo salvo."); }
    catch (e) { n.show("error", msg(e)); } finally { setSaving(false); }
  };
  return (
    <div style={card}>
      <SectionTitle title="Pré-venda" subtitle="Toda venda nova entra como pré-venda: a moto sai da vitrine e só conta como vendida quando o contrato assinado é entregue e o dono ou o administrador confirma. Passou do prazo, a pré-venda fica em vermelho na tela Vendas." />
      {n.el && <div style={{ marginBottom: 12 }}>{n.el}</div>}
      <div className="flex items-center gap-2 flex-wrap">
        <span style={{ fontSize: 14, color: "#374151" }}>Prazo para entregar o contrato:</span>
        <input style={{ ...inputStyle, width: 70, textAlign: "right" }} inputMode="numeric" disabled={!canEdit} value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, "").slice(0, 2))} />
        <span style={{ fontSize: 14, color: "#374151" }}>dias</span>
        {canEdit && <button onClick={save} disabled={saving} style={{ ...primaryBtn, opacity: saving ? 0.6 : 1 }}>{saving ? "Salvando..." : "Salvar"}</button>}
      </div>
    </div>
  );
}

// Hat-trick: bônus para o vendedor que fizer 3 vendas no mesmo dia
function HatTrickCard({ canEdit, store, onSaved }: { canEdit: boolean; store: s.StoreInfo; onSaved: (d: s.SettingsData) => void }) {
  const [value, setValue] = useState(moneyInputText(store.hatTrickBonus ?? 200, true));
  const [saving, setSaving] = useState(false);
  const n = useNotice();
  const save = async () => {
    const v = Number(value.replace(/\./g, "").replace(",", ".") || 0);
    if (!Number.isFinite(v) || v < 0) return n.show("error", "Valor inválido.");
    setSaving(true);
    try { onSaved(await s.updateStore({ hatTrickBonus: v })); n.show("ok", v > 0 ? "Hat-trick salvo." : "Hat-trick desligado."); }
    catch (e) { n.show("error", msg(e)); } finally { setSaving(false); }
  };
  return (
    <div style={card}>
      <SectionTitle title="Hat-trick" subtitle="Bônus para o vendedor em cada dia em que ele fizer 3 vendas ou mais. Entra sozinho na comissão do mês, no Fechamento. Vendas canceladas não contam." />
      {n.el && <div style={{ marginBottom: 12 }}>{n.el}</div>}
      <div className="flex items-center gap-2 flex-wrap">
        <span style={{ fontSize: 14, color: "#374151" }}>Valor por hat-trick: R$</span>
        <input style={{ ...inputStyle, width: 110, textAlign: "right" }} inputMode="decimal" disabled={!canEdit} value={value} onChange={(e) => setValue(maskMoney(e.target.value))} />
        {canEdit && <button onClick={save} disabled={saving} style={{ ...primaryBtn, opacity: saving ? 0.6 : 1 }}>{saving ? "Salvando..." : "Salvar"}</button>}
      </div>
      <p style={{ fontSize: 12, color: "#6B7280", marginTop: 8 }}>Coloque 0 para desligar.</p>
    </div>
  );
}

// Entrada mínima exigida nas vendas com promissória
function MinDownPaymentCard({ canEdit, store, onSaved }: { canEdit: boolean; store: s.StoreInfo; onSaved: (d: s.SettingsData) => void }) {
  const current = store.minDownPaymentPercent;
  const [value, setValue] = useState(current != null ? String(current).replace(".", ",") : "");
  const [saving, setSaving] = useState(false);
  const n = useNotice();
  const pctNum = Number(value.replace(",", "."));
  const example = value && Number.isFinite(pctNum) ? (20000 * pctNum) / 100 : null;

  const save = async () => {
    if (value && (!Number.isFinite(pctNum) || pctNum < 0 || pctNum > 100)) return n.show("error", "Digite uma porcentagem entre 0 e 100.");
    setSaving(true);
    try {
      onSaved(await s.updateStore({ minDownPaymentPercent: value ? pctNum : null }));
      n.show("ok", value ? `Entrada mínima de ${value}% salva.` : "Entrada mínima removida.");
    } catch (e) { n.show("error", msg(e)); } finally { setSaving(false); }
  };

  return (
    <div style={card}>
      <SectionTitle title="Entrada mínima"
        subtitle="Porcentagem do valor do veículo que o cliente precisa dar de entrada para parcelar em promissória. Abaixo disso, o vendedor não consegue fechar a venda: só o dono ou o administrador libera." />
      {n.el && <div style={{ marginBottom: 12 }}>{n.el}</div>}
      <div className="flex items-end gap-3 flex-wrap">
        <Field label="Entrada mínima (%)">
          <div className="flex items-center gap-1">
            <input style={{ ...inputStyle, width: 100 }} inputMode="decimal" placeholder="Sem mínimo" disabled={!canEdit}
              value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d,.]/g, ""))} />
            <span style={{ color: "#6B7280" }}>%</span>
          </div>
        </Field>
        {canEdit && (
          <button onClick={save} disabled={saving} style={{ ...primaryBtn, opacity: saving ? 0.6 : 1 }}>{saving ? "Salvando..." : "Salvar"}</button>
        )}
        {example !== null && (
          <span style={{ fontSize: 12, color: "#6B7280", paddingBottom: 8 }}>
            Ex.: moto de R$ 20.000,00 → entrada mínima de {example.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
          </span>
        )}
      </div>
    </div>
  );
}


// Telas que o dono libera para cada pessoa (acesso personalizado)
const EXTRA_PAGES = [
  { id: "settings", label: "Configurações da loja", hint: "Dados da loja, juros, nota fiscal e integrações. Sem marcar, fica só a Minha conta." },
  { id: "assistant", label: "Assistente (IA)", hint: "Ele consulta dados de todas as telas." },
];
function PagesDialog({ user, onClose, onSave }: { user: s.StoreUser; onClose: () => void; onSave: (pages: string[] | null) => Promise<void> }) {
  const base = (user.role === "seller" ? sellerNavItems : navItems).filter((i) => i.id !== "settings");
  // "Gastos dos carros" só fica marcado se o dono marcar
  const defaultAll = [...base.map((i) => i.id), ...EXTRA_PAGES.map((i) => i.id)].filter((id) => id !== "vehicle-costs");
  const [custom, setCustom] = useState(!!user.pages);
  const [sel, setSel] = useState<string[]>(user.pages ?? defaultAll);
  const [saving, setSaving] = useState(false);
  const toggle = (id: string) => setSel((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));
  const save = async () => { setSaving(true); try { await onSave(custom ? sel : null); } finally { setSaving(false); } };
  const row = (id: string, label: string, hint?: string) => (
    <label key={id} className="flex items-start gap-2" style={{ padding: "6px 0", fontSize: 14, opacity: custom ? 1 : 0.5, cursor: custom ? "pointer" : "default" }}>
      <input type="checkbox" disabled={!custom} checked={sel.includes(id)} onChange={() => toggle(id)} style={{ marginTop: 3, width: 16, height: 16 }} />
      <span>{label}{hint && <span style={{ display: "block", fontSize: 12, color: "#6B7280" }}>{hint}</span>}</span>
    </label>
  );
  return (
    <div onClick={(e) => e.target === e.currentTarget && onClose()} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.5)", zIndex: 70, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ background: "#fff", borderRadius: 14, width: "min(460px, 100%)", maxHeight: "90vh", display: "flex", flexDirection: "column" }}>
        <div style={{ padding: "16px 20px", borderBottom: "1px solid #EEF0F3" }}>
          <h3 style={{ fontSize: 16, fontWeight: 600 }}>Telas de {user.name}</h3>
          <p style={{ fontSize: 13, color: "#6B7280", marginTop: 2 }}>{ROLE_NAMES[user.role]}. O que não estiver marcado some do menu e fica bloqueado no sistema.</p>
          {user.role === "seller" && <p style={{ fontSize: 12, color: "#B45309", marginTop: 6 }}>Como vendedor, só aparecem as telas de vendedor. Para liberar Fechamento, Renave, Anúncios e outras da gerência, mude a função para Administrador antes.</p>}
        </div>
        <div style={{ padding: "12px 20px", overflowY: "auto" }}>
          <label className="flex items-center gap-2" style={{ fontSize: 14, padding: "4px 0" }}>
            <input type="radio" checked={!custom} onChange={() => setCustom(false)} /> Padrão da função ({user.role === "seller" ? "tudo de vendedor" : "tudo da loja"})
          </label>
          <label className="flex items-center gap-2" style={{ fontSize: 14, padding: "4px 0 8px" }}>
            <input type="radio" checked={custom} onChange={() => setCustom(true)} /> Escolher as telas
          </label>
          <div style={{ borderTop: "1px solid #EEF0F3", paddingTop: 6 }}>
            {base.map((i) => row(i.id, i.label, i.id === "vehicle-costs" ? "Gastos de cada carro e histórico da planilha de custos. Só aparece para quem você marcar." : undefined))}
            {EXTRA_PAGES.map((i) => row(i.id, i.label, i.hint))}
            <p style={{ fontSize: 12, color: "#6B7280", marginTop: 6 }}>Minha conta (nome, telefone e senha) fica sempre liberada.</p>
          </div>
        </div>
        <div className="flex justify-end gap-2" style={{ padding: "12px 20px", borderTop: "1px solid #EEF0F3" }}>
          <button onClick={onClose} style={ghostBtn}>Cancelar</button>
          <button onClick={save} disabled={saving || (custom && sel.length === 0)} style={{ ...primaryBtn, opacity: saving || (custom && sel.length === 0) ? 0.6 : 1 }}>{saving ? "Salvando..." : "Salvar"}</button>
        </div>
      </div>
    </div>
  );
}
