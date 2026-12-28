/**
 * Acesso por tela: quando o dono escolhe as telas de um usuário, ele só alcança as partes
 * do sistema que essas telas usam. Cada parte da API lista as telas que precisam dela.
 */
export const PAGE_IDS = [
  'dashboard', 'inventory', 'sales', 'customers', 'leads', 'chat', 'sellers', 'financial', 'closing',
  'promissory', 'simulator', 'parts', 'renave', 'ads', 'site', 'settings', 'assistant',
  // Só aparece para quem o dono marcar (não entra no padrão de ninguém)
  'vehicle-costs',
] as const;
export type PageId = (typeof PAGE_IDS)[number];

/** Para cada parte da API: [telas que usam tudo, telas que só leem] */
const API_PAGES: Record<string, [PageId[], PageId[]]> = {
  vehicles: [['inventory'], ['dashboard', 'ads', 'renave', 'sales', 'simulator', 'leads', 'site']],
  financial: [['financial'], ['dashboard', 'closing']],
  sales: [['sales'], ['dashboard', 'closing', 'inventory', 'promissory']],
  leads: [['leads'], ['dashboard']],
  crm: [['leads'], []],
  customers: [['customers', 'sales', 'inventory', 'leads', 'promissory'], ['renave']],
  chat: [['chat'], []],
  whatsapp: [['leads', 'chat', 'settings'], []],
  // Facebook/Instagram da loja (configuração em Configurações → Integrações)
  meta: [['settings'], []],
  // Configurações → Relatórios
  reports: [['settings'], []],
  'promissory-notes': [['promissory', 'sales'], []],
  parts: [['parts'], []],
  renave: [['renave', 'inventory', 'sales'], []],
  fiscal: [['inventory', 'sales', 'renave', 'settings'], []],
  ads: [['ads'], []],
  sellers: [['sellers'], ['sales', 'leads']],
  reservations: [['inventory', 'sales', 'leads'], []],
  esign: [['sales', 'inventory'], []],
  'interest-rates': [['promissory', 'sales', 'simulator', 'settings'], []],
  assistant: [['assistant'], []],
  billing: [['settings'], []],
  workshop: [['closing', 'settings'], ['dashboard', 'inventory', 'financial']],
  'vehicle-costs': [['vehicle-costs'], []],
};
/** Sempre liberado: login, plano da loja (para montar o menu) e site público */
const ALWAYS = new Set(['auth', 'plans', 'storefront', '']);

/** true se o usuário com essas telas pode chamar este caminho da API */
export function pageAllows(pages: string[], method: string, path: string): boolean {
  const parts = path.split('?')[0].replace(/^\/+/, '').split('/');
  // ignora o prefixo /api/v1
  const i = parts[0] === 'api' ? 2 : 0;
  const seg = parts[i] ?? '';
  const next = parts[i + 1] ?? '';
  if (ALWAYS.has(seg)) return true;
  if (seg === 'settings') {
    // Minha conta e a leitura das configurações da loja servem a todas as telas
    if (method === 'GET' && (next === '' || next === 'interest-rates')) return true;
    if (next === 'me') return true;
    return pages.includes('settings');
  }
  const rule = API_PAGES[seg];
  if (!rule) return false; // parte nova da API: fechada até alguém decidir quem usa
  const [full, readOnly] = rule;
  if (full.some((p) => pages.includes(p))) return true;
  return (method === 'GET' || method === 'HEAD') && readOnly.some((p) => pages.includes(p));
}
