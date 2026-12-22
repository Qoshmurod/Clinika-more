import { Module } from '@nestjs/common';
import { SystemController } from './system.controller';
import { UpdateStateService } from './update-state.service';

@Module({
  controllers: [SystemController],
  providers: [UpdateStateService],
})
export class SystemModule {}
