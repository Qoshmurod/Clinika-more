import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ServicePackage, ServicePackageItem } from './entities/service-package.entity';
import { ServicePackagesController } from './service-packages.controller';
import { ServicePackagesService } from './service-packages.service';

/** Service packages (several services for one price). Global: checkout and payment edit price package lines. */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([ServicePackage, ServicePackageItem])],
  controllers: [ServicePackagesController],
  providers: [ServicePackagesService],
  exports: [ServicePackagesService],
})
export class ServicePackagesModule {}
