/* MARKER-MAKE-KIT-INVOKED */
import { useEffect, useState } from "react";
import { useIsMobile } from "../lib/use-is-mobile";
import { Sidebar, sellerNavItems, navItems } from "./components/Sidebar";
import { SellerDashboard } from "./components/SellerDashboard";
import { SellerInventory } from "./components/SellerInventory";
import { Dashboard } from "./components/Dashboard";
import { Inventory } from "./components/Inventory";
import { LeadsCRM } from "./components/LeadsCRMNext";
import { Financial } from "./components/Financial";
import { Plans } from "./components/Plans";
import { Login, Onboarding, onboardingFlow } from "./components/Login";
import { PublicStorefront } from "./components/PublicStorefront";
import { Sales } from "./components/Sales";
import { Customers } from "./components/Customers";
import { Sellers } from "./components/Sellers";
import { PromissoryNotes } from "./components/PromissoryNotes";
import { PromissorySimulator } from "./components/PromissorySimulator";
import { MonthClosing } from "./components/MonthClosing";
import { VehicleCosts } from "./components/VehicleCosts";
import { PartsStore } from "./components/PartsStore";
import { Globe, Megaphone, Settings, ExternalLink } from "lucide-react";
import * as api from "../lib/api";
import { useAuth } from "../lib/auth-context";
import { usePlan, type PlanFeature } from "../lib/plan-context";
import { Lock } from "lucide-react";
import { Renave } from "./components/Renave";
import { ChatInbox } from './components/ChatInbox';
import { useWaitingChats, WaitingChatsToast } from './components/WaitingChatsAlert';
import { AssistantPanel } from './components/AssistantPanel';
import { Settings as SettingsPage } from './components/Settings';
import { Ads } from './components/Ads';

type Page =
  | "login" | "onboarding" | "dashboard" | "inventory"
  | "leads" | "financial" | "ads" | "site" | "settings" | "plans" | "storefront"
  | "sales" | "customers" | "sellers" | "promissory" | "parts" | "renave" | "chat" | "closing" | "simulator" | "vehicle-costs";

function PlaceholderPage({ title, icon: Icon }: { title: string; icon: React.ComponentType<{ size?: number; style?: React.CSSProperties }> }) {
  return (
    <div className="flex flex-col items-center justify-center h-full gap-4" style={{ background: "var(--background)" }}>
      <div className="flex items-center justify-center rounded-2xl" style={{ width: 64, height: 64, background: "#EBF2FA" }}>
        <Icon size={28} style={{ color: "#185FA5" }} />
      </div>
      <h2>{title}</h2>
      <p style={{ fontSize: 14, color: "#6B7280" }}>Esta tela está em construção.</p>
    </div>
  );
}

