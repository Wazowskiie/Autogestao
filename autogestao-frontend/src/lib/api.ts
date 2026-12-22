const API_URL = (import.meta as any).env?.VITE_API_URL ?? "http://localhost:3000/api/v1";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

let accessToken: string | null = null;
export function getAccessToken() { return accessToken; }
export function setAccessToken(token: string | null) { accessToken = token; }

interface RequestOptions { method?: string; body?: unknown; skipAuthRetry?: boolean; }

let refreshPromise: Promise<boolean> | null = null;

async function tryRefresh(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch(`${API_URL}/auth/refresh`, { method: "POST", credentials: "include" });
        if (!res.ok) return false;
        const data = await res.json();
        setAccessToken(data.accessToken);
        return true;
      } catch { return false; }
      finally { refreshPromise = null; }
    })();
  }
  return refreshPromise;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: options.method ?? "GET",
    headers: { "Content-Type": "application/json", ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
    credentials: "include",
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  if (res.status === 401 && !options.skipAuthRetry && path !== "/auth/refresh") {
    const refreshed = await tryRefresh();
    if (refreshed) return request<T>(path, { ...options, skipAuthRetry: true });
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const message = Array.isArray(data?.message) ? data.message.join(" ") : data?.message ?? "Erro inesperado.";
    throw new ApiError(message, res.status);
  }
  return data as T;
}

// ---------- Auth ----------
export type UserRole = "owner" | "admin" | "seller";
export interface AuthUser { id: string; name: string; email: string; role: UserRole; /** telas escolhidas pelo dono; null = padrão da função */ pages?: string[] | null; }
export interface Dealership { id: string; name: string; slug: string; }
export interface AuthResponse { accessToken: string; user: AuthUser; dealership: Dealership; }
export interface RegisterInput { dealershipName: string; dealershipSlug: string; ownerName: string; ownerEmail: string; password: string; }

export function register(input: RegisterInput) { return request<AuthResponse>("/auth/register", { method: "POST", body: input }); }
export function login(email: string, password: string) { return request<AuthResponse>("/auth/login", { method: "POST", body: { email, password } }); }
export function logout() { return request<{ success: boolean }>("/auth/logout", { method: "POST" }); }
export function getMe() { return request<{ user: AuthUser; dealership: Dealership }>("/auth/me"); }

// ---------- Veículos ----------
export type VehicleType = "car" | "moto" | "truck" | "other";
export type VehicleStatus = "available" | "reserved" | "sold" | "presale";

export interface VehiclePhoto { id: string; url: string; order: number; }

export interface Vehicle {
  id: string; dealershipId: string;
  /** Aba Web: "Mostrar no site" (sem registro = mostra) */
  web?: { published: boolean } | null;
  type: VehicleType; category: string | null;
  brand: string; model: string; version: string | null;
  year: number; manufactureYear: number | null; km: number;
  color: string | null; plate: string | null;
  chassis: string | null; renavam: string | null;
  engineCc: number | null; motorPower: number | null;
  fuel: string | null; transmission: string | null;
  doors: number | null; origin: string | null;
  ownerCount: number | null;
  ipvaPaid: boolean | null; acceptsTrade: boolean | null;
  hasSpareKey: boolean | null; hasManual: boolean | null;
  docStatus?: import("./vehicle-doc-status").DocStatus | null;
  cost: number; price: number;
  status: VehicleStatus;
  description: string | null; optionals: string[];
  createdById: string | null; createdAt: string; updatedAt: string;
  photos?: VehiclePhoto[];
}

export interface VehicleListResponse { items: Vehicle[]; total: number; page: number; pageSize: number; }
export interface VehicleListParams { search?: string; status?: VehicleStatus | "all" | "stock"; type?: VehicleType | "all"; page?: number; pageSize?: number; from?: string; to?: string; }

