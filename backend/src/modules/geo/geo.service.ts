import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { GeoRegion } from './entities/geo.entities';

@Injectable()
export class GeoService {
  /** Changes only with a migration, i.e. with a restart. */
  private cache: Promise<GeoRegion[]> | null = null;

  constructor(@InjectRepository(GeoRegion) private readonly regions: Repository<GeoRegion>) {}

  findAll(): Promise<GeoRegion[]> {
    this.cache ??= this.regions.find({ relations: { units: true }, order: { id: 'ASC', units: { id: 'ASC' } } }).catch((e: unknown) => {
      this.cache = null;
      throw e;
    });
    return this.cache;
  }

  /** 400 unless the region exists and the district is one of it. */
  async assertPlace(regionId: number | null | undefined, districtId: number | null | undefined): Promise<void> {
    if (regionId == null && districtId == null) return;
    if (regionId == null) throw new BadRequestException('Choose the region of the district');
    const region = (await this.findAll()).find((r) => r.id === regionId);
    if (!region) throw new BadRequestException('Unknown region');
    if (districtId != null && !region.units?.some((u) => u.id === districtId)) throw new BadRequestException('The district is not in this region');
  }
}