export default function App() {
  const [crmLeadId,setCrmLeadId]=useState<string|null>(null);
  const [chatId,setChatId]=useState<string|null>(null);
  const auth = useAuth();
  const plan = usePlan();
  const [page, setPage] = useState<Page>("login");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  // Celular: o menu vira uma gaveta que abre por cima do conteúdo
  const isMobile = useIsMobile();
  const [menuOpen, setMenuOpen] = useState(false);

  // Vendedor entra pelo mesmo login, mas cai num painel próprio, só com as áreas dele
  const isSeller = auth.user?.role === "seller";
  // Fila do chat: clientes que pediram vendedor e ninguém assumiu
  const waiting = useWaitingChats(auth.status === "authenticated" && plan.has("chat") && (!auth.user?.pages || auth.user.pages.includes("chat")));
  useEffect(() => { if (page === "chat") waiting.dismiss(); }, [page]);
  // Loja ligada ao sistema da oficina: item "Oficina / Peças" no menu, abrindo o site da oficina
  const [workshopLinks, setWorkshopLinks] = useState<{ label: string; href: string; at?: string }[]>([]);
  useEffect(() => {
    if (auth.status !== "authenticated" || isSeller) { setWorkshopLinks([]); return; }
    let alive = true;
    api.getWorkshopStatus()
      .then((st) => { if (alive) setWorkshopLinks(st.enabled && st.siteUrl ? [{ label: "Oficina / Peças", href: st.siteUrl, at: "parts" }] : []); })
      .catch(() => { if (alive) setWorkshopLinks([]); });
    return () => { alive = false; };
  }, [auth.status, auth.dealership?.id, isSeller]);
  const sellerPages = sellerNavItems.map((i) => i.id) as Page[];

  const navigate = (p: string) => { setPage(p as Page); setMenuOpen(false); };

  // Mantém a navegação coerente com o estado real da sessão: ao restaurar
  // uma sessão válida (reload da página), pula direto pro dashboard; se a
  // sessão cair (ex.: logout, refresh token expirado), volta pro login.
  useEffect(() => {
    // Durante o cadastro (passos 2 e 3) a pessoa continua na tela de cadastro
    if (auth.status === "authenticated" && (page === "login" || (page === "onboarding" && !onboardingFlow.active))) {
      setPage("dashboard");
    }
    if (auth.status === "unauthenticated" && page !== "login" && page !== "onboarding") {
      setPage("login");
    }
  }, [auth.status]);

  // Acesso escolhido pelo dono: se cair numa tela fora dele (ex.: Dashboard ao entrar), abre a primeira liberada
  useEffect(() => {
    const cp = auth.user?.pages;
    if (!cp || page === "login" || page === "onboarding" || page === "settings" || cp.includes(page)) return;
    if (page === "storefront" && cp.includes("site")) return;
    const all = [...navItems, ...sellerNavItems].map((i) => i.id) as Page[];
    setPage(all.find((p) => cp.includes(p)) ?? "settings");
  }, [page, auth.user?.pages]);

  if (auth.status === "loading") {
    return (
      <div className="size-full flex items-center justify-center" style={{ background: "var(--background)" }}>
        <span style={{ fontSize: 13, color: "#6B7280" }}>Carregando...</span>
      </div>
    );
  }

  const handleLogout = async () => {
    await auth.logout();
    navigate("login");
  };

  // Slug real da loja logada — usado no link/preview do site público.
  const storeSlug = auth.dealership?.slug ?? "";
  // Endereço real do site público: <domínio>/loja/<slug>
  const storeUrl = storeSlug ? `${window.location.host}/loja/${storeSlug}` : "—";

  // Fullscreen pages (no shell)
  if (page === "login") return <Login onNavigate={navigate} />;
  if (page === "onboarding") return <Onboarding onNavigate={navigate} />;
  if (page === "storefront") {
    return (
      <div className="size-full overflow-auto">
        <div className="sticky top-0 z-50 flex items-center justify-between px-4 py-2"
          style={{ background: "#185FA5", color: "#fff" }}
        >
          <span style={{ fontSize: 13 }}>Prévia do site público</span>
          <button
            onClick={() => navigate("dashboard")}
            className="flex items-center gap-1 px-3 py-1 rounded-lg"
            style={{ background: "rgba(255,255,255,0.2)", fontSize: 12 }}
          >
            ← Voltar ao painel
          </button>
        </div>
        <PublicStorefront slug={storeSlug} onNavigate={navigate} />
      </div>
    );
  }

  // Telas que dependem do plano da loja
  const PAGE_FEATURE: Partial<Record<Page, PlanFeature>> = { leads: "crm", chat: "chat", renave: "renave" };
  const planHidden = (Object.keys(PAGE_FEATURE) as Page[]).filter((p) => !plan.has(PAGE_FEATURE[p]!));
  // Telas escolhidas pelo dono para este usuário: o resto some do menu (o servidor também bloqueia)
  const customPages = auth.user?.pages ?? null;
  const ALL_PAGES = [...navItems, ...sellerNavItems].map((i) => i.id) as Page[];
  const hiddenPages = customPages
    ? [...new Set([...planHidden, ...ALL_PAGES.filter((p) => p !== "settings" && !customPages.includes(p)), "plans" as Page])]
    : [...planHidden];
  // "Gastos dos carros" é só para quem o dono marcou (não entra no padrão de ninguém)
  if (!customPages?.includes("vehicle-costs") && !hiddenPages.includes("vehicle-costs")) hiddenPages.push("vehicle-costs");
  // Loja ligada à oficina: as peças ficam no sistema da oficina, então a tela Peças daqui some
  if (workshopLinks.length && !hiddenPages.includes("parts")) hiddenPages.push("parts");

  // Shell layout
  const renderPage = () => {
  // Tela fora do acesso escolhido pelo dono: o efeito lá em cima já está levando para a primeira liberada
  if (customPages && page !== "settings" && !customPages.includes(page)) return null;
  // Página fora da área do vendedor (ou fora do plano da loja): volta para o início dele
  if (isSeller && (!sellerPages.includes(page) || hiddenPages.includes(page))) return <SellerDashboard onNavigate={navigate} />;
  if (hiddenPages.includes(page)) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-3 px-6 text-center" style={{ background: "var(--background)" }}>
        <div className="flex items-center justify-center rounded-2xl" style={{ width: 64, height: 64, background: "#EBF2FA" }}>
          <Lock size={28} style={{ color: "#185FA5" }} />
        </div>
        <h2>Essa função não está no seu plano</h2>
        <p style={{ fontSize: 14, color: "#6B7280" }}>Você está no plano {plan.current?.plan.name}. Veja os planos para liberar.</p>
        <button onClick={() => navigate("plans")} className="px-4 py-2 rounded-lg" style={{ background: "#185FA5", color: "#fff", fontSize: 13, fontWeight: 500 }}>
          Ver planos
        </button>
      </div>
    );
  }
  switch (page) {
    case "dashboard": return isSeller ? <SellerDashboard onNavigate={navigate} /> : <Dashboard onNavigate={navigate} />;
    case "inventory": return isSeller ? <SellerInventory /> : <Inventory />;
    case "leads": return <LeadsCRM initialLeadId={crmLeadId} onCloseLead={()=>setCrmLeadId(null)} onOpenChat={id=>{setChatId(id);setPage('chat');}} />;
    case "financial": return <Financial />;
    case "sales": return <Sales />;
    case "customers": return <Customers />;
    case "sellers": return <Sellers />;
    case "promissory": return <PromissoryNotes />;
    case "simulator": return <PromissorySimulator />;
    case "closing": return <MonthClosing />;
    case "vehicle-costs": return <VehicleCosts />;
    case "parts": return <PartsStore />;
    case "renave": return <Renave />;
    case "chat": return <ChatInbox initialId={chatId} onOpenLead={id=>{setCrmLeadId(id);setPage('leads');}} />;
    case "plans": return <Plans />;
    case "ads": return <Ads />;
    case "settings": return <SettingsPage onNavigate={navigate} />;
    case "site":
        return (
          <div className="flex flex-col h-full" style={{ background: "var(--background)" }}>
            <div className="px-6 py-4" style={{ background: "#fff", borderBottom: "0.5px solid rgba(0,0,0,0.08)" }}>
              <div className="flex items-center justify-between">
                <div>
                  <h2>Meu Site</h2>
                  <p style={{ fontSize: 13, color: "#6B7280" }}>{storeUrl}</p>
                </div>
                <button
                  onClick={() => navigate("storefront")}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg"
                  style={{ background: "#185FA5", color: "#fff", fontSize: 13, fontWeight: 500 }}
                >
                  <ExternalLink size={15} /> Ver site
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto" style={{ background: "#F4F6F9" }}>
              <div style={{ height: "calc(100% - 0px)", border: "none" }}>
                {/* Prévia dentro do painel: o balão do chat sobe para não ficar embaixo do Assistente */}
                <PublicStorefront slug={storeSlug} onNavigate={navigate} preview />
              </div>
            </div>
          </div>
        );
      default: return <Dashboard onNavigate={navigate} />;
    }
  };

  const pageTitle = [...navItems, ...sellerNavItems].find((i) => i.id === page)?.label ?? "";

  return (
    <div className="size-full flex overflow-hidden" style={{ background: "var(--background)" }}>
      {!isMobile && <Sidebar
        collapsed={sidebarCollapsed}
        currentPage={page}
        onNavigate={navigate}
        userName={auth.user?.name}
        dealershipName={auth.dealership?.name}
        onLogout={handleLogout}
        hiddenPages={hiddenPages}
        planName={plan.current?.plan.name}
        variant={isSeller ? "seller" : "manager"}
        badges={{ chat: waiting.count }}
        externalLinks={workshopLinks}
      />}
      {isMobile && menuOpen && (
        <>
          <div onClick={() => setMenuOpen(false)} aria-label="Fechar menu" role="button"
            style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.5)", zIndex: 60 }} />
          <div style={{ position: "fixed", top: 0, bottom: 0, left: 0, zIndex: 61, maxWidth: "85vw", display: "flex", boxShadow: "4px 0 24px rgba(0,0,0,0.25)" }}>
            <Sidebar
              currentPage={page}
              onNavigate={navigate}
              userName={auth.user?.name}
              dealershipName={auth.dealership?.name}
              onLogout={handleLogout}
              hiddenPages={hiddenPages}
              planName={plan.current?.plan.name}
              variant={isSeller ? "seller" : "manager"}
              badges={{ chat: waiting.count }}
              externalLinks={workshopLinks}
            />
          </div>
        </>
      )}
      {waiting.fresh && page !== "chat" && (
        <WaitingChatsToast item={waiting.fresh} count={waiting.count}
          onOpen={(id) => { setChatId(id); setPage("chat"); waiting.dismiss(); }} onClose={waiting.dismiss} />
      )}

      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Top nav strip */}
        <div
          className="flex items-center gap-3 px-4 py-2 flex-shrink-0"
          style={{ background: "#fff", borderBottom: "0.5px solid rgba(0,0,0,0.06)" }}
        >
          <button
            onClick={() => isMobile ? setMenuOpen(true) : setSidebarCollapsed(!sidebarCollapsed)}
            aria-label={isMobile ? "Abrir menu" : "Recolher menu"}
            className={isMobile ? "p-2 rounded-lg" : "p-1.5 rounded"}
            style={{ color: "#6B7280", background: "#F4F6F9" }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>

          {isMobile && <span className="flex-1 truncate" style={{ fontSize: 15, fontWeight: 600, color: "#0F1923" }}>{pageTitle}</span>}

          {/* Breadcrumb / page links */}
          {!isMobile && <div className="flex items-center gap-1 flex-1 overflow-x-auto">
            {(isSeller ? sellerPages : ["dashboard", "inventory", "sales", "customers", "leads", "sellers", "financial", "vehicle-costs", "promissory", "parts"] as Page[]).filter((p) => !hiddenPages.includes(p)).map((p) => {
              const labels: Record<string, string> = isSeller ? Object.fromEntries(sellerNavItems.map((i) => [i.id, i.label])) : {
                dashboard: "Dashboard",
                inventory: "Estoque",
                sales: "Vendas",
                customers: "Clientes",
                leads: "CRM",
                sellers: "Vendedores",
                financial: "Financeiro",
                "vehicle-costs": "Gastos dos carros",
                promissory: "Promissórias",
                parts: "Peças",
              };
              return (
                <button
                  key={p}
                  onClick={() => navigate(p)}
                  className="px-3 py-1 rounded-lg"
                  style={{
                    fontSize: 12,
                    background: page === p ? "#EBF2FA" : "transparent",
                    color: page === p ? "#185FA5" : "#6B7280",
                    fontWeight: page === p ? 500 : 400,
                  }}
                >
                  {labels[p]}
                </button>
              );
            })}
          </div>}

          {!isMobile && <div className="flex items-center gap-2" style={{ fontSize: 12, color: "#9CA3AF" }}>
            <Globe size={13} />
            <a href={storeSlug ? `/loja/${storeSlug}` : undefined} target="_blank" rel="noreferrer" style={{ color: "#185FA5", fontWeight: 500, fontSize: 12 }}>
              {storeUrl} ↗
            </a>
          </div>}
        </div>

        <div className={`app-content flex-1 overflow-hidden${isMobile ? " app-mobile" : ""}`}>
          {renderPage()}
        </div>
      </div>

      {/* Assistente virtual, disponível em todas as telas */}
      {plan.has("assistant") && (!customPages || customPages.includes("assistant")) && <AssistantPanel currentPage={page} />}
    </div>
  );
}
