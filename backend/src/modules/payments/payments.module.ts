import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DayCloseModule } from '../day-close/day-close.module';
import { OrganizationContractsModule } from '../organization-contracts/organization-contracts.module';
import { QueuesModule } from '../queues/queues.module';
import { TelegramBotModule } from '../telegram-bot/telegram-bot.module';
import { Contract } from './entities/contract.entity';
import { PaymentItem } from './entities/payment-item.entity';
import { PaymentTransaction } from './entities/payment-transaction.entity';
import { Payment } from './entities/payment.entity';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

@Module({
  imports: [TypeOrmModule.forFeature([Payment, PaymentItem, PaymentTransaction, Contract]), QueuesModule, DayCloseModule, OrganizationContractsModule, TelegramBotModule],
  controllers: [PaymentsController],
  providers: [PaymentsService],
  exports: [PaymentsService],
})
export class PaymentsModule {}
