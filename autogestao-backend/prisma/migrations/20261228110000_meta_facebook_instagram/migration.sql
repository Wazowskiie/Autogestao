-- Página do Facebook (e Instagram ligado a ela) da loja: leads dos anúncios e mensagens do direct entram no CRM
CREATE TABLE IF NOT EXISTS "meta_pages" (
  "id" TEXT NOT NULL,
  "dealership_id" TEXT NOT NULL,
  "page_id" TEXT NOT NULL,
  "page_name" TEXT,
  "instagram_id" TEXT,
  "instagram_username" TEXT,
  "access_token_enc" TEXT NOT NULL,
  "app_secret_enc" TEXT,
  "verify_token" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "last_error" TEXT,
  "last_webhook_at" TIMESTAMP(3),
  "connected_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "meta_pages_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "meta_pages_dealership_id_key" ON "meta_pages"("dealership_id");
CREATE UNIQUE INDEX IF NOT EXISTS "meta_pages_page_id_key" ON "meta_pages"("page_id");
CREATE UNIQUE INDEX IF NOT EXISTS "meta_pages_instagram_id_key" ON "meta_pages"("instagram_id");
CREATE UNIQUE INDEX IF NOT EXISTS "meta_pages_verify_token_key" ON "meta_pages"("verify_token");
ALTER TABLE "meta_pages" ADD CONSTRAINT "meta_pages_dealership_id_fkey" FOREIGN KEY ("dealership_id") REFERENCES "dealerships"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "meta_pages" ENABLE ROW LEVEL SECURITY;

-- Mensagens do Messenger/Instagram e leads de formulário recebidos (evita duplicar quando a Meta reenvia)
CREATE TABLE IF NOT EXISTS "social_messages" (
  "id" TEXT NOT NULL,
  "dealership_id" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "external_id" TEXT NOT NULL,
  "sender_id" TEXT NOT NULL,
  "customer_id" TEXT,
  "lead_id" TEXT,
  "direction" TEXT NOT NULL DEFAULT 'in',
  "body" TEXT,
  "sent_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "social_messages_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "social_messages_external_id_key" ON "social_messages"("external_id");
CREATE INDEX IF NOT EXISTS "social_messages_dealership_id_platform_sender_id_idx" ON "social_messages"("dealership_id", "platform", "sender_id");
ALTER TABLE "social_messages" ADD CONSTRAINT "social_messages_dealership_id_fkey" FOREIGN KEY ("dealership_id") REFERENCES "dealerships"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "social_messages" ADD CONSTRAINT "social_messages_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "social_messages" ENABLE ROW LEVEL SECURITY;
