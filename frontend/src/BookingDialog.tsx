import { useEffect, useRef, useState, type FormEvent } from 'react';
import { dismissOnBackdrop } from './dialogBackdrop';
import { createAppointment, paymentMethods, rememberTrackingCode, type TrackedAppointment } from './appointments';
import { findPlaceNearPin } from './mapSearch';
import { hourLabel, PACKAGE_SIZE, type Hour, type PlaceType, type Plan, type Point } from './pricing';

const instagramChat = 'https://ig.me/m/yoexistocdmx';
const instagramProfile = 'https://www.instagram.com/yoexistocdmx/';
const dateFormat = new Intl.DateTimeFormat('es-MX', { dateStyle: 'long', timeZone: 'UTC' });
const nonBlank = '.*\\S.*';
const urgencyLevels = [0, 1, 2, 3, 4, 5] as const;
type UrgencyLevel = (typeof urgencyLevels)[number];
const urgencyLabels: Partial<Record<UrgencyLevel, string>> = { 0: 'Menos urgente', 5: 'Desesperación' };

export type BookingDetails = {
  place: string;
  point: Point;
  zone: string;
  date: string;
  hours: Hour[];
  modality: string;
  placeType: PlaceType;
  session: string;
  plan: Plan;
  estimate: string;
  acceptingRequests: boolean;
};

