-- Pré-venda: a moto sai da vitrine e fica "em pré-venda" até o contrato ser entregue e a venda confirmada
ALTER TYPE "VehicleStatus" ADD VALUE IF NOT EXISTS 'presale';

-- Venda em pré-venda guarda os dados para a confirmação; quem confirmou e quando
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "presale_data" JSONB;
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "confirmed_at" TIMESTAMP(3);
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "confirmed_by_id" TEXT;

-- Prazo (dias) para o vendedor entregar o contrato
ALTER TABLE "dealerships" ADD COLUMN IF NOT EXISTS "presale_deadline_days" INTEGER NOT NULL DEFAULT 3;

-- Veículo da troca: em nome de quem está o documento e observações
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "document_owner_name" TEXT;
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "trade_in_notes" TEXT;
