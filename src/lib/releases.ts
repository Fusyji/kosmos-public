export const RELEASES = [
  {
    version: "0.19.0",
    date: "2026-12-27",
    title: "Límite de intentos al entrar",
    notes: ["Si te equivocas varias veces con la contraseña o con un código del correo, el acceso se bloquea unos minutos. También se limita cuántos códigos se pueden pedir por hora. Si no te equivocaste tú, espera un poco y vuelve a intentarlo; tu cuenta y tus datos no cambian."],
  },
  {
    version: "0.18.0",
    date: "2026-12-13",
    title: "Botón de pánico",
    notes: ["Configuración → «Botón de pánico»: mantenlo pulsado 2 segundos para borrar todos tus datos y cerrar la sesión al instante. No se puede deshacer. Tu usuario y tu contraseña se conservan, como en «Borrar datos y restablecer»."],
  },
  {
    version: "0.17.2",
    date: "2026-11-29",
    title: "El chat con IA es experimental",
    notes: ["Asistente: «Chat con IA» queda marcado como experimental, porque sus respuestas pueden ser incorrectas. Tus saldos, gastos y movimientos no dependen de él."],
  },
  {
    version: "0.17.1",
    date: "2026-11-29",
    title: "El asistente no adivina importes ni fechas",
    notes: [
      "Si el importe no está claro («20 y medio», «compré 3 cervezas»), el asistente lo deja vacío para que lo escribas tú.",
      "«Anoche» y «antes de ayer» ponen la fecha correcta; con «en enero» o «el fin de semana» la fecha queda por completar.",
      "El bloqueo por PIN se aplica también al entrar directamente en Asistente y Cripto.",
    ],
  },
  {
    version: "0.17.0",
    date: "2026-11-29",
    title: "El asistente prepara tus movimientos",
    notes: [
      "Dile «gasté 20 en comida», «cobré mi sueldo, 450» o «pasa 50 del banco a efectivo» (escrito o dictado) y el asistente prepara el movimiento.",
      "Nada se guarda solo: pulsa «Revisar y guardar», comprueba el formulario, completa lo que falte y confirma.",
      "Editar o borrar sigue haciéndose desde cada pantalla.",
    ],
  },
  {
    version: "0.16.2",
    date: "2026-11-29",
    title: "Privacidad del asistente, con exactitud",
    notes: [
      "«Chat con IA» ya no recibe las respuestas con tus datos que aparecen en la conversación: solo lo que has hablado con él.",
      "Asistente: los textos aclaran que lo que escribes no se envía a ningún servidor, pero que el dictado por voz puede usar el servicio en línea de tu navegador.",
    ],
  },
  {
    version: "0.16.1",
    date: "2026-11-29",
    title: "El menú «Más» responde con conexión lenta",
    notes: ["Corregido: al tocar una sección en «Más» con conexión lenta, el menú se cerraba y la app se quedaba en la misma pantalla."],
  },
  {
    version: "0.16.0",
    date: "2026-11-29",
    title: "El asistente sabe lo que te deben y lo que falta por pagar",
    notes: [
      "Asistente: «¿cuánto me deben?» o «¿cuánto me falta por cobrar?» responde con tus ingresos pendientes (antes daba los ingresos del mes).",
      "Asistente: «¿qué me falta por pagar?» muestra los gastos estimados del mes, cuáles ya pagaste y cuánto falta; también «el mes que viene» o un mes concreto.",
    ],
  },
  {
    version: "0.15.1",
    date: "2026-11-29",
    title: "El asistente respeta las fechas",
    notes: [
      "Asistente: «¿cuánto gasté en octubre / hoy / ayer / esta semana / en 2025?» responde con ese período; antes daba las cifras del mes actual. Si no sabe calcular el período que pides, lo dice en vez de dar otra cifra.",
      "Asistente: ante «gasté 20 en comida» o «regístrame un gasto» avisa de que no registró nada (por ahora solo consulta).",
    ],
  },
  {
    version: "0.15.0",
    date: "2026-11-26",
    title: "Borrar datos y empezar de cero",
    notes: [
      "Configuración: nuevo botón «Borrar datos y restablecer». Elimina tus cuentas, movimientos, categorías, presupuestos, inversiones, ingresos pendientes, gastos estimados y preferencias. Tu usuario, contraseña y PIN se conservan.",
      "No se puede deshacer: pide escribir BORRAR para confirmar. Si quieres una copia, usa antes «Exportar».",
    ],
  },
  {
    version: "0.14.0",
    date: "2026-11-19",
    title: "Confiar en este dispositivo",
    notes: [
      "Inicio de sesión: nueva casilla «Confiar en este dispositivo durante 30 días». Si la marcas y verificas el código de correo, durante 30 días ese navegador entra con tu contraseña sin pedirte el código cada vez. Si usas app autenticadora, se sigue pidiendo como siempre.",
      "No la uses en equipos compartidos. En Seguridad → «Dispositivos sin código de correo» ves cada dispositivo (navegador, IP y fecha de caducidad) y puedes olvidarlo cuando quieras; cambiar tu contraseña los olvida todos.",
    ],
  },
  {
    version: "0.13.0",
    date: "2026-11-17",
    title: "Chat con IA en tu dispositivo",
    notes: [
      "Asistente: nuevo «Chat con IA» opcional. Descarga una vez un modelo pequeño (unos 290 MB, mejor con Wi-Fi; necesita un dispositivo con WebGPU) y conversa contigo y explica conceptos de finanzas, con la respuesta apareciendo mientras se escribe y un botón para detenerla.",
      "Todo corre en tu dispositivo y el modelo no ve tus datos: las cifras siguen saliendo de las consultas de Kosmos. Al ser un modelo pequeño puede equivocarse y es lento en teléfonos modestos; cada respuesta lo avisa.",
      "Corregido: al tocar «enviar» con el teclado abierto, el campo perdía el foco, la barra inferior reaparecía y el toque podía caer fuera del botón. Ahora el campo conserva el foco.",
      "Mejora: «Entender más preguntas» distingue mejor las preguntas de conceptos financieros (por ejemplo «¿qué es la inflación?») de las consultas a tus datos.",
    ],
  },
  {
    version: "0.12.1",
    date: "2026-11-17",
    title: "El asistente saluda y explica qué puede hacer",
    notes: [
      "Asistente: ahora responde a «hola», «gracias» y «¿qué puedes responder?» con un saludo y una lista de preguntas de ejemplo, en vez de decir que no tiene el dato.",
      "Cuando no entiende una pregunta, lo dice con claridad («No entendí esa pregunta») y sugiere cómo preguntar. El modelo opcional de «Entender más preguntas» solo elige qué consulta de tus datos hacer: no es un chat libre, y el texto del panel ahora lo aclara.",
    ],
  },
  {
    version: "0.12.0",
    date: "2026-11-17",
    title: "Un chat de asistente más cómodo y menos esperas al abrir",
    notes: [
      "Asistente: nuevo diseño al estilo de los chats actuales. Saludo, sugerencias en tarjetas, respuestas sin burbuja, campo de pregunta en píldora y sugerencias en una fila desplazable durante la conversación.",
      "Kosmos hace menos llamadas al servidor al abrir y al volver de segundo plano (antes pedía dos veces la sesión y repetía comprobaciones), lo que reduce esperas, sobre todo con conexión lenta.",
    ],
  },
  {
    version: "0.11.0",
    date: "2026-11-17",
    title: "Atrás funciona como esperas, y no pierdes lo que estás escribiendo",
    notes: [
      "El botón «atrás» del teléfono ahora cierra la ventana abierta (nuevo movimiento, cuenta, detalle…) en vez de sacarte de la pantalla. Tras desbloquear con el PIN, «atrás» ya no vuelve a pedirte el PIN: sale de Kosmos o regresa a la pantalla anterior.",
      "Si minimizas Kosmos con un movimiento a medias y el teléfono recarga la página o la bloquea por inactividad, al volver y desbloquear se reabre el formulario con los datos que habías escrito. Cerrarlo a propósito (X, atrás o guardar) descarta el borrador, y cerrar sesión lo borra.",
      "Asistente: nuevo diseño de chat con burbujas y avatar, indicador de «pensando» mientras interpreta, sugerencias en una sola fila desplazable y botón «Nueva conversación».",
      "Más fluidez al desplazarte en el teléfono: quitamos los desenfoques de la barra inferior y de las ventanas, y Kosmos hace menos trabajo en cada toque.",
    ],
  },
  {
    version: "0.10.0",
    date: "2026-11-15",
    title: "El asistente entiende más formas de preguntar",
    notes: [
      "Nuevo en Asistente: «Entender más preguntas». Si lo activas, descarga una sola vez un modelo pequeño (unos 118 MB; mejor con Wi-Fi) y el asistente interpreta preguntas escritas de otra manera, como «¿qué es lo que más pago?».",
      "Todo ocurre en tu dispositivo: tus preguntas no salen de él. El asistente sigue solo consultando tus datos y las cifras las calcula Kosmos, no el modelo.",
      "Cuando usa el modelo te dice cómo entendió la pregunta y puedes corregirlo con «¿No era eso?». Puedes desactivarlo cuando quieras.",
    ],
  },
  {
    version: "0.9.0",
    date: "2026-11-15",
    title: "Explora Kosmos sin crear una cuenta",
    notes: [
      "Nueva vista previa: desde la portada o desde Ingresar puedes probar Kosmos con datos de ejemplo, sin registrarte. Incluye Resumen, Movimientos, Cuentas y Estadísticas.",
      "Puedes registrar movimientos de prueba, pero solo viven en esa pestaña y se borran al cerrarla. No se guarda nada en tu dispositivo ni en el servidor.",
      "Las secciones que necesitan cuenta (como Presupuestos o Inversiones) se desbloquean al registrarte.",
    ],
  },
  {
    version: "0.8.0",
    date: "2026-11-14",
    title: "Sugerencias y pantalla de bloqueo más limpia",
    notes: [
      "Resumen muestra hasta tres sugerencias según tus datos: presupuestos al 80 % o superados, gastar más de lo que ingresas, varios días sin registrar movimientos y más. Puedes descartarlas con la X; las que caducan reaparecen el mes siguiente.",
      "La pantalla de bloqueo muestra solo el formulario del PIN.",
      "En Configuración, «Seguridad y versiones» tiene ahora filas grandes y fáciles de tocar, con su descripción.",
    ],
  },
  {
    version: "0.7.0",
    date: "2026-11-14",
    title: "Candado con PIN y detalle de movimientos",
    notes: [
      "Nuevo candado en la cabecera: bloquea Kosmos al instante y pide tu PIN. Si aún no tienes PIN, te lleva a Seguridad para activarlo.",
      "Si tienes el PIN activado, Kosmos se bloquea solo tras 5 minutos sin usarla (antes eran 10).",
      "Toca cualquier movimiento, en Movimientos o en Resumen, para ver sus detalles: fecha, cuentas, categoría o inversión, comisión, tasa y descripción. Desde ahí también puedes editarlo.",
    ],
  },
  {
    version: "0.6.2",
    date: "2026-11-13",
    title: "Más rápida y formularios más ordenados",
    notes: [
      "Cambiar entre Resumen y las demás pantallas ya no vuelve a cargar tus datos: la navegación es inmediata.",
      "Menos viajes al servidor en cada pantalla y en cada acción, y los gráficos se cargan después de lo importante para que la primera pantalla aparezca antes.",
      "Formularios: etiquetas y campos alineados en cada fila, el importe ocupa todo el ancho, la fecha y la descripción van juntas y el espaciado es el mismo en todos los formularios y ventanas.",
      "El escaneo de facturas tiene un botón de archivo más claro.",
    ],
  },
  {
    version: "0.6.1",
    date: "2026-11-09",
    title: "Desplegables y campos más limpios",
    notes: [
      "Los desplegables se abren bajo el campo en el ordenador y como hoja inferior en el móvil.",
      "El borde al seleccionar un campo o un desplegable es más fino y discreto.",
    ],
  },
  {
    version: "0.6.0",
    date: "2026-11-09",
    title: "Logos de bancos y plataformas",
    notes: [
      "Al crear o editar una cuenta, Kosmos sugiere bancos y plataformas mientras escribes (BDV, Banesco, Binance, OKX y otros) y reconoce si el nombre corresponde a uno real.",
      "Las cuentas reconocidas muestran su logo en Cuentas y en los selectores de cuenta (movimientos, transferencias, filtros y pago de gastos estimados). Funciona también con tus cuentas existentes, sin cambiar nada.",
      "Por ahora son marcas simplificadas (color e iniciales; Binance y OKX con su forma).",
      "Todos los desplegables, también en el ordenador, se abren ahora en la hoja de Kosmos en vez de la lista del sistema.",
    ],
  },
  {
    version: "0.5.1",
    date: "2026-11-09",
    title: "Barra inferior y desplegables más cómodos",
    notes: [
      "Barra inferior: las pestañas se ajustan al tamaño de la letra de tu teléfono y «Resumen» ya no queda apretado ni se desborda.",
      "Los desplegables tienen una flecha propia, con margen respecto al borde.",
    ],
  },
  {
    version: "0.5.0",
    date: "2026-11-08",
    title: "Paletas de color y dictado por voz",
    notes: [
      "Nuevas paletas de color en Configuración → Paleta de color: Predeterminada, Azul, Rojo, Verde y Morado, cada una en versión clara y oscura. Se combinan con el tema claro, oscuro o automático y se guardan en cada dispositivo.",
      "Asistente: botón de micrófono para dictar la pregunta. El texto aparece en el campo mientras hablas; revísalo y pulsa enviar. Según tu dispositivo, el audio lo procesa el servicio de voz del navegador.",
      "Los desplegables en el móvil ahora se abren en una hoja de Kosmos en vez de la ventana del sistema.",
      "La verificación del código de acceso ya no se desborda ni obliga a alejar la página, y el campo del asistente queda siempre sobre la barra inferior.",
      "Barra inferior: el círculo de la sección activa rodea solo el icono, con holgura en todas las pantallas. Más aire dentro del selector Gasto / Ingreso / Transferencia / Inversión.",
    ],
  },
  {
    version: "0.4.2",
    date: "2026-11-08",
    title: "Más espacio en pantalla",
    notes: ["Se quitó la barra «Sesión real» de la parte superior: ahora tienes más espacio para tus datos."],
  },
  {
    version: "0.4.1",
    date: "2026-11-08",
    title: "Ajustes de uso en el móvil",
    notes: [
      "La verificación del código de 6 dígitos ya no desborda la pantalla ni obliga a alejar la página.",
      "Los botones Gasto, Ingreso, Transferencia e Inversión caben siempre dentro de su contenedor.",
      "«Ingresos pendientes» ahora se ve como un botón.",
      "Al escribir, la barra inferior y el botón «+» se ocultan para no tapar el campo ni el teclado.",
      "El resumen muestra por defecto VES, USDT y BTC (y tu moneda principal). USD y ARS se pueden activar en Configuración → Monedas del resumen; la preferencia se guarda en cada dispositivo.",
    ],
  },
  {
    version: "0.4.0",
    date: "2026-11-07",
    title: "Nueva interfaz y asistente de consultas",
    notes: [
      "Interfaz renovada: botones y tarjetas más redondeados, saldo destacado en el resumen y movimientos agrupados por día. En el móvil, una barra inferior con Resumen, Movimientos y Cuentas, y el resto de secciones en «Más».",
      "Botón «?» en cada pantalla con una explicación breve de lo que puedes hacer en ella.",
      "Todos los importes se muestran con el mismo formato (coma decimal, punto de miles) y con su código de moneda.",
      "Nuevo Asistente (en «Más»): pregunta por tus saldos, gastos, presupuestos o cómo usar Kosmos. Solo consulta tus datos, funciona en tu dispositivo y no guarda la conversación; no registra ni modifica nada.",
      "Pantallas de inicio de sesión, registro y portada con el nuevo estilo, y un indicador de foco más visible al navegar con teclado.",
    ],
  },
  {
    version: "0.3.2",
    date: "2026-11-07",
    title: "Cripto vuelve a conectarse",
    notes: ["Corregido el aviso «Sin conexión con el mercado» en Cripto: el precio y el gráfico de Bitcoin ahora usan el servicio de datos públicos de Binance, que no está bloqueado por región."],
  },
  {
    version: "0.3.1",
    date: "2026-11-01",
    title: "Más información de Bitcoin",
    notes: [
      "Gráfico del precio de Bitcoin por día, semana, mes y año, con variación, máximo y mínimo del período.",
      "Máximo, mínimo y volumen de las últimas 24 horas.",
      "Si tienes BTC en tus cuentas, puedes ver el valor de tu saldo actual a cada precio histórico.",
    ],
  },
  {
    version: "0.3.0",
    date: "2026-11-01",
    title: "Bitcoin, sección Cripto y tutorial guiado",
    notes: [
      "Nueva moneda BTC y nueva sección Cripto: tu Bitcoin cruzado con el precio de mercado, en USDT y en tiempo real.",
      "Tutorial paso a paso que explica cada función de la app. Repítelo desde Configuración → Realizar tutorial.",
      "Corregido un error al editar cuentas, categorías, inversiones y presupuestos. Al editar un presupuesto solo se cambia el límite.",
    ],
  },
  {
    version: "0.2.3",
    date: "2026-10-27",
    title: "Descarga tus códigos de recuperación",
    notes: ["Guarda los códigos de recuperación de MFA en TXT o en un PDF con el diseño de Kosmos. Los archivos se generan en tu navegador."],
  },
  {
    version: "0.2.2",
    date: "2026-10-27",
    title: "Configuración del autenticador mediante QR",
    notes: [
      "Escanea un QR para añadir Kosmos a tu app autenticadora.",
      "La clave manual sigue disponible como alternativa. El QR se genera dentro de Kosmos.",
    ],
  },
  {
    version: "0.2.1",
    date: "2026-10-27",
    title: "Corrección de los formularios de seguridad",
    notes: [
      "Corregidos los botones para configurar, activar y desactivar MFA y cerrar sesiones.",
      "Estados de carga y mensajes junto al formulario para confirmar cada acción.",
      "Navegación y controles de seguridad ajustados al diseño de Kosmos en escritorio y móvil.",
    ],
  },
  {
    version: "0.2.0",
    date: "2026-10-27",
    title: "Versiones, seguridad e identidad de Kosmos",
    notes: [
      "Notas de versión accesibles desde el inicio de sesión.",
      "Aviso cuando hay una nueva versión web disponible, con actualización manual.",
      "Sección de seguridad con sesiones revocables y MFA mediante app autenticadora, disponible al activar la configuración del servidor.",
      "Iconos de Kosmos para las pestañas, favoritos y la pantalla de inicio.",
    ],
  },
] as const;

export const CURRENT_VERSION = RELEASES[0].version;
