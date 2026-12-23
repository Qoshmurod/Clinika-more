import { Module } from '@nestjs/common';
import { TemperatureLogController } from './temperature-log.controller';
import { TemperatureLogService } from './temperature-log.service';

/** Temperature readings of fridges, freezers and thermostats. */
@Module({
  controllers: [TemperatureLogController],
  providers: [TemperatureLogService],
})
export class TemperatureLogModule {}
