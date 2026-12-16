import { Controller, Get, Query } from '@nestjs/common';
import { AuthenticatedUser } from '../auth/types/jwt-payload.type';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { ReportsService } from './reports.service';

/** Relatórios (Configurações → Relatórios). Período: ?from=AAAA-MM-DD&to=AAAA-MM-DD (padrão: mês atual). Tipo: ?type=moto|car (sem ele, todos). */
@Roles('owner', 'admin')
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('sales')
  sales(@CurrentUser() user: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string, @Query('type') type?: string) {
    return this.reports.sales(user.dealershipId, from, to, type);
  }

  @Get('promissory')
  promissory(@CurrentUser() user: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string, @Query('type') type?: string) {
    return this.reports.promissory(user.dealershipId, from, to, type);
  }

  @Get('stock')
  stock(@CurrentUser() user: AuthenticatedUser, @Query('type') type?: string) {
    return this.reports.stock(user.dealershipId, type);
  }

  @Get('financial')
  financial(@CurrentUser() user: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.reports.financial(user.dealershipId, from, to);
  }
}
