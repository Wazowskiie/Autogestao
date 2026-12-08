-- Taxa de alienação cobrada na venda com promissórias (paga à parte, junto da entrada)
ALTER TABLE "sales" ADD COLUMN "alienation_fee" DECIMAL(12,2) NOT NULL DEFAULT 0;
-- Quando a venda foi editada pela última vez (e por quem)
ALTER TABLE "sales" ADD COLUMN "edited_at" TIMESTAMP(3);
ALTER TABLE "sales" ADD COLUMN "edited_by_id" TEXT;
