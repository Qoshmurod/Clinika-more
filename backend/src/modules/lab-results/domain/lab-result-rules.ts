import { extname } from 'path';
import { Role } from '../../../common/constants/enums';
import { FileKind } from '../../../common/files/upload';
import { hasAnyPermission } from '../../../common/permissions/effective-permissions';
import { PermissionCode } from '../../../common/permissions/permissions.catalog';

/** A result is the analyser's PDF or a photo of the printout. */
export const RESULT_FILE_KINDS: FileKind[] = ['pdf', 'jpg', 'png', 'webp'];

export const MAX_TITLE_LENGTH = 200;

export interface ResultActor {
  id: string;
  role: Role;
  doctorId: string | null;
  isSuperAdmin: boolean;
  permissions: readonly PermissionCode[];
}

export const canManageResults = (user: ResultActor): boolean => hasAnyPermission(user, ['LAB_RESULTS_MANAGE']);

/**
 * Staff with LAB_RESULTS_MANAGE upload to any patient, with or without a visit. A doctor (the laborant) uploads only
 * to a visit of their own queue.
 */
export const canUploadResult = (user: ResultActor, ticket: { doctorId: string | null } | null): boolean => {
  if (canManageResults(user)) return true;
  return user.role === Role.DOCTOR && !!ticket && !!user.doctorId && ticket.doctorId === user.doctorId;
};

/** LAB_RESULTS_MANAGE, or the person who uploaded the file (a wrong file is taken back by its uploader). */
export const canDeleteResult = (user: ResultActor, result: { createdById: string | null }): boolean =>
  canManageResults(user) || (!!result.createdById && result.createdById === user.id);

/** Given title, else the visit's service names, else the file name without its extension. */
export const resultTitle = (given: string | null | undefined, serviceNames: string[], fileName: string): string => {
  const fromServices = serviceNames.map((n) => n.trim()).filter(Boolean).join(', ');
  const fromFile = fileName.slice(0, fileName.length - extname(fileName).length).trim();
  const title = given?.trim() || fromServices || fromFile || fileName;
  return title.slice(0, MAX_TITLE_LENGTH);
};
