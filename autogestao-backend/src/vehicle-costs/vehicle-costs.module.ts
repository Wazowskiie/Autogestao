import { Module } from '@nestjs/common';
import { VehicleCostsController } from './vehicle-costs.controller';
import { VehicleCostsService } from './vehicle-costs.service';
import { VehicleDetailsModule } from '../vehicle-details/vehicle-details.module';

@Module({ imports: [VehicleDetailsModule], controllers: [VehicleCostsController], providers: [VehicleCostsService] })
export class VehicleCostsModule {}
