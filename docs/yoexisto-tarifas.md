# Cotizador yoExistoCDMX

La marca pública es yoexistoCDMX y el dominio previsto es `www.yoexisto.mx`.

La landing calcula importes orientativos en el navegador. Elegir horarios en el cotizador no los reserva. El horario se interpreta en Ciudad de México. El origen del cálculo es Nomaddicts Hostal, en Av. Chapultepec 79, Ciudad de México.

## Reglas iniciales en DEV

| Variable | Regla |
| --- | --- |
| Precio base y mínimo | $410 MXN de base y $350 MXN de mínimo para la sesión |
| Traslado | Incluido hasta 2 km en línea recta. $22 MXN por km adicional, redondeados al peso |
| Inicios cada hora de 15 a 21 h | Ajuste de $15 a las 17 h, $30 a las 19 h y $25 a las 21 h. Las demás horas usan la tarifa base sin ajuste por horario |
| Establecimiento y aire libre | Ajustes de $0 y $30 por sesión |
| Primera valoración | Hasta $60 de descuento en una sesión |
| Paquete mensual | $40 de descuento por cada una de las cuatro sesiones. Las sesiones sin horario elegido se estiman con la tarifa de la primera hora seleccionada |
| Última hora | Hasta $25 de descuento adicional en la sesión de inicio, si es un espacio confirmado y faltan hasta 24 h |

Los ajustes se editan en `frontend/src/pricing.ts`. El traslado es una aproximación, no un precio en vivo de Uber. Comparar recorridos reales de ida y vuelta alrededor de las horas de atención antes de definir la tarifa definitiva.

## Espacios libres

`frontend/public/availability.json` se publica como dato público y admite un arreglo `openSlots` con fechas en formato `AAAA-MM-DDTHH:00`, en hora de CDMX. Publicar solo horas que el operador confirmó libres; retirar una hora cuando deje de estar disponible. Este archivo se mantiene manualmente para el beneficio de última hora. El cotizador también comprueba los horarios bloqueados en la agenda. El cotizador omite el beneficio si el archivo no está disponible o no lista la fecha y hora exactas. El archivo no lleva datos de consultantes.

«Agendar cita» abre una tarjeta para revisar el lugar, la fecha, la hora, la modalidad, el tipo de sesión y el precio estimado, e ingresar el nombre. La tarjeta usa el resultado elegido en el buscador o busca una dirección cercana al pin en Photon al abrirse. Para esa consulta envía solo las coordenadas del pin. Si no encuentra una dirección, deja las coordenadas en el campo editable. El mensaje incluye un enlace al punto cotizado. Se prepara en el navegador y el botón de Instagram lo copia al portapapeles y abre el chat de @yoexistoCDMX para que la persona lo pegue y lo envíe como solicitud de disponibilidad.

La persona elige efectivo o transferencia bancaria en la tarjeta. El mensaje incluye la opción elegida. El pago se realiza en persona al iniciar la sesión, en el punto de encuentro.

La tarjeta permite indicar de forma opcional la urgencia del 0 (Menos urgente) al 5 (Desesperación). Cuando se elige un nivel, se incluye en la vista previa y en el mensaje que se copia.

## Mis Citas

La persona puede escoger varias sesiones de una hora para una fecha en CDMX. Entre dos sesiones debe quedar una hora libre. Una solicitud pendiente no ocupa horarios. Al aprobarla, el backend reserva cada hora de inicio y la hora siguiente en una sola transacción. El cotizador también descarta un inicio cuando su descanso se cruzaría con otra cita. La cancelación libera los bloques. En los paquetes se agendan únicamente las horas elegidas.

«Mis Citas» muestra el estado con un folio privado, sin registro. El navegador guarda el folio cuando dispone de almacenamiento local. La persona puede copiarlo para consultar su cita desde otro dispositivo. El backend guarda una huella del folio. La vista pública de estado devuelve fecha, horas y estado. Los datos de contacto en Instagram y la indicación de urgencia del mensaje no se guardan en la agenda.

### Activación del panel

Configura `BOOKING_OWNER_KEY` como secreto de ejecución del backend de DEV en Coolify, con una clave generada al azar de 32 caracteres o más. Aplica la configuración al backend. No pongas el valor en Git ni en el frontend. En la página, abre «Mis Citas» → «Acceso de administración» e introduce esa clave para aprobar, rechazar o cancelar citas. Si falta la clave, el backend rechaza nuevas solicitudes en línea y el formulario conserva la opción de contactar por Instagram. El calendario de Google es independiente de esta agenda.

La migración es aditiva. Para revertir el código, abre un PR de reversión a DEV y conserva las tablas si ya hay solicitudes. El proceso de inicio actual aplica la migración al actualizar el backend.

## Dependencias y reversión

La cartografía usa [OpenFreeMap](https://openfreemap.org/) y MapLibre GL JS. El buscador reconoce Hostal Nomaddicts por nombre o por Av. Chapultepec 79 y usa el origen del cotizador para ubicarlo. Para las demás búsquedas, el navegador envía el texto a [Photon](https://github.com/komoot/photon) al pulsar «Buscar». El buscador admite nombres de establecimientos, calles y direcciones. Restringe la búsqueda a los límites navegables del mapa y valida las coordenadas antes de mostrar resultados. Muestra el nombre del establecimiento y su dirección o zona cuando están disponibles. Marca como aproximadas las coincidencias de calle sin número. La disponibilidad y precisión dependen del servicio público y de los datos de OpenStreetMap. El pin permite cotizar manualmente si un lugar o una dirección no aparecen. La galería usa fotos de CDMX con créditos y los efectos de React Bits vendorizados en `frontend/src/effects/`. Para revertir la versión de DEV, abrir un PR que revierta el commit de integración y verificar `/version.json` después del despliegue.
