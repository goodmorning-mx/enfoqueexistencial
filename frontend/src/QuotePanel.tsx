import { useEffect, useRef, useState } from 'react';
import BookingDialog, { type BookingDetails } from './BookingDialog';
import { dismissOnBackdrop } from './dialogBackdrop';
import SessionMap from './SessionMap';
import {
  BASE, DISCOUNTS, HOURS, INCLUDED_RADIUS, LAST_MINUTE_DISCOUNT, MINIMUM, ORIGIN, PACKAGE_SIZE,
  hourLabel, localToday, minutesUntil, money, quoteSession, slotKey,
  type Hour, type PlaceType, type Plan, type Point,
} from './pricing';

const modalities = { inside: 'Establecimiento', outside: 'Al aire libre' } satisfies Record<PlaceType, string>;
const plans = { single: 'Sesión única', first: 'Primera valoración', monthly: 'Paquete de 4' } satisfies Record<Plan, string>;
const originLabel = 'Av. Chapultepec esquina con Av. Cuauhtémoc, CDMX';

const dateForNextWindow = (now: Date) => {
  const today = localToday(now);
  return minutesUntil(today, HOURS[HOURS.length - 1], now) > 0 ? today : localToday(new Date(now.getTime() + 86_400_000));
};
const firstHour = (date: string, now: Date): Hour | null =>
  HOURS.find(hour => minutesUntil(date, hour, now) > 0) ?? null;

