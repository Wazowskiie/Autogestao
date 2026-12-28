import { Body, Controller, Delete, Get, Header, Headers, HttpCode, Post, Query, Req } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import type { Request } from 'express';
import { AuthenticatedUser } from '../auth/types/jwt-payload.type';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { MetaService } from './meta.service';

class ConnectMetaDto {
  @IsString() @MaxLength(40) pageId: string;
  @IsOptional() @IsString() @MaxLength(1000) accessToken?: string;
  @IsOptional() @IsString() @MaxLength(200) appSecret?: string;
}

/** Facebook/Instagram da loja (Configurações → Integrações) */
@Roles('owner', 'admin')
@Controller('meta')
export class MetaController {
  constructor(private readonly meta: MetaService) {}
  @Get('page') page(@CurrentUser() u: AuthenticatedUser) { return this.meta.page(u); }
  @Post('page') connect(@CurrentUser() u: AuthenticatedUser, @Body() dto: ConnectMetaDto) { return this.meta.connect(u, dto); }
  @Delete('page') remove(@CurrentUser() u: AuthenticatedUser) { return this.meta.remove(u); }
}

/** Endereço que a Meta chama (leads dos anúncios e mensagens do direct). Segurança: token de verificação e assinatura. */
@Public()
@SkipThrottle()
@Controller('meta/webhook')
export class MetaWebhookController {
  constructor(private readonly meta: MetaService) {}

  @Get()
  @Header('Content-Type', 'text/plain')
  verify(@Query('hub.mode') mode?: string, @Query('hub.verify_token') token?: string, @Query('hub.challenge') challenge?: string) {
    return this.meta.verify(mode, token, challenge);
  }

  @Post()
  @HttpCode(200)
  receive(@Req() req: Request & { rawBody?: Buffer }, @Headers('x-hub-signature-256') signature: string | undefined, @Body() body: unknown) {
    return this.meta.receive(req.rawBody, signature, body);
  }
}
