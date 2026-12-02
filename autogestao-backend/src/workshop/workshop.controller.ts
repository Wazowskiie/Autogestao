import { Controller, Get, Post } from '@nestjs/common';
import { AuthenticatedUser } from '../auth/types/jwt-payload.type';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { WorkshopService } from './workshop.service';

@Controller('workshop')
export class WorkshopController {
  constructor(private readonly workshop: WorkshopService) {}

  /** Se a loja tem a oficina ligada (mostra o item no menu e a aba no Fechamento) */
  @Roles('owner', 'admin')
  @Get('status')
  status(@CurrentUser() u: AuthenticatedUser) { return this.workshop.status(u.dealershipId); }

  /** Lê a oficina agora, sem esperar os 10 minutos */
  @Roles('owner', 'admin')
  @Post('sync')
  sync(@CurrentUser() u: AuthenticatedUser) { return this.workshop.syncFor(u.dealershipId); }
}
