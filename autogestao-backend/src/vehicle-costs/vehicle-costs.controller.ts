import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { IsDateString, IsIn, IsNumber, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
import { Type } from 'class-transformer';
import { AuthenticatedUser } from '../auth/types/jwt-payload.type';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { VehicleDetailsService } from '../vehicle-details/vehicle-details.service';
import { VehicleCostsService } from './vehicle-costs.service';

class CostExpenseDto {
  @IsString() @MinLength(1, { message: 'Informe a descrição' }) description: string;
  @IsNumber({}, { message: 'Valor inválido' }) @Min(0.01, { message: 'Informe o valor' }) @Type(() => Number) amount: number;
  @IsOptional() @IsDateString({}, { message: 'Data inválida' }) date?: string;
  @IsOptional() @IsString() supplier?: string;
  @IsOptional() @IsString() @MaxLength(40) orderNumber?: string;
  @IsOptional() @IsIn(['pending', 'paid']) status?: 'pending' | 'paid';
}
class UpdateCostExpenseDto {
  @IsOptional() @IsString() @MinLength(1, { message: 'Informe a descrição' }) description?: string;
  @IsOptional() @IsNumber({}, { message: 'Valor inválido' }) @Min(0.01, { message: 'Informe o valor' }) @Type(() => Number) amount?: number;
  @IsOptional() @IsDateString({}, { message: 'Data inválida' }) date?: string;
  @IsOptional() @IsString() supplier?: string;
  @IsOptional() @IsString() @MaxLength(40) orderNumber?: string;
  @IsOptional() @IsIn(['pending', 'paid']) status?: 'pending' | 'paid';
}

const uuid = new ParseUUIDPipe();

// Custos são da gerência: vendedor nunca vê. Quem tem tela escolhida precisa da "Gastos dos carros".
@Roles('owner', 'admin')
@Controller('vehicle-costs')
export class VehicleCostsController {
  constructor(private readonly costs: VehicleCostsService, private readonly details: VehicleDetailsService) {}

  @Get('expenses')
  expenses(@CurrentUser() user: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string, @Query('search') search?: string) {
    return this.costs.expenses(user.dealershipId, { from, to, search });
  }

  @Get('archive')
  archive(@CurrentUser() user: AuthenticatedUser, @Query('search') search?: string, @Query('group') group?: string) {
    return this.costs.archive(user.dealershipId, { search, group });
  }

  /** Veículos para escolher onde lançar o gasto */
  @Get('vehicles')
  vehicles(@CurrentUser() user: AuthenticatedUser, @Query('search') search?: string) {
    return this.costs.vehicles(user.dealershipId, search);
  }

  // Lançar, editar e apagar gastos: mesmas regras dos Lançamentos do veículo (Financeiro e lucro da venda acompanham)
  @Post('expenses/:vehicleId')
  create(@CurrentUser() user: AuthenticatedUser, @Param('vehicleId', uuid) vehicleId: string, @Body() dto: CostExpenseDto) {
    return this.details.createExpense(user.dealershipId, vehicleId, user.userId, { ...dto, kind: 'expense', addToCost: true });
  }

  @Patch('expenses/:vehicleId/:expenseId')
  update(@CurrentUser() user: AuthenticatedUser, @Param('vehicleId', uuid) vehicleId: string, @Param('expenseId', uuid) expenseId: string, @Body() dto: UpdateCostExpenseDto) {
    return this.details.updateExpense(user.dealershipId, vehicleId, expenseId, dto);
  }

  @Delete('expenses/:vehicleId/:expenseId')
  remove(@CurrentUser() user: AuthenticatedUser, @Param('vehicleId', uuid) vehicleId: string, @Param('expenseId', uuid) expenseId: string) {
    return this.details.deleteExpense(user.dealershipId, vehicleId, expenseId);
  }
}
