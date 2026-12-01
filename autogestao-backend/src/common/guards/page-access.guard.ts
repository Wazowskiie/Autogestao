import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { AuthenticatedUser } from '../../auth/types/jwt-payload.type';
import { pageAllows } from '../page-access';

/** Bloqueia, para quem tem telas escolhidas pelo dono, tudo que essas telas não usam */
@Injectable()
export class PageAccessGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<{ user?: AuthenticatedUser; method: string; originalUrl?: string; url: string }>();
    const pages = req.user?.pages;
    if (!req.user || !Array.isArray(pages)) return true; // rota pública ou acesso padrão da função
    if (pageAllows(pages, req.method, req.originalUrl ?? req.url)) return true;
    throw new ForbiddenException('Seu acesso não inclui esta parte do sistema. Fale com o dono da loja.');
  }
}
