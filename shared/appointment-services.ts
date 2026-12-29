type Doctor = { id: number; specialty: string; serviceId?: number };
export const appointmentServiceKey = (doctor: Doctor) => doctor.serviceId ? `service:${doctor.serviceId}` : `name:${doctor.specialty}`;
export function appointmentServiceChoices<T extends Doctor>(doctors: T[]) {
  const services = new Map<string, { key: string; name: string; doctors: T[] }>();
  for (const doctor of doctors) {
    const key = appointmentServiceKey(doctor);
    const service = services.get(key) ?? { key, name: doctor.specialty, doctors: [] };
    service.doctors.push(doctor);
    services.set(key, service);
  }
  return [...services.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}
