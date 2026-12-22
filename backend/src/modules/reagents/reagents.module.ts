import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ExpiryWatchService } from './expiry-watch.service';
import { ReagentLot } from './entities/reagent-lot.entity';
import { ReagentMovement } from './entities/reagent-movement.entity';
import { Reagent } from './entities/reagent.entity';
import { ReagentsController } from './reagents.controller';
import { ReagentsService } from './reagents.service';

/** Reagent / consumable stock: ledger of receipts and usage, low-stock and batch-expiry alerts to the security Telegram chat. */
@Module({
  imports: [TypeOrmModule.forFeature([Reagent, ReagentMovement, ReagentLot])],
  controllers: [ReagentsController],
  providers: [ReagentsService, ExpiryWatchService],
  exports: [ReagentsService],
})
export class ReagentsModule {}
