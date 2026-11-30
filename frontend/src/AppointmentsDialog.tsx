import { createAuthClient, type AuthTokens } from '@goodmorning/gm-auth';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  apiUrl, AppointmentRequestError, appointmentDate, decideAppointment, listOwnerAppointments, lookupAppointments,
  readTrackingCodes, rememberTrackingCode, statusLabels, trackingCodePattern,
  type Appointment, type AppointmentDecision, type OwnerAppointment, type TrackedAppointment,
} from './appointments';
import { dismissOnBackdrop } from './dialogBackdrop';
import { hourLabel } from './pricing';

const authClient = createAuthClient(apiUrl);

function AppointmentHeading({ appointment }: { appointment: Appointment }) {
  return <>
    <h3>{appointmentDate(appointment.day)}</h3>
    <p>{appointment.hours.map(hourLabel).join(' · ')} · CDMX</p>
    <strong className="appointment-status">{statusLabels[appointment.status]}</strong>
  </>;
}

function OwnerPanel({ onScheduleChange }: { onScheduleChange: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [session, setSession] = useState<AuthTokens | null>(null);
  const [rows, setRows] = useState<OwnerAppointment[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState<{ id: string; action: AppointmentDecision } | null>(null);
  const plans = { single: 'Sesión única', first: 'Primera valoración', monthly: 'Paquete de 4' };

  function clearSession() {
    setSession(null);
    setRows([]);
    setConfirmation(null);
  }

  function handleOwnerError(problem: unknown) {
    if (problem instanceof AppointmentRequestError && (problem.status === 401 || problem.status === 403)) {
      clearSession();
      setError(problem.status === 401 ? 'La sesión venció. Vuelve a iniciar sesión.' : problem.message);
      return;
    }
    setError(problem instanceof Error ? problem.message : 'No se pudo consultar la agenda.');
  }

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setPassword('');
    try {
      const tokens = await authClient.login(email.trim(), password);
      try {
        setRows((await listOwnerAppointments(tokens.access_token)).appointments);
        setSession(tokens);
      } catch (problem) {
        void authClient.logout(tokens.refresh_token).catch(() => {});
        handleOwnerError(problem);
      }
    } catch {
      setError('No pudimos iniciar sesión. Revisa tu correo, tu contraseña y que el acceso esté habilitado.');
    } finally {
      setBusy(false);
    }
  }

  async function refresh(token: string) {
    setBusy(true);
    setError('');
    try {
      setRows((await listOwnerAppointments(token)).appointments);
    } catch (problem) {
      handleOwnerError(problem);
    } finally {
      setBusy(false);
    }
  }

  async function apply(id: string, action: AppointmentDecision, token: string) {
    setBusy(true);
    setConfirmation(null);
    setError('');
    try {
      const updated = await decideAppointment(id, action, token);
      setRows(current => current.flatMap(row => {
        if (row.id !== id) return [row];
        return updated.status === 'confirmed' ? [{ ...row, ...updated }] : [];
      }));
      onScheduleChange();
    } catch (problem) {
      handleOwnerError(problem);
    } finally {
      setBusy(false);
    }
  }

  if (!session) return <form className="booking-form" onSubmit={signIn}>
    <div className="appointment-field fields">
      <label>Correo electrónico<input type="email" autoComplete="username" required value={email} maxLength={320}
        onChange={event => setEmail(event.target.value)} /></label>
      <label>Contraseña<input type="password" autoComplete="current-password" required value={password}
        onChange={event => setPassword(event.target.value)} /></label>
    </div>
    {error && <p className="booking-help" role="alert">{error}</p>}
    <button type="submit" className="book-appointment" disabled={busy}>{busy ? 'Iniciando sesión…' : 'Entrar a la agenda'}</button>
  </form>;

  return <div className="appointment-content">
    <div className="appointment-actions">
      <button type="button" className="plain-button" disabled={busy} onClick={() => void refresh(session.access_token)}>Actualizar solicitudes</button>
      <button type="button" className="plain-button" disabled={busy} onClick={() => {
        void authClient.logout(session.refresh_token).catch(() => {});
        clearSession();
        setError('');
      }}>Cerrar sesión</button>
    </div>
    {error && <p className="booking-help" role="alert">{error}</p>}
    {!rows.length && <p>No hay solicitudes pendientes ni citas próximas.</p>}
    <ul className="appointments-list">
      {rows.map(row => (
        <li key={row.id}>
          <AppointmentHeading appointment={row} />
          <p><strong>{row.name}</strong> · {row.place}</p>
          <p>{row.modality === 'inside' ? 'Establecimiento' : 'Al aire libre'} · {plans[row.plan]} · {row.payment}</p>
          {confirmation?.id === row.id ? (
            <div className="appointment-actions">
              <button type="button" className="plain-button" disabled={busy}
                onClick={() => void apply(row.id, confirmation.action, session.access_token)}>
                {confirmation.action === 'cancel' ? 'Confirmar cancelación' : 'Confirmar rechazo'}
              </button>
              <button type="button" className="plain-button" onClick={() => setConfirmation(null)}>Volver</button>
            </div>
          ) : (
            <div className="appointment-actions">
              {row.status === 'pending' && <>
                <button type="button" className="book-appointment" disabled={busy} onClick={() => void apply(row.id, 'approve', session.access_token)}>Aprobar</button>
                <button type="button" className="plain-button" disabled={busy} onClick={() => setConfirmation({ id: row.id, action: 'decline' })}>Rechazar</button>
              </>}
              {row.status === 'confirmed' && <button type="button" className="plain-button" disabled={busy}
                onClick={() => setConfirmation({ id: row.id, action: 'cancel' })}>Cancelar cita</button>}
            </div>
          )}
        </li>
      ))}
    </ul>
  </div>;
}

export default function AppointmentsDialog({ recent, onClose, onScheduleChange }: {
  recent: TrackedAppointment | null;
  onClose: () => void;
  onScheduleChange: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [owner, setOwner] = useState(false);
  const [appointments, setAppointments] = useState<TrackedAppointment[]>(recent ? [recent] : []);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [copied, setCopied] = useState('');

  function updateList(rows: TrackedAppointment[]) {
    setAppointments(current => {
      const fresh = new Set(rows.map(row => row.code));
      return [...rows, ...current.filter(row => !fresh.has(row.code))];
    });
  }

  async function refresh() {
    const codes = readTrackingCodes();
    if (!codes.length) return;
    setBusy(true);
    setFeedback('');
    try {
      updateList(await lookupAppointments(codes));
    } catch {
      setFeedback('No pudimos actualizar el estado. Intenta de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    dialog.current?.showModal();
    void refresh();
  }, []);

  async function find(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = code.trim().toLowerCase();
    if (!trackingCodePattern.test(cleaned)) {
      setFeedback('Ingresa un folio completo.');
      return;
    }
    setBusy(true);
    setFeedback('');
    try {
      const rows = await lookupAppointments([cleaned]);
      if (rows.length) {
        rememberTrackingCode(cleaned);
        updateList(rows);
        setCode('');
      } else {
        setFeedback('No encontramos una cita con ese folio.');
      }
    } catch {
      setFeedback('No pudimos consultar el folio. Intenta de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog {...dismissOnBackdrop} ref={dialog} className="modal booking-modal appointments-modal" aria-labelledby="appointments-title" onClose={onClose}>
      <button type="button" className="icon-button modal-close" aria-label="Cerrar Mis Citas" onClick={() => dialog.current?.close()}>×</button>
      <h2 id="appointments-title">{owner ? 'Administrar citas' : 'Mis Citas'}</h2>
      {owner ? <OwnerPanel onScheduleChange={onScheduleChange} /> : (
        <div className="appointment-content">
          {recent && <p className="booking-help" role="status">Recibimos tu solicitud. Guarda el folio para consultar su estado.</p>}
          {!appointments.length && <p>Cuando solicites una cita desde el cotizador, podrás consultar su estado aquí.</p>}
          <ul className="appointments-list">
            {appointments.map(row => <li key={row.id}>
              <AppointmentHeading appointment={row} />
              <details open={row.id === recent?.id || undefined}>
                <summary>Folio privado</summary>
                <div className="appointment-field fields">
                  <label><span className="sr-only">Folio de la cita</span><input readOnly value={row.code}
                    onFocus={event => event.currentTarget.select()} /></label>
                </div>
                <button type="button" className="plain-button" onClick={async () => {
                  try { await navigator.clipboard.writeText(row.code); setCopied(row.code); }
                  catch { setFeedback('Selecciona el folio y cópialo desde el campo.'); }
                }}>{copied === row.code ? 'Folio copiado' : 'Copiar folio'}</button>
              </details>
            </li>)}
          </ul>
          <form className="appointment-content" onSubmit={find}>
            <div className="appointment-field fields">
              <label>Consultar con folio<input required autoComplete="off" value={code} maxLength={60}
                onChange={event => setCode(event.target.value)} /></label>
            </div>
            <div className="appointment-actions">
              <button type="submit" className="book-appointment" disabled={busy}>Consultar</button>
              {!!appointments.length && <button type="button" className="plain-button" disabled={busy}
                onClick={() => void refresh()}>Actualizar estado</button>}
            </div>
          </form>
          {busy && <p className="booking-help" role="status">Consultando…</p>}
          {feedback && <p className="booking-help" role="status">{feedback}</p>}
        </div>
      )}
      <button type="button" className="plain-button appointment-mode" disabled={!owner && busy} onClick={() => setOwner(!owner)}>
        {owner ? 'Volver a Mis Citas' : 'Acceso de administración'}
      </button>
    </dialog>
  );
}