export interface VehicleInput {
  type: VehicleType; category?: string | null; status?: VehicleStatus;
  brand: string; model: string; version?: string | null;
  year: number; manufactureYear?: number | null; km: number;
  color?: string | null; plate?: string | null;
  chassis?: string | null; renavam?: string | null;
  engineCc?: number | null; motorPower?: number | null;
  fuel?: string | null; transmission?: string | null;
  doors?: number | null; origin?: string | null; ownerCount?: number | null;
  ipvaPaid?: boolean; acceptsTrade?: boolean; hasSpareKey?: boolean; hasManual?: boolean;
  docStatus?: import("./vehicle-doc-status").DocStatus | null;
  cost: number; price: number;
  description?: string | null; optionals?: string[];
}

export function listVehicles(params: VehicleListParams = {}) {
  const query = new URLSearchParams();
  if (params.search) query.set("search", params.search);
  if (params.status === "stock") query.set("inStock", "true");
  else if (params.status && params.status !== "all") query.set("status", params.status);
  if (params.type && params.type !== "all") query.set("type", params.type);
  if (params.from) query.set("from", params.from);
  if (params.to) query.set("to", params.to);
  query.set("page", String(params.page ?? 1));
  query.set("pageSize", String(params.pageSize ?? 50));
  return request<VehicleListResponse>(`/vehicles?${query.toString()}`);
}
export function getVehicle(id: string) { return request<Vehicle>(`/vehicles/${id}`); }
export function createVehicle(input: VehicleInput) { return request<Vehicle>("/vehicles", { method: "POST", body: input }); }
export function updateVehicle(id: string, input: Partial<VehicleInput>) { return request<Vehicle>(`/vehicles/${id}`, { method: "PATCH", body: input }); }
export function deleteVehicle(id: string) { return request<{ success: boolean }>(`/vehicles/${id}`, { method: "DELETE" }); }

export interface PlateLookupResult {
  plate: string; brand: string; model: string; version: string | null;
  year: number | null; manufactureYear: number | null;
  color: string | null; fuel: string | null; origin: string | null;
  engineCc: number | null;
  type: VehicleType | null; city: string | null; uf: string | null; situation: string | null;
  fipe: { code: string; label: string; value: number | null; reference: string | null } | null;
  cached: boolean;
}
export function lookupPlate(plate: string) { return request<PlateLookupResult>(`/vehicles/plate/${encodeURIComponent(plate)}`); }

// ---------- Clientes ----------
export interface Customer {
  id: string; dealershipId: string;
  name: string; document: string | null; rg?: string | null;
  phone: string | null; email: string | null; address: string | null;
  /** Contato de recado */
  altContactName?: string | null; altPhone?: string | null;
  birthDate: string | null; gender: string | null;
  howMet: string | null; tags: string[]; notes: string | null;
  createdAt: string; updatedAt: string;
}
export interface CustomerListResponse { items: Customer[]; total: number; page: number; pageSize: number; }
export interface CustomerInput {
  name: string; document?: string; rg?: string; phone?: string; email?: string; address?: string;
  altContactName?: string; altPhone?: string;
  birthDate?: string; gender?: string; howMet?: string; tags?: string[]; notes?: string;
}

export function listCustomers(params: { search?: string; page?: number; pageSize?: number } = {}) {
  const query = new URLSearchParams();
  if (params.search) query.set("search", params.search);
  query.set("page", String(params.page ?? 1));
  query.set("pageSize", String(params.pageSize ?? 50));
  return request<CustomerListResponse>(`/customers?${query.toString()}`);
}
export function createCustomer(input: CustomerInput) { return request<Customer>("/customers", { method: "POST", body: input }); }

// Preenchimento automático do cadastro (CPF/CNPJ e CEP)
export interface CepLookup { cep: string; street: string; district: string; city: string; state: string; }
export interface DocumentLookup {
  kind: "cpf" | "cnpj"; document: string;
  name: string | null; birthDate: string | null; situation: string | null;
  phone: string | null; email: string | null;
  address: (CepLookup & { number: string; complement: string }) | null;
  existingCustomer: { id: string; name: string } | null;
}
export function lookupCep(cep: string) { return request<CepLookup>(`/customers/lookup/cep/${cep.replace(/\D/g, "")}`); }
export function lookupDocument(doc: string) { return request<DocumentLookup>(`/customers/lookup/document/${doc.replace(/\D/g, "")}`); }
export function updateCustomer(id: string, input: Partial<CustomerInput>) { return request<Customer>(`/customers/${id}`, { method: "PATCH", body: input }); }
export function deleteCustomer(id: string) { return request<{ success: boolean }>(`/customers/${id}`, { method: "DELETE" }); }

