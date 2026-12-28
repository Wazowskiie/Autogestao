import { request } from "./api";

/** Página do Facebook (e Instagram ligado a ela): leads dos anúncios e mensagens do direct entram no CRM */
export interface MetaPageInfo {
  connected: boolean; status?: string; pageId?: string; pageName?: string | null; instagramUsername?: string | null;
  lastError?: string | null; lastWebhookAt?: string | null; connectedAt?: string | null; hasAppSecret?: boolean;
  verifyToken?: string; webhookUrl: string; usesGlobalToken: boolean; hasGlobalSecret: boolean;
}
export const getMetaPage = () => request<MetaPageInfo>("/meta/page");
export const connectMetaPage = (body: { pageId: string; accessToken?: string; appSecret?: string }) => request<MetaPageInfo>("/meta/page", { method: "POST", body });
export const removeMetaPage = () => request<{ success: boolean }>("/meta/page", { method: "DELETE" });
