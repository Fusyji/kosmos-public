/**
 * Pasos del tutorial guiado. `target` es el valor de `data-tour` del elemento que se
 * resalta; sin `target` (o si no existe en pantalla, p. ej. una lista vacía) el paso se
 * muestra centrado. `href` es la pantalla donde ocurre el paso.
 */
export type TourStep = { title: string; text: string; href: string; target?: string };

export const TOUR_STEPS: readonly TourStep[] = [
  {
    title: "Te damos la bienvenida a KOSMOS",
    text: "Te llevaremos por cada sección de la app y te explicaremos para qué sirve cada función. Dura unos minutos. Puedes salir cuando quieras con Escape o «Omitir tutorial», y repetirlo desde Configuración.",
    href: "/",
  },
  {
    title: "Tu menú de navegación",
    text: "Desde aquí te mueves por toda la app: Resumen, Movimientos, Cuentas, Inversiones, Cripto, Estadísticas, Presupuestos y Configuración. En el móvil el menú está abajo, solo con iconos.",
    href: "/",
    target: "nav",
  },
  {
    title: "Resumen: tu situación de un vistazo",
    text: "Saldo disponible (suma de tus cuentas, sin inversiones), patrimonio estimado (cuentas más portafolio), ingresos, gastos, balance del período y valor del portafolio. Cada moneda se muestra por separado: la app nunca suma monedas distintas.",
    href: "/",
    target: "resumen-kpis",
  },
  {
    title: "Elige el período",
    text: "Cambia el período del resumen: este mes, el mes anterior, los últimos 3, 6 o 12 meses, o el año en curso. Ingresos, gastos, balance y el gráfico por categoría se recalculan según lo que elijas.",
    href: "/",
    target: "page-actions",
  },
  {
    title: "Gráficos del resumen",
    text: "Ingresos frente a gastos por mes, gastos por categoría y la evolución de tu patrimonio. Pasa el cursor o toca un gráfico para ver el detalle de cada mes.",
    href: "/",
    target: "resumen-graficos",
  },
  {
    title: "Últimos movimientos",
    text: "Tus últimas operaciones registradas. «Ver todos» te lleva al historial completo en Movimientos.",
    href: "/",
    target: "resumen-ultimos",
  },
  {
    title: "Ocultar importes",
    text: "Con este botón ocultas todos los importes de la app, útil cuando la usas en público. Vuelve a pulsarlo para mostrarlos; la preferencia se guarda.",
    href: "/",
    target: "ocultar",
  },
  {
    title: "Nuevo movimiento, desde cualquier pantalla",
    text: "Este botón (en el móvil, el «+» flotante) abre el formulario para registrar un ingreso, gasto, transferencia o inversión sin salir de donde estás.",
    href: "/",
    target: "nuevo-mov",
  },
  {
    title: "Cuentas: dónde está tu dinero",
    text: "Crea una cuenta por cada lugar donde guardas dinero: efectivo, banco, billetera digital o ahorros. Cada una tiene su moneda (USD, VES, USDT, ARS o BTC) y un saldo inicial. «Transferir» mueve dinero entre tus cuentas sin contarlo como ingreso ni gasto.",
    href: "/cuentas",
    target: "page-actions",
  },
  {
    title: "Saldos por moneda",
    text: "Aquí ves el total disponible de cada moneda. En cada cuenta, el saldo actual es el saldo inicial más sus movimientos. El lápiz edita la cuenta y la papelera la elimina (solo si no tiene movimientos; la moneda no se puede cambiar si ya tiene).",
    href: "/cuentas",
    target: "cuentas-total",
  },
  {
    title: "Movimientos: registro rápido",
    text: "Elige el tipo (ingreso, gasto, transferencia, compra o venta de inversión), el importe, la cuenta, la categoría, la fecha y una descripción opcional. En una transferencia entre monedas distintas indicas el importe realmente recibido y, si quieres, la comisión y la tasa usada.",
    href: "/movimientos",
    target: "mov-registro",
  },
  {
    title: "Historial y filtros",
    text: "Busca por texto y filtra por tipo, cuenta o mes. Cada movimiento se puede editar o eliminar desde su fila, y los saldos se recalculan al instante.",
    href: "/movimientos",
    target: "mov-filtros",
  },
  {
    title: "Inversiones: tu portafolio",
    text: "Crea una inversión (acciones, ETF, cripto u otra) y usa «Comprar» y «Vender» para registrar tus aportes y cobros. Con «Valoración» anotas cuánto vale hoy: la app calcula lo aportado, lo cobrado y la ganancia o pérdida no realizada. Los valores son estimaciones que actualizas tú.",
    href: "/inversiones",
    target: "page-actions",
  },
  {
    title: "Cripto: el precio del mercado",
    text: "Esta sección está conectada al mercado: muestra el precio de Bitcoin en USDT en tiempo real (Binance) y su variación en 24 horas. El indicador te dice si la conexión está en vivo.",
    href: "/cripto",
    target: "cripto-precio",
  },
  {
    title: "Gráfico del precio",
    text: "Elige Día, Semana, Mes o Año para ver cómo se movió el precio de Bitcoin, con su variación, máximo y mínimo del rango. Si tienes BTC en tus cuentas, «Ver valor de mis BTC» muestra tu saldo actual valorado a cada precio histórico.",
    href: "/cripto",
    target: "cripto-grafico",
  },
  {
    title: "Tu Bitcoin en USDT",
    text: "Suma tus cuentas en BTC y las multiplica por el precio actual para mostrarte cuánto vale en USDT, al segundo. Es solo informativo: no cambia tus saldos. Para verlo, crea una cuenta con moneda BTC en Cuentas.",
    href: "/cripto",
    target: "cripto-equivalencia",
  },
  {
    title: "Estadísticas",
    text: "Los últimos 12 meses en gráficos: gastos por mes, ingresos frente a gastos, gastos por categoría, evolución del balance y del portafolio. Elige la moneda aquí: cada gráfico usa una sola para no mezclar valores.",
    href: "/estadisticas",
    target: "page-actions",
  },
  {
    title: "Presupuestos",
    text: "Define cuánto quieres gastar al mes en una categoría. Cada presupuesto muestra una barra con lo gastado y lo que te queda, y te avisa si te excedes. Cambia el mes para ver los anteriores; tus movimientos nunca se modifican.",
    href: "/presupuestos",
    target: "page-actions",
  },
  {
    title: "Configuración: tus preferencias",
    text: "Elige tu moneda principal (la que se destaca en el resumen), el tema claro u oscuro y si ocultas los importes. Aquí también está el botón «Realizar tutorial» para repetir este recorrido.",
    href: "/configuracion",
    target: "config-preferencias",
  },
  {
    title: "Categorías",
    text: "Crea tus propias categorías de ingreso o gasto. Solo se pueden borrar las que no tienen movimientos ni presupuestos.",
    href: "/configuracion",
    target: "config-categorias",
  },
  {
    title: "Exportar tus datos",
    text: "Descarga una copia de todos tus registros en Excel o en PDF. Solo contiene tus datos: no incluye contraseñas ni información de otros usuarios.",
    href: "/configuracion",
    target: "config-exportar",
  },
  {
    title: "Seguridad",
    text: "Revisa y cierra tus sesiones abiertas, activa la verificación en dos pasos con una app autenticadora y guarda tus códigos de recuperación. También encuentras aquí las notas de versión.",
    href: "/configuracion",
    target: "config-seguridad",
  },
  {
    title: "¡Listo!",
    text: "Ya conoces KOSMOS. Empieza creando tu primera cuenta en Cuentas. Cuando quieras repasar algo, ve a Configuración y pulsa «Realizar tutorial».",
    href: "/configuracion",
  },
];
