import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DayCloseController } from './day-close.controller';
import { DayCloseService } from './day-close.service';
import { DayClosureItem } from './entities/day-closure-item.entity';
import { DayClosure } from './entities/day-closure.entity';

/** Exports `DayCloseService` so payments can lock closed days (`assertOpen`). */
@Module({
  imports: [TypeOrmModule.forFeature([DayClosure, DayClosureItem])],
  controllers: [DayCloseController],
  providers: [DayCloseService],
  exports: [DayCloseService],
})
export class DayCloseModule {}
