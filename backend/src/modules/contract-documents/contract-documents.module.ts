import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ContractDocumentsPdfService } from './contract-documents-pdf.service';
import { ContractDocumentsController } from './contract-documents.controller';
import { ContractDocumentsService } from './contract-documents.service';
import { ContractRequisites } from './entities/contract-requisites.entity';
import { ContractSettlement } from './entities/contract-settlement.entity';

/** Organization contract documents: monthly act, invoice, patient register, reconciliation act; organization payments. */
@Module({
  imports: [TypeOrmModule.forFeature([ContractRequisites, ContractSettlement])],
  controllers: [ContractDocumentsController],
  providers: [ContractDocumentsService, ContractDocumentsPdfService],
})
export class ContractDocumentsModule {}
