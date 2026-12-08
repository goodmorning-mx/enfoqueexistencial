import { useEffect, useRef, useState } from 'react';
import BookingDialog, { type BookingDetails } from './BookingDialog';
import { getAvailability, type Availability, type TrackedAppointment } from './appointments';
import { dismissOnBackdrop } from './dialogBackdrop';
import { usePinTariff, type PinLocation } from './usePinTariff';
import SessionMap from './SessionMap';
import {
  BASE, DISCOUNTS, HOURS, INCLUDED_RADIUS, LAST_MINUTE_DISCOUNT, MINIMUM, ORIGIN, PACKAGE_SIZE,
  hourLabel, localToday, minutesUntil, money, quoteSession, slotKey,
  type Hour, type PlaceType, type Plan, ZONE_LABELS, ZONE_MULTIPLIERS,
} from './pricing';

const modalities = { inside: 'Establecimiento', outside: 'Al aire libre' } satisfies Record<PlaceType, string>;
const plans = { single: 'Sesión única', first: 'Primera valoración', monthly: 'Paquete de 4' } satisfies Record<Plan, string>;
const originLabel = 'Av. Chapultepec esquina con Av. Cuauhtémoc, CDMX';

const dateForNextWindow = (now: Date) => {
  const today = localToday(now);
  return minutesUntil(today, HOURS[HOURS.length - 1], now) > 0 ? today : localToday(new Date(now.getTime() + 86_400_000));
};
export default function QuotePanel({ reducedMotion, scheduleRevision, onRequested }: {
  reducedMotion: boolean;
  scheduleRevision: number;
  onRequested: (appointment: TrackedAppointment) => void;
}) {
  const [now, setNow] = useState(() => new Date());
  const [date, setDate] = useState(() => dateForNextWindow(now));
  const [selection, setSelection] = useState<{ day: string; hours: Hour[] } | null>(null);
  const [availability, setAvailability] = useState<{ day: string; data: Availability | null } | null>(null);
  const [retry, setRetry] = useState(0);
  const [location, setLocation] = useState<PinLocation>({ point: ORIGIN, label: originLabel });
  const pinTariff = usePinTariff(location);
  const zone = pinTariff?.zone;
  const [placeType, setPlaceType] = useState<PlaceType>('inside');
  const [plan, setPlan] = useState<Plan>('single');
  const [booking, setBooking] = useState<BookingDetails | null>(null);
  const [openSlots, setOpenSlots] = useState<ReadonlySet<string>>(new Set());
  const tariff = useRef<HTMLDialogElement>(null);
  const times = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const abort = new AbortController();
    const refresh = async () => {
      setNow(new Date());
      try {
        const result = await fetch(`${import.meta.env.BASE_URL}availability.json`, {
          cache: 'no-store', signal: abort.signal,
        });
        if (!result.ok) throw new Error('Availability unavailable');
        const data = await result.json() as { openSlots?: unknown };
        const slots = Array.isArray(data.openSlots) ? data.openSlots : [];
        if (!abort.signal.aborted) {
          setOpenSlots(new Set(slots.filter((value): value is string => typeof value === 'string')));
        }
      } catch {
        if (!abort.signal.aborted) setOpenSlots(new Set());
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 60_000);
    return () => { window.clearInterval(timer); abort.abort(); };
  }, []);

  const today = localToday(now);
  const selectedDate = date < today ? dateForNextWindow(now) : date;

  useEffect(() => {
    const controller = new AbortController();
    let running = false;
    async function refresh() {
      if (running) return;
      running = true;
      try {
        const data = await getAvailability(selectedDate, controller.signal);
        if (!controller.signal.aborted) setAvailability({ day: selectedDate, data });
      } catch {
        if (!controller.signal.aborted) setAvailability({ day: selectedDate, data: null });
      } finally {
        running = false;
      }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30_000);
    window.addEventListener('focus', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [selectedDate, scheduleRevision, retry]);

  const dayAvailability = availability?.day === selectedDate ? availability : null;
  const availableHours = dayAvailability?.data ? HOURS.filter(hour =>
    minutesUntil(selectedDate, hour, now) > 0 && !dayAvailability.data?.blocked.includes(hour)) : [];
  const hours = selection?.day === selectedDate
    ? selection.hours.filter(hour => availableHours.includes(hour))
    : availableHours.slice(0, 1);
  const quotes = !zone ? [] : hours.map((hour, index) => quoteSession({
    point: location.point, hour, placeType, plan: plan === 'first' && index > 0 ? 'single' : plan, zone,
    lastMinute: index === 0 && minutesUntil(selectedDate, hour, now) <= 24 * 60 && openSlots.has(slotKey(selectedDate, hour)),
  }));
  const quote = quotes[0];
  const tariffMultiplier = zone ? ZONE_MULTIPLIERS[zone] : 1;
  const sessionCount = plan === 'monthly' ? PACKAGE_SIZE : hours.length;
  const remaining = sessionCount - hours.length;
  const subtotal = quotes.reduce((sum, item) => sum + item.firstSession, 0);
  const total = subtotal + remaining * (quote?.regularSession ?? 0);
  const perSession = sessionCount ? total / sessionCount : 0;
  const displayTotal = sessionCount > 1 ? money(total) : money(perSession);

  function toggleHour(hour: Hour) {
    const next = hours.includes(hour) ? hours.filter(item => item !== hour) : [...hours, hour].sort((a, b) => a - b);
    setSelection({ day: selectedDate, hours: next });
  }

  function showBooking() {
    if (!quote || !pinTariff || !dayAvailability?.data) return;
    setBooking({
      place: pinTariff.label.slice(0, 300),
      point: location.point,
      zone: ZONE_LABELS[pinTariff.zone],
      date: selectedDate,
      hours,
      modality: modalities[placeType],
      placeType,
      plan,
      acceptingRequests: dayAvailability.data.accepting_requests,
      session: plans[plan],
      estimate: sessionCount > 1 ? `${money(total)} MXN por ${sessionCount} sesiones` : `${money(total)} MXN por sesión`,
    });
  }

  return (
    <section className="quote-pane pane" aria-labelledby="quote-title">
      <div className="quote-heading">
        <div><p className="kicker"><span className="signal-dot" /> COTIZADOR</p><h2 id="quote-title">Tu vida, <span className="quote-highlight">tu escenario.</span></h2></div>
        <p>Busca un lugar o mueve el pin.<br />Elige fecha, hora y modalidad.</p>
      </div>
      <SessionMap point={location.point} price={!zone ? 'Ubicando…' : quote ? money(perSession) + ' / h' : 'Elige un horario'}
        zoneLabel={!zone ? 'Ubicando colonia…' : zone === 'chapultepec' ? 'Zona base ×1' : `${ZONE_LABELS[zone]} ×${tariffMultiplier}`}
        onPoint={(point, label, zone) => setLocation(current => {
          const samePoint = current.point[0] === point[0] && current.point[1] === point[1];
          if (!label && samePoint) return current;
          const isOrigin = point[0] === ORIGIN[0] && point[1] === ORIGIN[1];
          return { point, zone, label: label ?? (isOrigin ? originLabel : '') };
        })} reducedMotion={reducedMotion} />

      <div className="quote-config">
        <div className="fields">
          <label>Fecha<input type="date" min={today} value={selectedDate} onChange={event => {
            if (event.target.value && event.target.value >= today) setDate(event.target.value);
          }} /></label>
          <div className="quote-hours-field">
            <span id="quote-hours-label">Horario</span>
            <button type="button" aria-haspopup="dialog" aria-labelledby="quote-hours-label quote-hours-selection" onClick={() => times.current?.showModal()}>
              <span id="quote-hours-selection">{hours.length > 1 ? `${hours.length} horas elegidas` : hours.length ? hourLabel(hours[0]) : 'Elegir horas'}</span>
            </button>
          </div>
          <label>Modalidad<select value={placeType} onChange={event => setPlaceType(event.target.value as PlaceType)}>
            <option value="inside">{modalities.inside}</option>
            <option value="outside">{modalities.outside}</option>
          </select></label>
          <label>Tipo de sesión<select value={plan} onChange={event => setPlan(event.target.value as Plan)}>
            <option value="single">{plans.single}</option><option value="first">{plans.first}</option><option value="monthly">{plans.monthly}</option>
          </select></label>
        </div>
        <div className="quote-summary">
          <div className="quote-total">
            <div className="amount">
              <span className="price" aria-live="polite">{quote ? displayTotal : '—'}</span>
              <span>MXN {sessionCount > 1 ? `· ${sessionCount} sesiones` : '/ hora'}</span>
            </div>
            <button type="button" className="plain-button breakdown-toggle" onClick={() => tariff.current?.showModal()}>
              Ver desglose <span aria-hidden="true">↗</span>
            </button>
          </div>
          <button className="book-appointment" type="button" aria-haspopup="dialog" disabled={!quote} onClick={showBooking}>
            Agendar cita <span aria-hidden="true">↗</span>
          </button>
        </div>
        <p className="quote-note">{!zone ? 'Identificando la colonia del pin…' : !dayAvailability ? 'Consultando disponibilidad…' : !dayAvailability.data
          ? 'No pudimos consultar los horarios. Abre Horario para reintentar.' : !quote
            ? 'Elige un horario disponible o cambia la fecha.' : 'Hora de CDMX. Cada sesión deja una hora de descanso.'}</p>
      </div>

      <dialog {...dismissOnBackdrop} ref={times} className="modal booking-modal" aria-labelledby="times-title">
        <form method="dialog"><button className="icon-button modal-close" aria-label="Cerrar horarios">×</button></form>
        <h2 id="times-title">Elige tus horarios</h2>
        <p>Selecciona una o varias sesiones de una hora. Deja una hora libre entre cada sesión.</p>
        <div className="schedule-options" aria-label="Horarios en Ciudad de México">
          {HOURS.map(hour => {
            const selected = hours.includes(hour);
            const unavailable = !availableHours.includes(hour);
            const needsBreak = !selected && hours.some(item => Math.abs(hour - item) === 1);
            return <button key={hour} type="button" aria-pressed={selected} disabled={unavailable || needsBreak} onClick={() => toggleHour(hour)}>
              {hourLabel(hour)}<small>{unavailable ? 'No disponible' : needsBreak ? 'Descanso' : selected ? 'Elegido' : 'Disponible'}</small>
            </button>;
          })}
        </div>
        {!dayAvailability?.data && <button type="button" className="plain-button" onClick={() => setRetry(value => value + 1)}>Actualizar horarios</button>}
        <form method="dialog" className="appointment-actions"><button className="book-appointment">Listo</button></form>
      </dialog>

      {booking && <BookingDialog details={booking} onClose={() => setBooking(null)} onRequested={appointment => {
        setBooking(null);
        onRequested(appointment);
      }} onConflict={() => setRetry(value => value + 1)} />}
      <dialog {...dismissOnBackdrop} ref={tariff} className="modal tariff-modal" aria-labelledby="tariff-title">
        <form method="dialog"><button className="icon-button modal-close" aria-label="Cerrar desglose">×</button></form>
        <p className="kicker">TU COTIZACIÓN</p>
        <h2 id="tariff-title">Cómo se calcula.</h2>
        {quote && <dl className="rates">
          <div><dt>Tarifa base por hora</dt><dd>{money(BASE * quote.multiplier)}</dd></div>
          <div><dt>Traslado · {quote.distance.toFixed(1)} km</dt><dd>+{money(quote.travel)}</dd></div>
          {hours.length === 1 && <div><dt>Ajuste por horario</dt><dd>+{money(quote.hour)}</dd></div>}
          <div><dt>Ajuste por modalidad</dt><dd>+{money(quote.place)}</dd></div>
          {hours.length === 1 && <div><dt>Descuentos de la primera sesión</dt><dd>−{money(quote.discount)}</dd></div>}
          {zone && quote.multiplier > 1 && <div><dt>Tarifa de zona · {ZONE_LABELS[zone]}</dt><dd>×{quote.multiplier}</dd></div>}
          {hours.map((hour, index) => <div key={hour}><dt>Sesión a las {hourLabel(hour)}</dt><dd>{money(quotes[index].firstSession)}</dd></div>)}
          {remaining > 0 && <div><dt>{remaining} por acordar · estimación</dt><dd>{money(remaining * quote.regularSession)}</dd></div>}
          <div className="rates-total"><dt>{sessionCount > 1 ? `Total por ${sessionCount} sesiones` : 'Total por hora'}</dt><dd>{money(total)} MXN</dd></div>
        </dl>}
        <p>El traslado está incluido hasta {INCLUDED_RADIUS} km en línea recta desde la esquina de Av. Chapultepec y Av. Cuauhtémoc. Fuera de ese radio, se estiman $22 MXN por km adicional.</p>
        {zone && <p>{tariffMultiplier > 1 && <>La tarifa de {ZONE_LABELS[zone]} duplica los importes del esquema de Chapultepec 79, incluidos ajustes, descuentos y mínimo. </>}La primera valoración reduce hasta {money(DISCOUNTS.first * tariffMultiplier)}. El paquete reduce {money(DISCOUNTS.monthly * tariffMultiplier)} por sesión. Las horas confirmadas como libres en las próximas 24 horas reciben hasta {money(LAST_MINUTE_DISCOUNT * tariffMultiplier)} adicionales de descuento en esa sesión. La tarifa de sesión tiene un mínimo de {money(MINIMUM * tariffMultiplier)} MXN.</p>}
        <p>Las sesiones comienzan cada hora de 3:00 a 9:00 p. m. La aprobación protege la sesión y la hora siguiente.</p>
        <p>El pago se realiza en persona al iniciar la sesión, en el punto de encuentro. Puedes pagar en efectivo o por transferencia bancaria.</p>
      </dialog>
    </section>
  );
}