/** Histórico do cliente com a revenda */
export interface HistoryVehicle { id: string; type: string; brand: string; model: string; version: string | null; year: number; color: string | null; plate: string | null; }
export interface CustomerHistory {
  summary: { purchases: number; totalSpent: number; firstPurchase: string | null; lastPurchase: string | null; openPromissory: number; overduePromissory: number;
    paidNotes: number; lateNotes: number; maxDaysLate: number; avgDaysLate: number };
  sales: {
    id: string; soldAt: string; price: number; paymentMethod: string | null; contractNumber: string | null; status: string;
    canceledAt: string | null; cancelReason: string | null; tradeInValue: number; warrantyDays: number | null;
    vehicle: HistoryVehicle; seller: { id: string; name: string } | null; tradeIns: HistoryVehicle[];
    payments: { method: string; amount: number }[];
    promissory: {
      total: number; paid: number; openAmount: number; overdueCount: number; overdueAmount: number; nextDue: string | null;
      lateCount: number; maxDaysLate: number; avgDaysLate: number; paidWithoutDate: number;
      expectedEnd: string | null; paidOffAt: string | null; payoffDelayDays: number | null; currentDaysOverdue: number;
    } | null;
  }[];
  reservations: { id: string; createdAt: string; status: string; deposit: number; expiresAt: string | null; closedAt: string | null; vehicle: HistoryVehicle }[];
  leads: { id: string; createdAt: string; stage: string; source: string | null; lostReason: string | null; closedAt: string | null; vehicle: HistoryVehicle | null }[];
}
export function getCustomer(id: string) { return request<Customer>(`/customers/${id}`); }
export function getCustomerHistory(id: string) { return request<CustomerHistory>(`/customers/${id}/history`); }

// ---------- Leads ----------
export type LeadStage = "new" | "contacted" | "negotiating" | "won" | "lost";
export interface LeadCustomer { id: string; name: string; phone: string | null; email: string | null; }
export interface LeadVehicle { id: string; brand: string; model: string; year: number; price?: number | string; status?: VehicleStatus; photos?: { url: string }[]; }
export interface LeadSeller { id: string; name: string; }
export type LeadTemperature = 'hot' | 'warm' | 'cold';
export interface Lead { id: string; dealershipId: string; stage: LeadStage; source: string | null; notes: string | null; createdAt: string; updatedAt: string; customer: LeadCustomer | null; vehicle: LeadVehicle | null; assignedSeller: LeadSeller | null; temperature: LeadTemperature | null; budget: number | null; paymentIntent: string | null; nextActionDate: string | null; nextActionNote: string | null; }
export type LeadsGrouped = Record<LeadStage, Lead[]>;
export interface CreateLeadInput { customerId?: string; vehicleId?: string; assignedSellerId?: string; source?: string; notes?: string; customerName?: string; customerPhone?: string; customerEmail?: string; temperature?: LeadTemperature; budget?: number; paymentIntent?: string; nextActionDate?: string; nextActionNote?: string; }

export function listLeads() { return request<LeadsGrouped>("/leads"); }
export function createLead(input: CreateLeadInput) { return request<Lead>("/leads", { method: "POST", body: input }); }
export function updateLeadStage(id: string, stage: LeadStage) { return request<Lead>(`/leads/${id}/stage`, { method: "PATCH", body: { stage } }); }
export function deleteLead(id: string) { return request<{ success: boolean }>(`/leads/${id}`, { method: "DELETE" }); }

