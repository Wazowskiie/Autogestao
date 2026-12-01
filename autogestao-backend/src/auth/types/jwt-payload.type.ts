import { UserRole } from '../../generated/prisma/client';

export interface JwtPayload {
  sub: string;
  dealershipId: string;
  role: UserRole;
}

export interface AuthenticatedUser {
  userId: string;
  dealershipId: string;
  role: UserRole;
  /** Telas liberadas (acesso personalizado pelo dono). null = padrão da função */
  pages?: string[] | null;
}
