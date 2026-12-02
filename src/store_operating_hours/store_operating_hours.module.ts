import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StoreOperatingHours } from './entities/store_operating_hour.entity';
import { Store } from 'src/stores/entities/store.entity';
import { User } from 'src/users/entities/users.entity';
import { StoreOperatingHoursService } from './store_operating_hours.service';
import { StoreOperatingHoursController } from './store_operating_hours.controller';

@Module({
  imports: [TypeOrmModule.forFeature([StoreOperatingHours, Store, User])],
  controllers: [StoreOperatingHoursController],
  providers: [StoreOperatingHoursService],
  exports: [StoreOperatingHoursService, TypeOrmModule],
})
export class StoreOperatingHoursModule {}
