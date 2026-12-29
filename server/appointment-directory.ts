import type { PoolConnection } from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2';

// Clinic-owned specialties identify their doctors. Shared specialties require an active clinic account.
const scope = `(s.clinic_id=? OR (s.clinic_id IS NULL AND EXISTS (
 SELECT 1 FROM users u WHERE u.clinic_id=? AND u.doctor_id=m.idmed AND u.account_status='active'
)))`;
export async function appointmentDoctors(c: Pick<PoolConnection, 'execute'>, clinicId: number, doctorId?: number) {
  const [rows] = await c.execute<RowDataPacket[]>(`SELECT m.idmed,m.noms_med,s.idSpec AS serviceId,s.libelle_spec
    FROM medecin m INNER JOIN specialite s ON s.idSpec=m.idspec
    WHERE ${scope}${doctorId === undefined ? '' : ' AND m.idmed=?'}
    ORDER BY s.libelle_spec,s.idSpec,m.idmed${doctorId === undefined ? '' : ' FOR UPDATE'}`,
  doctorId === undefined ? [clinicId, clinicId] : [clinicId, clinicId, doctorId]);
  return rows;
}
