-- Débitos do veículo que entrou na troca (multas, IPVA, licenciamento...).
-- trade_in_value = quanto foi abatido na venda (avaliação − débitos).
-- O custo do veículo continua sendo a avaliação cheia: crédito ao cliente + débitos que a loja quita.
ALTER TABLE "vehicles" ADD COLUMN "trade_in_value" DECIMAL(12,2);
ALTER TABLE "vehicles" ADD COLUMN "trade_in_debts" JSONB;