export default function QuotePanel({ reducedMotion }: { reducedMotion: boolean }) {
  const [now, setNow] = useState(() => new Date());
  const [date, setDate] = useState(() => dateForNextWindow(now));
  const [chosenHour, setChosenHour] = useState<Hour>(() => firstHour(date, now) ?? HOURS[0]);
  const [location, setLocation] = useState<{ point: Point; label: string }>({ point: ORIGIN, label: originLabel });
  const [placeType, setPlaceType] = useState<PlaceType>('inside');
  const [plan, setPlan] = useState<Plan>('single');
  const [booking, setBooking] = useState<BookingDetails | null>(null);
  const [openSlots, setOpenSlots] = useState<ReadonlySet<string>>(new Set());
  const tariff = useRef<HTMLDialogElement>(null);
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
  const hour = minutesUntil(selectedDate, chosenHour, now) > 0 ? chosenHour : firstHour(selectedDate, now);
  const minutes = hour === null ? NaN : minutesUntil(selectedDate, hour, now);
  const lastMinute = hour !== null && minutes > 0 && minutes <= 24 * 60 && openSlots.has(slotKey(selectedDate, hour));
  const quote = hour === null ? null : quoteSession({ point: location.point, hour, placeType, plan, lastMinute });

  function showBooking() {
    if (hour === null || !quote) return;
    setBooking({
      place: location.label,
      point: location.point,
      date: selectedDate,
      time: hourLabel(hour),
      modality: modalities[placeType],
      session: plans[plan],
      estimate: plan === 'monthly'
        ? `${money(quote.total)} MXN por ${PACKAGE_SIZE} sesiones (${money(quote.perSession)} MXN por sesión en promedio)`
        : `${money(quote.total)} MXN por sesión`,
    });
  }

  return (
    <section className="quote-pane pane" aria-labelledby="quote-title">
      <div className="quote-heading">
        <div><p className="kicker"><span className="signal-dot" /> COTIZADOR</p><h2 id="quote-title">Tu vida, <span className="quote-highlight">tu escenario.</span></h2></div>
        <p>Busca un lugar o mueve el pin.<br />Elige fecha, hora y modalidad.</p>
      </div>
      <SessionMap point={location.point} price={quote ? money(quote.perSession) + ' / h' : 'Elige un horario'}
        onPoint={(point, label) => setLocation(current => {
          const samePoint = current.point[0] === point[0] && current.point[1] === point[1];
          if (!label && samePoint) return current;
          const isOrigin = point[0] === ORIGIN[0] && point[1] === ORIGIN[1];
          return { point, label: label ?? (isOrigin ? originLabel : '') };
        })} reducedMotion={reducedMotion} />

      <div className="quote-config">
        <div className="fields">
          <label>Fecha<input type="date" min={today} value={selectedDate} onChange={event => {
            if (event.target.value && event.target.value >= today) setDate(event.target.value);
          }} /></label>
          <label>Hora<select value={hour ?? ''} onChange={event => setChosenHour(Number(event.target.value) as Hour)}>
            {hour === null && <option value="">Sin horarios</option>}
            {HOURS.map(item => <option key={item} value={item} disabled={minutesUntil(selectedDate, item, now) <= 0}>{hourLabel(item)}</option>)}
          </select></label>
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
              <span className="price" aria-live="polite">{quote ? money(quote.perSession) : '—'}</span>
              <span>MXN / {plan === 'monthly' ? 'sesión · promedio' : 'hora'}{quote && plan === 'monthly' && <><br />{money(quote.total)} por 4 sesiones</>}</span>
            </div>
            <button type="button" className="plain-button breakdown-toggle" onClick={() => tariff.current?.showModal()}>
              Ver desglose <span aria-hidden="true">↗</span>
            </button>
          </div>
          <button className="book-appointment" type="button" aria-haspopup="dialog" disabled={!quote} onClick={showBooking}>
            Agendar cita <span aria-hidden="true">↗</span>
          </button>
        </div>
        <p className="quote-note">{hour === null ? 'Elige otra fecha para cotizar.' : lastMinute && quote && quote.discount > DISCOUNTS[plan] ? 'Incluye beneficio de última hora. Cotización sin reserva.' : 'Estimación en hora de CDMX. Confirma disponibilidad al agendar.'}</p>
      </div>

      {booking && <BookingDialog details={booking} onClose={() => setBooking(null)} />}
      <dialog {...dismissOnBackdrop} ref={tariff} className="modal tariff-modal" aria-labelledby="tariff-title">
        <form method="dialog"><button className="icon-button modal-close" aria-label="Cerrar desglose">×</button></form>
        <p className="kicker">TU COTIZACIÓN</p>
        <h2 id="tariff-title">Cómo se calcula.</h2>
        {quote && <dl className="rates">
          <div><dt>Tarifa base por hora</dt><dd>{money(BASE)}</dd></div>
          <div><dt>Traslado · {quote.distance.toFixed(1)} km</dt><dd>+{money(quote.travel)}</dd></div>
          <div><dt>Ajuste por horario</dt><dd>+{money(quote.hour)}</dd></div>
          <div><dt>Ajuste por modalidad</dt><dd>+{money(quote.place)}</dd></div>
          <div><dt>{plan === 'monthly' ? 'Descuentos en la primera de las 4 sesiones' : 'Descuentos aplicados'}</dt><dd>−{money(quote.discount)}</dd></div>
          {plan === 'monthly' && <div><dt>Descuento en cada sesión restante</dt><dd>−{money(DISCOUNTS.monthly)}</dd></div>}
          <div className="rates-total"><dt>{plan === 'monthly' ? 'Total por 4 sesiones' : 'Total por hora'}</dt><dd>{money(quote.total)} MXN</dd></div>
        </dl>}
        <p>El traslado está incluido hasta {INCLUDED_RADIUS} km en línea recta desde la esquina de Av. Chapultepec y Av. Cuauhtémoc. Fuera de ese radio, se estiman $22 MXN por km adicional.</p>
        <p>La primera valoración reduce hasta {money(DISCOUNTS.first)}. El paquete reduce {money(DISCOUNTS.monthly)} por sesión. Las horas confirmadas como libres en las próximas 24 horas reciben hasta {money(LAST_MINUTE_DISCOUNT)} adicionales de descuento en esa sesión. La tarifa de sesión tiene un mínimo de {money(MINIMUM)} MXN.</p>
        <p>Las sesiones duran una hora. Puedes cotizar a las {HOURS.map(hourLabel).join(', ')}. Confirma disponibilidad por Instagram.</p>
        <p>El pago se realiza en persona al iniciar la sesión, en el punto de encuentro. Puedes pagar en efectivo o por transferencia bancaria.</p>
      </dialog>
    </section>
  );
}