// ---------- Vendas ----------
export interface SaleVehicle { id: string; brand: string; model: string; year: number; km?: number; color?: string | null; type: string; plate?: string | null; manufactureYear?: number | null; version?: string | null; photos?: { url: string }[] }
export interface SaleCustomer { id: string; name: string; phone?: string | null; email?: string | null; document?: string | null; address?: string | null; }
export interface SaleSeller { id: string; name: string; }
export interface SalePromissoryNote { id: string; installmentNumber: number; totalInstallments: number; amount: number; dueDate: string; paid: boolean; paidAt: string | null; }
export interface Sale {
  id: string; dealershipId: string;
  contractNumber?: string;
  price: number; cost: number; profit: number; margin: number;
  paymentMethod: string | null; notes: string | null; soldAt: string;
  vehicle: SaleVehicle; customer: SaleCustomer; seller: SaleSeller;
  promissoryNotes?: SalePromissoryNote[];
  tradeInValue?: number;
  tradeIns?: SaleTradeIn[];
}
export interface SaleListResponse { items: Sale[]; total: number; page: number; pageSize: number; }
export interface SaleSummary { count: number; totalRevenue: number; totalCost: number; totalProfit: number; avgMargin: number; totalCommission?: number; canceledCount?: number; /** vendas aguardando o contrato */ presaleCount?: number; /** dias com 3 vendas ou mais do mesmo vendedor */ hatTricks?: number; hatTrickBonus?: number; /** quem vendeu no período (dono/admin) */ sellers?: { id: string; name: string; count: number }[]; }
export interface TradeInInput {
  type: VehicleType; brand: string; model: string; version?: string;
  year: number; manufactureYear?: number; color?: string; plate?: string;
  km?: number; engineCc?: number; value: number;
}
export interface SaleTradeIn {
  id: string; brand: string; model: string; year: number; plate: string | null; cost: number; status: VehicleStatus;
  /** Abatido na venda (avaliação − débitos) e os débitos descontados (multas, IPVA...) */
  tradeInValue?: number | string | null;
  tradeInDebts?: { kind: string; label: string; description: string | null; amount: number }[] | null;
}
export interface CreateSaleInput { vehicleId: string; customerId: string; sellerId?: string; price: number; cost: number; paymentMethod?: string; soldAt?: string; notes?: string; tradeIns?: TradeInInput[]; }
export interface UpdateSaleInput { notes?: string; paymentMethod?: string; }

/** Período por mês: um mês (AAAA-MM) ou { from, to } */
export type PeriodArg = string | { from: string; to: string };
const periodParams = (p?: PeriodArg) => !p ? "" : typeof p === "string" ? `month=${p}` : `from=${p.from}&to=${p.to}`;

export function listSales(params: { month?: string; from?: string; to?: string; page?: number; pageSize?: number; sellerId?: string; status?: "active" | "presale" | "canceled" } = {}) {
  const query = new URLSearchParams();
  if (params.sellerId) query.set("sellerId", params.sellerId);
  if (params.status) query.set("status", params.status);
  if (params.month) query.set("month", params.month);
  if (params.from) query.set("from", params.from);
  if (params.to) query.set("to", params.to);
  query.set("page", String(params.page ?? 1));
  query.set("pageSize", String(params.pageSize ?? 50));
  return request<SaleListResponse>(`/sales?${query.toString()}`);
}
export function getSaleSummary(period?: PeriodArg, sellerId?: string) { const q = [periodParams(period), sellerId ? `sellerId=${encodeURIComponent(sellerId)}` : ""].filter(Boolean).join("&"); return request<SaleSummary>(`/sales/summary${q ? `?${q}` : ""}`); }
export function getSale(id: string) { return request<Sale>(`/sales/${id}`); }
export function createSale(input: CreateSaleInput) { return request<Sale>("/sales", { method: "POST", body: input }); }
// Backend só aceita notes e paymentMethod no PATCH — ver sales.service.ts (update)
export function updateSale(id: string, input: UpdateSaleInput) { return request<Sale>(`/sales/${id}`, { method: "PATCH", body: input }); }

// ---------- Vendedores ----------
export interface SellerMetrics { salesCount: number; totalRevenue: number; totalProfit: number; commission?: number; commissionPending?: number; }

export interface Seller {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  metrics: SellerMetrics;
  // Campos opcionais usados pela tela de Vendedores (edição/telefone/cargo/comissão/status).
  // Confirme que o endpoint GET /sellers já retorna estes campos no backend.
  phone?: string;
  jobTitle?: string;
  commissionRate?: number;
  /** Vazio = usa a comissão da venda à vista */
  commissionRatePromissory?: number | null;
  commissionRateFinancing?: number | null;
  /** Salário fixo mensal (vem como texto do servidor) */
  salary?: number | string | null;
  cpf?: string | null;
  active?: boolean;
}

