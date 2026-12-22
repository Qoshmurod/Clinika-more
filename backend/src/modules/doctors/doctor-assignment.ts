import { BadRequestException } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import { UserStatus } from '../../common/constants/enums';
import { MedicalService } from '../services/entities/service.entity';
import { DoctorService } from './entities/doctor-service.entity';
import { Doctor } from './entities/doctor.entity';

export interface ServiceDoctorPair {
  serviceId: string;
  doctorId: string;
  measure?: number;
  receivedAmount?: number;
  /** The line belongs to this service package (checkout prices it from the package). */
  packageId?: string | null;
}

export interface ResolvedServiceDoctor {
  service: MedicalService;
  doctor: Doctor;
  measure?: number;
  receivedAmount?: number;
  packageId?: string | null;
}

export interface ResolvePairsOptions {
  /** Reject services / departments switched off in the catalogue (checkout, new contracts). */
  requireActiveService: boolean;
  /** Reject doctors who are not taking patients right now. Default true; contract drafts pass false. */
  requireAvailableDoctor?: boolean;
}

/** Validates (service, doctor) pairs: both exist, the doctor is active and provides the service. Keeps input order. */
export const resolveServiceDoctorPairs = async (
  manager: EntityManager,
  pairs: ServiceDoctorPair[],
  options: ResolvePairsOptions,
): Promise<ResolvedServiceDoctor[]> => {
  const keys = new Set(pairs.map((p) => `${p.serviceId}:${p.doctorId}`));
  if (keys.size !== pairs.length) throw new BadRequestException('Duplicate service/doctor pair in items');
  const serviceIds = [...new Set(pairs.map((p) => p.serviceId))];
  const doctorIds = [...new Set(pairs.map((p) => p.doctorId))];

  const services = await manager.getRepository(MedicalService).find({ where: { id: In(serviceIds) }, relations: { department: true } });
  const doctors = await manager.getRepository(Doctor).find({ where: { id: In(doctorIds) }, relations: { user: true } });
  const links = await manager.getRepository(DoctorService).find({ where: { serviceId: In(serviceIds), doctorId: In(doctorIds) } });
  const linkSet = new Set(links.map((l) => `${l.serviceId}:${l.doctorId}`));

  return pairs.map((pair) => {
    const service = services.find((s) => s.id === pair.serviceId);
    if (!service) throw new BadRequestException(`Service ${pair.serviceId} not found`);
    if (options.requireActiveService && (!service.isActive || !service.department?.isActive)) {
      throw new BadRequestException(`Service "${service.name}" is not active`);
    }
    const doctor = doctors.find((d) => d.id === pair.doctorId);
    if (!doctor) throw new BadRequestException(`Doctor ${pair.doctorId} not found`);
    const doctorName = `${doctor.user?.lastName ?? ''} ${doctor.user?.firstName ?? ''}`.trim();
    if (doctor.user?.status !== UserStatus.ACTIVE) throw new BadRequestException(`Doctor ${doctorName} is not active`);
    if ((options.requireAvailableDoctor ?? true) && !doctor.isAvailable) {
      throw new BadRequestException(`Doctor ${doctorName} is not accepting patients now`);
    }
    if (!linkSet.has(`${service.id}:${doctor.id}`)) {
      throw new BadRequestException(`Doctor ${doctorName} does not provide "${service.name}"`);
    }
    return { service, doctor, measure: pair.measure, receivedAmount: pair.receivedAmount, packageId: pair.packageId ?? null };
  });
};
