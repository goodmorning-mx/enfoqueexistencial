import { useEffect, useRef, useState, type FormEvent } from 'react';
import { dismissOnBackdrop } from './dialogBackdrop';

const instagramChat = 'https://ig.me/m/yoexistocdmx';
const instagramProfile = 'https://www.instagram.com/yoexistocdmx/';
const dateFormat = new Intl.DateTimeFormat('es-MX', { dateStyle: 'long', timeZone: 'UTC' });
const nonBlank = '.*\\S.*';

export type BookingDetails = {
  place: string;
  date: string;
  time: string;
  modality: string;
  session: string;
  estimate: string;
};

export default function BookingDialog({ details, onClose }: { details: BookingDetails; onClose: () => void }) {
  const [name, setName] = useState('');
  const [place, setPlace] = useState(details.place);
  const [copyState, setCopyState] = useState<'idle' | 'copying' | 'manual'>('idle');
  const dialog = useRef<HTMLDialogElement>(null);
  const preview = useRef<HTMLTextAreaElement>(null);
  const copying = copyState === 'copying';
  const formattedDate = dateFormat.format(new Date(`${details.date}T12:00:00Z`));
  const message = [
    'Hola, Jofer 👋 Coticé una sesión con yoexistoCDMX y quisiera confirmar disponibilidad.',
    '',
    `👤 Nombre: ${name.trim() || '[tu nombre]'}`,
    `📍 Lugar: ${place.trim() || '[lugar o dirección]'}`,
    `📅 Fecha: ${formattedDate}`,
    `🕒 Hora: ${details.time} (CDMX)`,
    `🤝 Modalidad: ${details.modality}`,
    `💬 Tipo de sesión: ${details.session}`,
    `💰 Cotización estimada: ${details.estimate}`,
    '',
    '¿Me confirmas si está disponible? ✨',
  ].join('\n');

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  async function openInstagram(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (copying) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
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
      <form className="booking-form" onSubmit={openInstagram}>
        <div className="fields booking-fields">
          <label>Tu nombre<input autoComplete="name" maxLength={100} required pattern={nonBlank} value={name}
            readOnly={copying} onChange={event => { setName(event.target.value); setCopyState('idle'); }} /></label>
          <label>Lugar o dirección del pin<input autoComplete="off" maxLength={300} required pattern={nonBlank} value={place}
            readOnly={copying} onChange={event => { setPlace(event.target.value); setCopyState('idle'); }} /></label>
        </div>
        <label className="booking-preview">Mensaje para Instagram
          <textarea ref={preview} value={message} rows={7} readOnly />
        </label>
        <p className="booking-help">Al continuar se copia el mensaje. Pégalo y envíalo en el chat para confirmar disponibilidad.</p>
        <button className="book-appointment" type="submit" disabled={copying}>
          {copying ? 'Copiando…' : 'Mandar Este Mensaje A Nuestro Instagram'} <span aria-hidden="true">↗</span>
        </button>
        {copyState === 'manual' ? (
          <div className="booking-help">
            <p role="status">Copia el texto seleccionado y luego abre Instagram para pegarlo.</p>
            <a href={instagramChat} className="plain-button">Abrir chat de Instagram</a>
            <a href={instagramProfile} className="plain-button">Abrir perfil en Instagram web</a>
          </div>
        ) : (
          <button className="plain-button booking-web" id="booking-web" type="submit" disabled={copying}>
            Si el chat no abre, ve al perfil y toca «Mensaje»
          </button>
        )}
      </form>
    </dialog>
  );
}
