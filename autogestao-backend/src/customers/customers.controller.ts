import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { AuthenticatedUser } from '../auth/types/jwt-payload.type';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { Throttle } from '@nestjs/throttler';
import { CustomersService } from './customers.service';
import { DocumentLookupService } from './document-lookup.service';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { QueryCustomerDto } from './dto/query-customer.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';

@Controller('customers')
export class CustomersController {
  constructor(
    private readonly customersService: CustomersService,
    private readonly lookup: DocumentLookupService,
  ) {}

  /** Endereço pelo CEP, para preencher o cadastro */
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('lookup/cep/:cep')
  lookupCep(@Param('cep') cep: string) {
    return this.lookup.lookupCep(cep);
  }

  /** Dados do cliente pelo CPF ou CNPJ, para preencher o cadastro */
  @Roles('owner', 'admin', 'seller')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @Get('lookup/document/:document')
  lookupDocument(@CurrentUser() user: AuthenticatedUser, @Param('document') document: string) {
    return this.lookup.lookupDocument(user.dealershipId, document);
  }

  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser, @Query() query: QueryCustomerDto) {
    return this.customersService.findAll(user.dealershipId, query, user);
  }

  @Get(':id/history')
  history(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.customersService.history(user.dealershipId, id, user);
  }

  @Get(':id')
  findOne(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.customersService.findOne(user.dealershipId, id, user);
  }

  @Roles('owner', 'admin', 'seller')
  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateCustomerDto) {
    return this.customersService.create(user.dealershipId, dto, user);
  }

  @Roles('owner', 'admin', 'seller')
  @Patch(':id')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateCustomerDto,
  ) {
    return this.customersService.update(user.dealershipId, id, dto, user);
  }

  @Roles('owner', 'admin')
  @Delete(':id')
  remove(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.customersService.remove(user.dealershipId, id);
  }
}
