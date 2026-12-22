import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EquipmentController, QcController } from './equipment.controller';
import { EquipmentService } from './equipment.service';
import { EquipmentWatchService } from './equipment-watch.service';
import { EquipmentEvent } from './entities/equipment-event.entity';
import { Equipment } from './entities/equipment.entity';
import { QcMaterial, QcResult } from './entities/qc.entity';
import { QcService } from './qc.service';

/** Lab equipment (verification / service due dates, log, alerts) and internal quality control (Westgard). */
@Module({
  imports: [TypeOrmModule.forFeature([Equipment, EquipmentEvent, QcMaterial, QcResult])],
  controllers: [EquipmentController, QcController],
  providers: [EquipmentService, QcService, EquipmentWatchService],
})
export class EquipmentModule {}
