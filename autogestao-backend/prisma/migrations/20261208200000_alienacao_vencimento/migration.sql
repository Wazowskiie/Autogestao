-- A taxa de alienação vira uma promissória própria: vencimento escolhido na venda
ALTER TABLE "sales" ADD COLUMN "alienation_due_date" TIMESTAMP(3);
