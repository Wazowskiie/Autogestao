import { Module } from '@nestjs/common';
import { TokenEncryptionService } from '../common/crypto/token-encryption.service';
import { MetaController, MetaWebhookController } from './meta.controller';
import { MetaService } from './meta.service';

@Module({ controllers: [MetaController, MetaWebhookController], providers: [MetaService, TokenEncryptionService] })
export class MetaModule {}