export interface CreateSellerInput {
  name: string;
  email: string;
  password: string;
  phone?: string;
  jobTitle?: string;
  commissionRate?: number;
  commissionRatePromissory?: number | null;
  commissionRateFinancing?: number | null;
  salary?: number | null;
  cpf?: string;
  active?: boolean;
}

export interface UpdateSellerInput {
  name?: string;
  email?: string;
  password?: string; // opcional: só enviar se o usuário quiser trocar a senha
  phone?: string;
  jobTitle?: string;
  commissionRate?: number;
  commissionRatePromissory?: number | null;
  commissionRateFinancing?: number | null;
  salary?: number | null;
  cpf?: string;
  active?: boolean;
}

export function listSellers(month?: string) { return request<Seller[]>(`/sellers${month ? `?month=${month}` : ""}`); }
export function createSeller(input: CreateSellerInput) { return request<Omit<Seller, "metrics">>("/sellers", { method: "POST", body: input }); }
export function updateSeller(id: string, input: UpdateSellerInput) { return request<Omit<Seller, "metrics">>(`/sellers/${id}`, { method: "PATCH", body: input }); }
export function deleteSeller(id: string) { return request<{ success: boolean }>(`/sellers/${id}`, { method: "DELETE" }); }

// ---------- Financeiro ----------
export type TransactionType = "revenue" | "expense";

export interface TransactionVehicle { id: string; brand: string; model: string; year: number; plate: string | null; }

export interface FinancialTransaction {
  id: string; dealershipId: string;
  type: TransactionType; category: string; amount: number;
  date: string; description: string | null;
  saleId: string | null;
  vehicleId: string | null; vehicle?: TransactionVehicle | null;
  paid: boolean; paidAt: string | null;
  recurrenceId: string | null; recurrenceIndex: number | null; recurrenceTotal: number | null;
}

export interface FinancialListResponse { items: FinancialTransaction[]; total: number; page: number; pageSize: number; }

export interface FinancialSummary {
  totalRevenue: number; totalExpense: number; balance: number;
  payableAmount: number; receivableAmount: number; overdueCount: number;
  transactionCount: number;
  byCategory: Record<string, { revenue: number; expense: number }>;
}

export interface CreateTransactionInput {
  type: TransactionType; category: string; amount: number;
  date?: string; description?: string;
  vehicleId?: string; paid?: boolean; repeatMonths?: number;
}

