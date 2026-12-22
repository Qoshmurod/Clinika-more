// Creates an ACTIVE demo contract (half prepaid) and prints its links:  node test/smoke/demo-contract.mjs
import { client, createPatient, expectStatus, login, pickServices } from './lib.mjs';

const reg = client(await login('registrar01'));
const patient = await createPatient(reg);
const [a, b] = await pickServices(reg, 2);
const draft = expectStatus(await reg.post('/patient-contracts', {
  patientId: patient.id,
  diagnosis: 'Surunkali gipertoniya, II bosqich. Kardiologik reabilitatsiya kursi tavsiya etiladi.',
  items: [
    { serviceId: a.service.id, quantity: 5, price: Math.round(a.service.price * 0.85), doctorId: a.doctor.id },
    { serviceId: b.service.id, quantity: 2 },
  ],
  paymentTerms: '50% oldindan, qolgan qismi kurs davomida',
}), 201, 'create').data;
const active = expectStatus(await reg.post(`/patient-contracts/${draft.id}/activate`, {
  initialPayment: { amount: Math.round(draft.totalAmount / 2), method: 'CASH' },
}), 200, 'activate').data;
const app = process.env.APP_BASE ?? 'http://localhost:3000';
console.log(`contract: ${active.contractNumber} (${active.status}, ${active.paymentStatus})`);
console.log(`staff:    ${app}/registrar/contracts/${active.id}`);
console.log(`verify:   ${app}/verify-contract/${active.verificationToken}`);
