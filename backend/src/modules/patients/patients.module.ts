import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GeoModule } from '../geo/geo.module';
import { OrganizationContractsModule } from '../organization-contracts/organization-contracts.module';
import { Patient } from './entities/patient.entity';
import { PatientsController } from './patients.controller';
import { PatientImportService } from './patient-import.service';
import { PatientsService } from './patients.service';

@Module({
  imports: [TypeOrmModule.forFeature([Patient]), OrganizationContractsModule, GeoModule],
  controllers: [PatientsController],
  providers: [PatientsService, PatientImportService],
  exports: [PatientsService],
})
export class PatientsModule {}