export function listTransactions(params: { month?: string; from?: string; to?: string; type?: TransactionType; page?: number; pageSize?: number } = {}) {
  const query = new URLSearchParams();
  if (params.month) query.set("month", params.month);
  if (params.from) query.set("from", params.from);
  if (params.to) query.set("to", params.to);
  if (params.type) query.set("type", params.type);
  query.set("page", String(params.page ?? 1));
  query.set("pageSize", String(params.pageSize ?? 50));
  return request<FinancialListResponse>(`/financial?${query.toString()}`);
}
export type SaleKind = "cash" | "financing" | "promissory";
export interface ClosingSeller {
  sellerId: string; name: string; count: number;
  revenue: number; expenses: number; total: number; profit: number;
  commission: number; commissionPaid: number; commissionPending: number;
  salary: number; toReceive: number;
  /** dias com 3 vendas ou mais (AAAA-MM-DD) e o bônus */
  hatTricks: number; hatTrickDays: string[]; hatTrickBonus: number;
  byKind: Record<SaleKind, { count: number; value: number; commission: number }>;
  sales: { id: string; soldAt: string; contractNumber: string | null; vehicle: string; customer: string; kind: SaleKind; price: number; expenses: number; total: number; rate: number | null; commission: number; paid: boolean }[];
}
export interface ClosingSaleRef { saleId: string; contractNumber: string | null; soldAt: string; vehicle: string; customer: string; seller: string; price: number }
export interface MonthClosing {
  month: string; from: string; to: string; generatedAt: string;
  sales: {
    count: number; revenue: number; cost: number; profit: number; avgMargin: number; avgTicket: number;
    cardFees: number; bankReturn: number; saleExpenses: number; canceledCount: number; refunds: number;
    byMethod: { method: string; amount: number }[];
    list: { id: string; contractNumber: string | null; soldAt: string; vehicle: string; customer: string; seller: string; price: number; cost: number; profit: number; commission: number }[];
  };
  commissions: {
    total: number; paid: number; pending: number; salaries: number; payroll: number;
    hatTrickValue: number; hatTrickTotal: number;
    bySeller: ClosingSeller[];
  };
  reports: {
    financed: { count: number; total: number; list: (ClosingSaleRef & { amount: number; bank: string | null; status: string | null; bankReturn: number })[] };
    promissory: { count: number; total: number; list: (ClosingSaleRef & { downPayment: number; financed: number; notes: number; notesTotal: number })[] };
    referrals: { count: number; total: number; list: (ClosingSaleRef & { referrer: string; amount: number; paid: boolean })[] };
    promo: { count: number; total: number; byItem: { item: string; count: number; total: number }[]; list: (ClosingSaleRef & { item: string; amount: number })[] };
    discounts: { count: number; total: number; list: (ClosingSaleRef & { listPrice: number; discount: number })[] };
  };
  /** Caixa do balcão da oficina (só na loja ligada ao sistema da oficina) */
  workshop?: WorkshopClosings | null;
  cash: { in: number; out: number; balance: number; revenueByCategory: { category: string; amount: number }[]; expensesByCategory: { category: string; amount: number }[] };
  open: { payable: number; payableCount: number; payableOverdue: number; receivable: number; receivableCount: number; financingWaiting: number; financingWaitingCount: number };
  promissory: { receivedInMonth: number; receivedInMonthCount: number; dueInMonth: number; dueInMonthUnpaid: number; overdue: number; overdueCount: number; future: number; futureCount: number };
  stock: {
    count: number; available: number; reserved: number; cost: number; price: number; partsCost: number; partsPrice: number;
    entriesCount: number; entriesValue: number;
    entries: { vehicle: string; date: string; value: number; origin: "purchase" | "trade_in" | "consigned" }[];
  };
}
export interface WorkshopClosingItem {
  id: string; openedByName: string | null; openedAt: string | null; closedByName: string | null; closedAt: string;
  openingAmount: number; expected: number; counted: number; difference: number;
  differenceReason: string | null; notes: string | null;
  counts: { method: string; expected: number; counted: number; difference: number }[];
}
export interface WorkshopClosings {
  count: number; expected: number; counted: number; difference: number;
  byMethod: { method: string; amount: number }[];
  list: WorkshopClosingItem[];
}
export interface WorkshopStatus { enabled: boolean; siteUrl: string | null; connected: boolean; lastSyncAt: string | null; lastError: string | null }
export function getWorkshopStatus() { return request<WorkshopStatus>("/workshop/status"); }
export function syncWorkshop() { return request<{ closings?: number; workOrders?: number; reverted?: number }>("/workshop/sync", { method: "POST" }); }
export function getMonthClosing(period: PeriodArg) { return request<MonthClosing>(`/financial/closing?${periodParams(period)}`); }
export function getFinancialSummary(period?: PeriodArg) { const q = periodParams(period); return request<FinancialSummary>(`/financial/summary${q ? `?${q}` : ""}`); }
export function createTransaction(input: CreateTransactionInput) { return request<FinancialTransaction>("/financial", { method: "POST", body: input }); }
export function payTransaction(id: string) { return request<FinancialTransaction>(`/financial/${id}/pay`, { method: "PATCH" }); }
export function deleteTransaction(id: string) { return request<{ success: boolean }>(`/financial/${id}`, { method: "DELETE" }); }

