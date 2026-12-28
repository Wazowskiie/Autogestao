import { InterestRatesModule } from './interest-rates/interest-rates.module';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller';
import { AuthModule } from './auth/auth.module';
import { BillingModule } from './billing/billing.module';
import { CustomersModule } from './customers/customers.module';
import { FinancialModule } from './financial/financial.module';
import { FocusNfeModule } from './fiscal/focus-nfe/focus-nfe.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { PageAccessGuard } from './common/guards/page-access.guard';
import { LeadsModule } from './leads/leads.module';
import { PartsModule } from './parts/parts.module';
import { WorkshopModule } from './workshop/workshop.module';
import { MailModule } from './mail/mail.service';
import { PrismaModule } from './prisma/prisma.module';
import { PromissoryNotesModule } from './promissory-notes/promissory-notes.module';
import { SalesModule } from './sales/sales.module';
import { ReservationsModule } from './reservations/reservations.module';
import { VehicleCostsModule } from './vehicle-costs/vehicle-costs.module';
import { WhatsappModule } from './whatsapp/whatsapp.module';
import { EsignModule } from './esign/esign.module';
import { AdsModule } from './ads/ads.module';
import { SellersModule } from './sellers/sellers.module';
import { StorefrontModule } from './storefront/storefront.module';
import { VehiclesModule } from './vehicles/vehicles.module';
import { RenaveModule } from './renave/renave.module';
import { ChatModule } from './chat/chat.module';
import { CrmModule } from './crm/crm.module';
import { VehicleDetailsModule } from './vehicle-details/vehicle-details.module';
import { AssistantModule } from './assistant/assistant.module';
import { SettingsModule } from './settings/settings.module';
import { PlansModule } from './plans/plans.module';
import { ReportsModule } from './reports/reports.module';
import { MetaModule } from './meta/meta.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ChatModule,
    CrmModule,
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }]),
    InterestRatesModule,
    PrismaModule,
    PlansModule,
    AuthModule,
    VehiclesModule,
    VehicleDetailsModule,
    AssistantModule,
    SettingsModule,
    RenaveModule, 
    CustomersModule,
    LeadsModule,
    SalesModule,
    ReservationsModule,
    VehicleCostsModule,
    WhatsappModule,
    EsignModule,
    AdsModule,
    SellersModule,
    FinancialModule,
    ReportsModule,
    MetaModule,
    PromissoryNotesModule,
    PartsModule,
    WorkshopModule,
    MailModule,
    StorefrontModule,
    // Cobrança (Asaas) e NF-e (Focus) ficam ligadas, a não ser que o .env diga "false"
    ...(process.env.ENABLE_BILLING !== 'false' ? [BillingModule] : []),
    ...(process.env.ENABLE_FISCAL !== 'false' ? [FocusNfeModule] : []),
  ],
  controllers: [AppController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: PageAccessGuard },
  ],
})
export class AppModule {}
