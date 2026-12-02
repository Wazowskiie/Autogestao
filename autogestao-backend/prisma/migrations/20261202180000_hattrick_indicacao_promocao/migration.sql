-- Hat-trick: bônus para o vendedor que fizer 3 vendas no mesmo dia (0 = desligado)
ALTER TABLE "dealerships" ADD COLUMN "hat_trick_bonus" DECIMAL(12,2) NOT NULL DEFAULT 200;
-- Tipo da despesa da venda: other | referral (comissão por indicação) | promo (promoção do mês)
ALTER TABLE "sale_expenses" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'other';