// ---------- Promissórias ----------
export interface PromissoryCustomer { id: string; name: string; phone: string | null; }
export interface PromissoryVehicle { id: string; brand: string; model: string; year: number; }
export interface PromissoryNote { id: string; dealershipId: string; saleId: string; customerId: string; installmentNumber: number; totalInstallments: number; amount: number; dueDate: string; paid: boolean; paidAt: string | null; customer: PromissoryCustomer; sale: { vehicle: PromissoryVehicle }; }
export interface PromissoryListSummary {
  overdueCount: number; overdueAmount: number; pendingCount: number; pendingAmount: number; paidCount: number; paidAmount: number;
  /** Contagem por promissória (venda), não por parcela */
  overdueSales?: number; pendingSales?: number; settledSales?: number;
}
export interface PromissoryListResponse { items: PromissoryNote[]; total: number; page: number; pageSize: number; summary: PromissoryListSummary; }
export interface CreatePromissoryInput { saleId: string; customerId: string; totalInstallments: number; totalAmount: number; firstDueDate: string; }

export function listPromissoryNotes(params: { paid?: boolean; month?: string; page?: number; saleId?: string } = {}) {
  const query = new URLSearchParams();
  if (params.saleId) query.set("saleId", params.saleId);
  if (params.paid !== undefined) query.set("paid", String(params.paid));
  if (params.month) query.set("month", params.month);
  query.set("page", String(params.page ?? 1));
  query.set("pageSize", "50");
  return request<PromissoryListResponse>(`/promissory-notes?${query.toString()}`);
}
export function createPromissoryNotes(input: CreatePromissoryInput) { return request<PromissoryNote[]>("/promissory-notes", { method: "POST", body: input }); }
export function payPromissoryNote(id: string) { return request<PromissoryNote>(`/promissory-notes/${id}/pay`, { method: "PATCH" }); }
export function deletePromissoryNote(id: string) { return request<{ success: boolean }>(`/promissory-notes/${id}`, { method: "DELETE" }); }

// ---------- Peças ----------
export interface Part { id: string; dealershipId: string; name: string; sku: string | null; cost: number; price: number; stockQty: number; category: string | null; createdAt: string; }
export interface PartListResponse { items: Part[]; total: number; page: number; pageSize: number; }
export interface CreatePartInput { name: string; sku?: string; cost: number; price: number; stockQty?: number; category?: string; }

export function listParts(params: { search?: string; category?: string; lowStock?: boolean; page?: number; pageSize?: number } = {}) {
  const query = new URLSearchParams();
  if (params.search) query.set("search", params.search);
  if (params.category) query.set("category", params.category);
  if (params.lowStock) query.set("lowStock", "true");
  query.set("page", String(params.page ?? 1));
  query.set("pageSize", String(params.pageSize ?? 50));
  return request<PartListResponse>(`/parts?${query.toString()}`);
}
export function createPart(input: CreatePartInput) { return request<Part>("/parts", { method: "POST", body: input }); }
export function updatePart(id: string, input: Partial<CreatePartInput>) { return request<Part>(`/parts/${id}`, { method: "PATCH", body: input }); }
export function adjustPartStock(id: string, qty: number) { return request<Part>(`/parts/${id}/stock`, { method: "PATCH", body: { qty } }); }
export function deletePart(id: string) { return request<{ success: boolean }>(`/parts/${id}`, { method: "DELETE" }); }

// ---------- Cobrança ----------
export interface Plan { id: string; name: string; price: number; vehicleLimit: number; userLimit: number; features: string[]; }
export type SubscriptionStatus = "trialing" | "active" | "past_due" | "canceled";
export interface Subscription { id: string; dealershipId: string; planId: string; status: SubscriptionStatus; currentPeriodEnd: string | null; plan: Plan; }
export type BillingType = "PIX" | "BOLETO" | "CREDIT_CARD";
export interface CheckoutPayment { id: string; status: string; invoiceUrl: string; bankSlipUrl: string | null; }
export interface CheckoutPix { encodedImage: string; payload: string; }
export interface CheckoutResponse { subscription: Subscription; payment: CheckoutPayment | null; pix: CheckoutPix | null; }

export function listPlans() { return request<Plan[]>("/billing/plans"); }
export function getBillingStatus() { return request<Subscription>("/billing/status"); }
export function checkout(planId: string, billingType: BillingType) { return request<CheckoutResponse>("/billing/checkout", { method: "POST", body: { planId, billingType } }); }

