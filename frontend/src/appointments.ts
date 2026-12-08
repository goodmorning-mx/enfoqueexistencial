import type { Hour, PlaceType, Plan } from './pricing';

export const apiUrl = (import.meta.env.VITE_API_URL ?? 'http://localhost:8000').replace(/\/$/, '');
const storageKey = 'yoexisto-appointment-codes';
export const trackingCodePattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

export type Availability = { blocked: Hour[]; accepting_requests: boolean };
export type AppointmentStatus = 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'expired';
export const paymentMethods = ['Efectivo', 'Transferencia bancaria'] as const;
type Payment = (typeof paymentMethods)[number];
export type Appointment = { id: string; day: string; hours: Hour[]; status: AppointmentStatus };
export type TrackedAppointment = Appointment & { code: string };
export type OwnerAppointment = Appointment & { name: string; place: string; modality: PlaceType; plan: Plan; payment: Payment };
export type AppointmentDecision = 'approve' | 'decline' | 'cancel';

export const statusLabels: Record<AppointmentStatus, string> = {
  pending: 'Pendiente de aprobación',
  confirmed: 'Agendada',
  declined: 'No aceptada',
  cancelled: 'Cancelada',
  expired: 'Vencida',
};

export class AppointmentRequestError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(apiUrl + '/appointments' + path, { cache: 'no-store', credentials: 'omit', ...options });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const message = typeof data?.detail === 'string' ? data.detail : 'No se pudo completar la consulta. Inténtalo de nuevo.';
    throw new AppointmentRequestError(message, response.status);
  }
  return data as T;
}

function post(body: unknown, token?: string): RequestInit {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (token) headers.set('Authorization', 'Bearer ' + token);
  return { method: 'POST', body: JSON.stringify(body), headers };
}

export const getAvailability = (day: string, signal?: AbortSignal) =>
  request<Availability>('/availability?' + new URLSearchParams({ day }), { signal });

export const createAppointment = (body: {
  code: string; day: string; hours: Hour[]; name: string; place: string; modality: PlaceType; plan: Plan; payment: Payment;
}) => request<Appointment>('', post(body));

export async function lookupAppointments(codes: string[]) {
  const chunks = Array.from({ length: Math.ceil(codes.length / 50) }, (_, index) => codes.slice(index * 50, index * 50 + 50));
  const results = await Promise.all(chunks.map(batch => request<{ appointments: TrackedAppointment[] }>('/status', post({ codes: batch }))));
  const byCode = new Map(results.flatMap(entry => entry.appointments).map(appointment => [appointment.code, appointment]));
  return codes.flatMap(code => {
    const appointment = byCode.get(code);
    return appointment ? [appointment] : [];
  });
}

export const listOwnerAppointments = (token: string) =>
  request<{ appointments: OwnerAppointment[] }>('/owner', { headers: { Authorization: 'Bearer ' + token } });
export const decideAppointment = (id: string, action: AppointmentDecision, token: string) =>
  request<Appointment>('/owner/' + encodeURIComponent(id), post({ action }, token));

export function readTrackingCodes(): string[] {
  try {
    const codes: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    return Array.isArray(codes) ? codes.filter((code): code is string => typeof code === 'string' && trackingCodePattern.test(code)) : [];
  } catch {
    return [];
  }
}

export function rememberTrackingCode(code: string) {
  try {
    localStorage.setItem(storageKey, JSON.stringify([code, ...readTrackingCodes().filter(current => current !== code)]));
  } catch {
    // The user can still save the displayed code and look it up on another device.
  }
}

const dateFormatter = new Intl.DateTimeFormat('es-MX', { dateStyle: 'long', timeZone: 'UTC' });
export const appointmentDate = (day: string) => dateFormatter.format(new Date(day + 'T12:00:00Z'));
