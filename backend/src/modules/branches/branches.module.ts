import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GeoModule } from '../geo/geo.module';
import { BranchDirectory } from './branch-directory.service';
import { BranchesController } from './branches.controller';
import { BranchesService } from './branches.service';
import { Branch } from './entities/branch.entity';

/** Global: the scope guard, settings and background jobs of every module need the branch list. */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([Branch]), GeoModule],
  controllers: [BranchesController],
  providers: [BranchDirectory, BranchesService],
  exports: [BranchDirectory],
})
export class BranchesModule {}