// ---------- Vitrine pública ----------
export interface StorefrontDealership { id: string; name: string; slug: string; city: string | null; state: string | null; phone: string | null; logoUrl: string | null; coverUrl: string | null; primaryColor: string | null; vehicleCount: number; chatEnabled?: boolean;
  whatsapp?: string | null; social?: { whatsapp: string | null; instagram: string | null; facebook: string | null; tiktok: string | null; youtube: string | null; website: string | null }; }
export interface StorefrontVehicle { id: string; brand: string; model: string; version?: string | null; year: number; manufactureYear?: number | null; km: number; color?: string | null; fuel?: string | null; transmission?: string | null; doors?: number | null; price: number; status: VehicleStatus; type: VehicleType; description: string | null; optionals: string[]; createdAt: string; updatedAt: string; photos?: VehiclePhoto[]; }
export interface StorefrontVehicleListResponse { items: StorefrontVehicle[]; total: number; page: number; pageSize: number; }
export interface StorefrontVehicleParams { search?: string; type?: VehicleType | "all"; minPrice?: number; maxPrice?: number; page?: number; pageSize?: number; }

async function publicRequest<T>(path: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`);
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(data?.message ?? "Erro ao carregar dados da loja", res.status);
  return data as T;
}
// "Esqueci minha senha"
export function getPasswordResetInfo() { return publicRequest<{ email: boolean }>("/auth/password-reset"); }
export function forgotPassword(email: string) { return request<{ message: string }>("/auth/forgot-password", { method: "POST", body: { email }, skipAuthRetry: true }); }
export function resetPassword(token: string, password: string) { return request<{ success: boolean }>("/auth/reset-password", { method: "POST", body: { token, password }, skipAuthRetry: true }); }
export function getStorefrontDealership(slug: string) { return publicRequest<StorefrontDealership>(`/storefront/${slug}`); }
export function listStorefrontVehicles(slug: string, params: StorefrontVehicleParams = {}) {
  const query = new URLSearchParams();
  if (params.search) query.set("search", params.search);
  if (params.type && params.type !== "all") query.set("type", params.type);
  if (params.minPrice !== undefined) query.set("minPrice", String(params.minPrice));
  if (params.maxPrice !== undefined) query.set("maxPrice", String(params.maxPrice));
  query.set("page", String(params.page ?? 1));
  query.set("pageSize", String(params.pageSize ?? 24));
  return publicRequest<StorefrontVehicleListResponse>(`/storefront/${slug}/vehicles?${query.toString()}`);
}
export function getStorefrontVehicle(slug: string, vehicleId: string) { return publicRequest<StorefrontVehicle>(`/storefront/${slug}/vehicles/${vehicleId}`); }
export interface StorefrontLeadInput { name: string; phone: string; email?: string; vehicleId?: string; message?: string; tradeIn?: string; kind?: "interest" | "financing" | "visit"; website?: string }
/** Formulário "Tenho interesse" do site: vira lead no CRM da loja */
export async function sendStorefrontLead(slug: string, body: StorefrontLeadInput) {
  const res = await fetch(`${API_URL}/storefront/${slug}/leads`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(res.status === 429 ? "Muitas tentativas. Aguarde um minuto e tente de novo." : Array.isArray(data?.message) ? "Confira o nome e o telefone." : data?.message ?? "Não foi possível enviar.", res.status);
  return data as { ok: boolean };
}

// ---------- Taxas de juros ----------
export interface InterestRate {
  id: string;
  dealershipId: string;
  minInstallments: number;
  maxInstallments: number;
  rate: number;
}

export interface InterestCalculation {
  rate: number;
  totalPromissory: number;
  installmentValue: number;
  lastInstallmentValue: number;
  installments: number;
}

export function listInterestRates() {
  return request<InterestRate[]>('/interest-rates');
}

export function updateInterestRate(id: string, rate: number) {
  return request<InterestRate>(`/interest-rates/${id}`, { method: 'PATCH', body: { rate } });
}

export function calculateInterest(vehiclePrice: number, installments: number) {
  return request<InterestCalculation>(`/interest-rates/calculate?vehiclePrice=${vehiclePrice}&installments=${installments}`);
}

// ---------- Deletar venda (owner/admin) ----------
export function deleteSale(id: string) {
  return request<{ success: boolean }>(`/sales/${id}`, { method: 'DELETE' });
}
