import { Controller, Get, Query } from '@nestjs/common';
import { AuthenticatedUser } from '../auth/types/jwt-payload.type';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { VehicleCostsService } from './vehicle-costs.service';

// Custos são da gerência: vendedor nunca vê. Quem tem tela escolhida precisa da "Gastos dos carros".
@Roles('owner', 'admin')
@Controller('vehicle-costs')
export class VehicleCostsController {
  constructor(private readonly costs: VehicleCostsService) {}

  @Get('expenses')
  expenses(@CurrentUser() user: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string, @Query('search') search?: string) {
    return this.costs.expenses(user.dealershipId, { from, to, search });
  }

  @Get('archive')
  archive(@CurrentUser() user: AuthenticatedUser, @Query('search') search?: string, @Query('group') group?: string) {
    return this.costs.archive(user.dealershipId, { search, group });
  }
}
