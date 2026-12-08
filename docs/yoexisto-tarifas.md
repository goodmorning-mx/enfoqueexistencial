# Cotizador yoExistoCDMX

La marca pública es yoexistoCDMX y el dominio previsto es `www.yoexisto.mx`.

La landing calcula importes orientativos en el navegador. Elegir horarios en el cotizador no los reserva. El horario se interpreta en Ciudad de México. El origen del cálculo es Nomaddicts Hostal, en Av. Chapultepec 79, Ciudad de México.

## Reglas iniciales en DEV

| Variable | Regla |
| --- | --- |
| Precio base y mínimo | $410 MXN de base y $350 MXN de mínimo para la sesión |
| Traslado | Incluido hasta 2 km en línea recta. $22 MXN por km adicional, redondeados al peso |
| Inicios cada hora de 15 a 21 h | Ajuste de $15 a las 17 h, $30 a las 19 h y $25 a las 21 h. Las demás horas usan la tarifa base sin ajuste por horario |
| Zona del pin | Polanco, Santa Fe y Condesa duplican la cotización completa, incluidos el traslado, los ajustes y los descuentos. La distancia se mide siempre desde Av. Chapultepec 79. |
| Establecimiento y aire libre | Ajustes de $0 y $30 por sesión |
| Primera valoración | Hasta $60 de descuento en una sesión |
| Paquete mensual | $40 de descuento por cada una de las cuatro sesiones. Las sesiones sin horario elegido se estiman con la tarifa de la primera hora seleccionada |
| Última hora | Hasta $25 de descuento adicional en la sesión de inicio, si es un espacio confirmado y faltan hasta 24 h |

Los ajustes se editan en `frontend/src/pricing.ts`. El traslado es una aproximación, no un precio en vivo de Uber. Comparar recorridos reales de ida y vuelta alrededor de las horas de atención antes de definir la tarifa definitiva.

Para identificar la zona, se usan los campos de colonia de la dirección de OpenStreetMap que devuelve Photon. El texto de búsqueda y el nombre del establecimiento no determinan el precio. Si falta una coincidencia o Photon no responde, se consulta el polígono del punto. La tarjeta de revisión usa la misma ubicación y tarifa que el cotizador.

Los límites en `frontend/src/tariffBoundaries.json` proceden del [Catálogo de colonias de la Ciudad de México](https://datos.cdmx.gob.mx/dataset/catalogo-de-colonias-datos-abiertos), distribuido por el [Atlas de Riesgos de la CDMX](https://serviciosatlas.sgirpc.cdmx.gob.mx/arcgis/rest/services/Hosted/Catalogo_Colonias_CDMX/FeatureServer/0). El extracto conserva las cinco secciones de Polanco, Condesa e Hipódromo Condesa y las colonias con Santa Fe en su nombre de Álvaro Obregón y Cuajimalpa. Se exportó en WGS84, con seis decimales y simplificación de 0.000012 grados.

## Espacios libres

`frontend/public/availability.json` se publica como dato público y admite un arreglo `openSlots` con fechas en formato `AAAA-MM-DDTHH:00`, en hora de CDMX. Publicar solo horas que el operador confirmó libres; retirar una hora cuando deje de estar disponible. Este archivo se mantiene manualmente para el beneficio de última hora. El cotizador también comprueba los horarios bloqueados en la agenda. El cotizador omite el beneficio si el archivo no está disponible o no lista la fecha y hora exactas. El archivo no lleva datos de consultantes.

«Agendar cita» abre una tarjeta para revisar el lugar, la fecha, la hora, la modalidad, el tipo de sesión y el precio estimado, e ingresar el nombre. La tarjeta usa el resultado elegido en el buscador o la dirección que Photon devuelve al colocar el pin. Para esa consulta envía solo las coordenadas del pin. Si no encuentra una dirección, deja las coordenadas en el campo editable. El mensaje incluye un enlace al punto cotizado. Se prepara en el navegador y el botón de Instagram lo copia al portapapeles y abre el chat de @yoexistoCDMX para que la persona lo pegue y lo envíe como solicitud de disponibilidad.

La persona elige efectivo o transferencia bancaria en la tarjeta. El mensaje incluye la opción elegida. El pago se realiza en persona al iniciar la sesión, en el punto de encuentro.

La tarjeta permite indicar de forma opcional la urgencia del 0 (Menos urgente) al 5 (Desesperación). Cuando se elige un nivel, se incluye en la vista previa y en el mensaje que se copia.

## Mis Citas

La persona puede escoger varias sesiones de una hora para una fecha en CDMX. Entre dos sesiones debe quedar una hora libre. Una solicitud pendiente no ocupa horarios. Al aprobarla, el backend reserva cada hora de inicio y la hora siguiente en una sola transacción. El cotizador también descarta un inicio cuando su descanso se cruzaría con otra cita. La cancelación libera los bloques. En los paquetes se agendan únicamente las horas elegidas.

«Mis Citas» muestra el estado con un folio privado, sin registro. El navegador guarda el folio cuando dispone de almacenamiento local. La persona puede copiarlo para consultar su cita desde otro dispositivo. El backend guarda una huella del folio. La vista pública de estado devuelve fecha, horas y estado. Los datos de contacto en Instagram y la indicación de urgencia del mensaje no se guardan en la agenda.

### Activación del panel

El panel usa GM Auth 0.1.5 con el commit aprobado `138d66cb44a94781e0d38d8afd1be2dbf718c294`. Factory registra el módulo en modo `embedded` y configura `GM_AUTH_JWT_SECRET` como secreto estable de ejecución en el backend de DEV, con al menos 32 caracteres. El backend aplica la migración de GM Auth al iniciar.

Después del despliegue, abre una terminal interactiva del backend de DEV y crea la única cuenta de administración con `python -m app.booking_admin create --email CORREO --name NOMBRE`. La terminal pide la contraseña dos veces sin mostrarla. Usa `python -m app.booking_admin set-password` para cambiarla. Mantén la contraseña y el secreto de firma en un gestor privado.

En «Mis Citas» → «Acceso de administración», inicia sesión con el correo y la contraseña de la cuenta. A partir del alta se habilitan las nuevas solicitudes web. Hasta entonces las personas pueden seguir contactando por Instagram. El calendario de Google es independiente de la agenda web.

La revisión Alembic `202611300002` añade las tablas de GM Auth. Para revertir el comportamiento, abre un PR a DEV que conserve la revisión, la dependencia y las tablas, y coordina la configuración de acceso que requiera el código restaurado.

## Dependencias y reversión

La cartografía usa [OpenFreeMap](https://openfreemap.org/) y MapLibre GL JS. El buscador reconoce Hostal Nomaddicts por nombre o por Av. Chapultepec 79 y usa el origen del cotizador para ubicarlo. Para las demás búsquedas, el navegador envía el texto a [Photon](https://github.com/komoot/photon) al pulsar «Buscar». El buscador admite nombres de establecimientos, calles y direcciones. Restringe la búsqueda a los límites navegables del mapa y valida las coordenadas antes de mostrar resultados. Muestra el nombre del establecimiento y su dirección o zona cuando están disponibles. Marca como aproximadas las coincidencias de calle sin número. La disponibilidad y precisión dependen del servicio público y de los datos de OpenStreetMap. El pin permite cotizar manualmente si un lugar o una dirección no aparecen. La galería usa fotos de CDMX con créditos y los efectos de React Bits vendorizados en `frontend/src/effects/`. Para revertir la versión de DEV, abrir un PR que revierta el commit de integración y verificar `/version.json` después del despliegue.