export default function BookingDialog({ details, onClose, onRequested, onConflict }: {
  details: BookingDetails;
  onClose: () => void;
  onRequested: (appointment: TrackedAppointment) => void;
  onConflict: () => void;
}) {
  const [lng, lat] = details.point;
  const coordinates = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
  const pinLink = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(coordinates)}`;
  const [name, setName] = useState('');
  const [place, setPlace] = useState(details.place || `Pin en el mapa (${coordinates})`);
  const [paymentMethod, setPaymentMethod] = useState<(typeof paymentMethods)[number] | ''>('');
  const [urgency, setUrgency] = useState<UrgencyLevel | null>(null);
  const [lookingUpPlace, setLookingUpPlace] = useState(!details.place);
  const editedPlace = useRef(false);
  const [copyState, setCopyState] = useState<'idle' | 'copying' | 'manual'>('idle');
  const [sending, setSending] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const requestCode = useRef<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const preview = useRef<HTMLTextAreaElement>(null);
  const firstUrgency = useRef<HTMLInputElement>(null);
  const copying = copyState === 'copying';
  const busy = copying || sending;
  const formattedDate = dateFormat.format(new Date(`${details.date}T12:00:00Z`));
  const urgencyLabel = urgency === null ? '' : urgencyLabels[urgency];
  const message = [
    'Hola, Jofer 👋 Coticé una sesión con yoexistoCDMX y quisiera confirmar disponibilidad.',
    '',
    `👤 Nombre: ${name.trim() || '[tu nombre]'}`,
    `🗺️ Lugar: ${place.trim() || '[lugar o dirección]'}`,
    `📌 Zona de tarifa: ${details.zone}`,
    `📍 Pin de la cotización: ${pinLink}`,
    `📅 Fecha: ${formattedDate}`,
    `🕒 Horario: ${details.hours.map(hourLabel).join(' · ')} (CDMX)`,
    `🤝 Modalidad: ${details.modality}`,
    `💬 Tipo de sesión: ${details.session}`,
    `💰 Cotización estimada: ${details.estimate}`,
    `💳 Forma de pago: ${paymentMethod || '[elige una opción]'}`,
    ...(urgency === null ? [] : [`⏱️ Urgencia: ${urgency}/5${urgencyLabel ? ` · ${urgencyLabel}` : ''}`]),
    '',
    '¿Me confirmas si está disponible? ✨',
  ].join('\n');

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  useEffect(() => {
    if (details.place) return;
    const request = new AbortController();
    const timer = window.setTimeout(() => {
      request.abort();
      setLookingUpPlace(false);
    }, 4_000);

    void findPlaceNearPin(details.point, request.signal).then(label => {
      if (!request.signal.aborted && !editedPlace.current && label) {
        setPlace(`Cerca de ${label}`.slice(0, 300));
      }
    }).catch(() => {
      // The coordinates already shown in the field are the fallback.
    }).finally(() => {
      window.clearTimeout(timer);
      if (!request.signal.aborted) setLookingUpPlace(false);
    });

    return () => {
      window.clearTimeout(timer);
      request.abort();
    };
  }, [details.place, details.point]);

  async function submitBooking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || lookingUpPlace || !paymentMethod) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    if (details.acceptingRequests && submitter?.id !== 'booking-web' && submitter?.id !== 'booking-instagram') {
      setSending(true);
      setSubmitError('');
      try {
        const code = requestCode.current ?? crypto.randomUUID();
        requestCode.current = code;
        rememberTrackingCode(code);
        const appointment = await createAppointment({ code, day: details.date, hours: details.hours, name: name.trim(),
          place: place.trim(), modality: details.placeType, plan: details.plan, payment: paymentMethod });
        if (dialog.current?.open) onRequested({ ...appointment, code });
      } catch (problem) {
        setSubmitError(problem instanceof Error ? problem.message : 'No se pudo enviar la solicitud. Intenta de nuevo.');
        onConflict();
      } finally {
        setSending(false);
      }
      return;
    }
    const destination = submitter?.id === 'booking-web' ? instagramProfile : instagramChat;
    setCopyState('copying');
    try {
      await navigator.clipboard.writeText(message);
    } catch {
      if (dialog.current?.open) {
        setCopyState('manual');
        preview.current?.focus();
        preview.current?.select();
      }
      return;
    }
    if (dialog.current?.open) {
      setCopyState('idle');
      window.location.assign(destination);
    }
  }

  return (
    <dialog {...dismissOnBackdrop} ref={dialog} className="modal booking-modal" aria-labelledby="booking-title" onClose={onClose}>
      <button type="button" className="icon-button modal-close" aria-label="Cerrar tarjeta de cita" onClick={() => dialog.current?.close()}>×</button>
      <h2 id="booking-title">Revisa tu cita</h2>
      <form className="booking-form" onSubmit={submitBooking}>
        <div className="fields booking-fields">
          <label>Tu nombre<input autoComplete="name" maxLength={100} required pattern={nonBlank} value={name}
            readOnly={busy} onChange={event => { setName(event.target.value); setCopyState('idle'); }} /></label>
          <label>Lugar o dirección del pin<input autoComplete="off" maxLength={300} required pattern={nonBlank} value={place}
            readOnly={busy} onChange={event => {
              editedPlace.current = true;
              setLookingUpPlace(false);
              setPlace(event.target.value);
              setCopyState('idle');
            }} /></label>
        </div>
        {lookingUpPlace && <p className="booking-help" role="status">Buscando una dirección cerca del pin…</p>}
        <fieldset className="booking-payment" disabled={busy}>
          <legend>Forma de pago (Se paga en persona)</legend>
          <div className="booking-payment-options">
            {paymentMethods.map(method => (
              <label key={method}>
                <input type="radio" name="payment-method" value={method} required checked={paymentMethod === method}
                  onChange={() => {
                    setPaymentMethod(method);
                    setCopyState('idle');
                  }} />
                <span>{method}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="booking-urgency" disabled={busy}>
          <legend>Urgencia para Instagram (opcional)</legend>
          <div className="booking-urgency-options">
            {urgencyLevels.map(level => (
              <label key={level}>
                <input type="radio" name="urgency" value={level} checked={urgency === level}
                  ref={level === 0 ? firstUrgency : undefined}
                  aria-label={urgencyLabels[level] ? `${level} de 5 · ${urgencyLabels[level]}` : `${level} de 5`}
                  onChange={() => {
                    setUrgency(level);
                    setCopyState('idle');
                  }} />
                <span>{level}</span>
              </label>
            ))}
          </div>
          <div className="booking-urgency-labels" aria-hidden="true">
            <span>{urgencyLabels[0]}</span><span>{urgencyLabels[5]}</span>
          </div>
          {urgency !== null && <button className="booking-urgency-clear" type="button" onClick={() => {
            setUrgency(null);
            setCopyState('idle');
            firstUrgency.current?.focus();
          }}>Quitar selección</button>}
        </fieldset>
        {details.plan === 'monthly' && details.hours.length < PACKAGE_SIZE && (
          <p className="booking-help">El precio estima 4 sesiones. Las horas que no elegiste se acuerdan por separado.</p>
        )}
        {details.acceptingRequests && <>
          <p className="booking-help">El dueño revisará los datos de la cita. Guarda tu folio para consultar el estado en Mis Citas.</p>
          {submitError && <p className="booking-help" role="alert">{submitError}</p>}
          <button className="book-appointment" type="submit" disabled={busy || lookingUpPlace}>
            {sending ? 'Enviando…' : 'Enviar solicitud de cita'}
          </button>
        </>}
        <label className="booking-preview">Mensaje para Instagram
          <textarea ref={preview} value={message} rows={7} readOnly />
        </label>
        <p className="booking-help">Al continuar se copia el mensaje. Pégalo y envíalo en el chat para confirmar disponibilidad.</p>
        <button className="book-appointment" id="booking-instagram" type="submit" disabled={busy || lookingUpPlace}>
          {copying ? 'Copiando…' : 'Copiar Mensaje y Mandar Por Instagram'} <span aria-hidden="true">↗</span>
        </button>
        {copyState === 'manual' ? (
          <div className="booking-help">
            <p role="status">Copia el texto seleccionado y luego abre Instagram para pegarlo.</p>
            <a href={instagramChat} className="plain-button">Abrir chat de Instagram</a>
            <a href={instagramProfile} className="plain-button">Abrir perfil en Instagram web</a>
          </div>
        ) : (
          <button className="plain-button booking-web" id="booking-web" type="submit" disabled={busy || lookingUpPlace}>
            Si el chat no abre, ve al perfil y toca «Mensaje»
          </button>
        )}
      </form>
    </dialog>
  );
}
