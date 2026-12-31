import Link from "next/link";
import { ArrowDownLeft, ArrowRight, ArrowUpRight, Check, EyeOff, FileDown, Layers2, LockKeyhole, MonitorSmartphone, ShieldCheck, Wallet } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { InstalledRedirect } from "./installed-redirect";
import "./landing.css";

const balances = [
  ["USD", "1.250,00"],
  ["VES", "45.320,50"],
  ["USDT", "100,00"],
  ["ARS", "125.000,00"],
];

function Logo() {
  return <span className="landing-logo"><BrandMark className="landing-logoMark" /><span>KOSMOS</span></span>;
}

function DashboardPreview() {
  return (
    <div className="landing-dashboard" role="img" aria-label="Ejemplo ilustrativo del resumen financiero de KOSMOS">
      <div className="landing-dashHeader" aria-hidden="true">
        <div className="landing-dashHeaderTop"><Logo /><span>＋ &nbsp; Nuevo movimiento</span></div>
        <div className="landing-dashNav"><span className="landing-dashNavActive">Resumen</span><span>Movimientos</span><span>Cuentas</span><span>Inversiones</span><span>Estadísticas</span><span>Presupuestos</span><span>Configuración</span></div>
      </div>
      <div className="landing-dashMain">
        <div className="landing-dashTop"><div><strong>Resumen</strong><p>Un poco de perspectiva para decidir mejor.</p></div><span className="landing-period">Este mes ▾</span></div>
        <div className="landing-dashHero">
          <div><span className="landing-tinyLabel">TU DINERO, EN PERSPECTIVA</span><span className="landing-dashHeadline">Más claridad.<br />Más posibilidades.</span><p>Lo que tienes hoy y lo que estás construyendo, en un mismo lugar.</p></div>
          <div className="landing-balanceCard"><span>Saldo disponible <Wallet size={14} /></span>{balances.map(([currency, amount]) => <strong key={currency}>{currency} {amount}</strong>)}</div>
        </div>
        <div className="landing-dashStats"><div><span>Ingresos</span><strong>USD 2.400,00</strong><small>Este mes</small></div><div><span>Gastos</span><strong>USD 875,00</strong><small>Este mes</small></div><div><span>Balance del período</span><strong>USD 1.525,00</strong><small>Ingresos − gastos</small></div></div>
        <div className="landing-chart"><div><strong>Ingresos y gastos</strong><small>Por mes · USD</small></div><div className="landing-bars" aria-hidden="true">{[32, 49, 40, 62, 51, 74, 57, 84, 63, 76, 68, 90].map((height, index) => <i key={index} style={{ height: `${height}%` }} />)}</div><div className="landing-chartMonths"><span>ENE</span><span>FEB</span><span>MAR</span><span>ABR</span><span>MAY</span><span>JUN</span></div></div>
      </div>
      <span className="landing-exampleLabel">Vista ilustrativa · datos de ejemplo</span>
    </div>
  );
}

export function LandingView() {
  return (
    <div className="landing-landing">
      <InstalledRedirect />
      <header className="landing-header">
        <nav className="landing-wrap landing-navigation" aria-label="Navegación principal">
          <a href="#inicio" aria-label="KOSMOS, inicio"><Logo /></a>
          <div className="landing-navLinks"><a href="#funcionalidades">Funcionalidades</a><a href="#multimoneda">Multimoneda</a><a href="#seguridad">Seguridad</a><Link href="/releases">Novedades</Link></div>
          <div className="landing-navActions"><details className="landing-mobileMenu"><summary>Menú</summary><div><a href="#funcionalidades">Funcionalidades</a><a href="#multimoneda">Multimoneda</a><a href="#seguridad">Seguridad</a><Link href="/releases">Novedades</Link></div></details><Link href="/login" className="landing-navButton">Ingresar <ArrowRight size={15} aria-hidden="true" /></Link></div>
        </nav>
      </header>

      <main id="inicio">
        <section className="landing-hero">
          <div className="landing-wrap">
            <div className="landing-heroCopy"><p className="landing-eyebrow"><span /> FINANZAS PERSONALES, EN ORDEN</p><h1>Tus finanzas,<br /><em>en perspectiva.</em></h1><p className="landing-heroDescription">Organiza tus cuentas, registra tus movimientos y comprende tu dinero desde un solo lugar.</p><div className="landing-actions"><Link href="/login" className="landing-primaryButton">Ingresar a KOSMOS <ArrowRight size={17} aria-hidden="true" /></Link><Link href="/explorar" className="landing-secondaryButton">Probar sin cuenta</Link><a href="#funcionalidades" className="landing-textButton">Explorar funcionalidades <span>↓</span></a></div></div>
            <DashboardPreview />
          </div>
        </section>

        <section id="funcionalidades" className="landing-section landing-wrap">
          <div className="landing-sectionIntro"><p className="landing-eyebrow">01 / TU DÍA A DÍA</p><h2>Todo tu dinero,<br /><em>más claro.</em></h2><p>Una visión ordenada empieza por los detalles. Reúne lo que necesitas para entender cómo se mueve tu dinero.</p></div>
          <div className="landing-featureRows">
            <article className="landing-featureRow"><div><span className="landing-number">01</span><h3>Tus cuentas, organizadas.</h3><p>Consulta tus saldos y movimientos desde un mismo espacio, con cada moneda en su lugar.</p></div><div className="landing-miniPanel landing-accountPanel"><div className="landing-miniHead"><span>Cuentas</span><span>Saldo disponible</span></div><div className="landing-accountLine"><span className="landing-iconTile"><Wallet size={18} /></span><span><strong>Cuenta principal</strong><small>Cuenta · USD</small></span><b>USD 1.250,00</b></div><div className="landing-accountLine"><span className="landing-iconTile"><Layers2 size={18} /></span><span><strong>Ahorros</strong><small>Cuenta · VES</small></span><b>VES 45.320,50</b></div></div></article>
            <article className="landing-featureRow landing-reverse"><div><span className="landing-number">02</span><h3>Cada movimiento cuenta.</h3><p>Registra ingresos, gastos y transferencias entre tus cuentas. Organiza tus movimientos por categoría y observa tus hábitos con más claridad.</p></div><div className="landing-miniPanel"><div className="landing-miniHead"><span>Últimos movimientos</span><span>Este mes</span></div><div className="landing-accountLine"><span className="landing-iconTile"><ArrowDownLeft size={18} /></span><span><strong>Ingreso</strong><small>Trabajo</small></span><b>USD 2.400,00</b></div><div className="landing-accountLine"><span className="landing-iconTile"><ArrowUpRight size={18} /></span><span><strong>Gasto</strong><small>Alimentación</small></span><b>USD 125,00</b></div></div></article>
            <article className="landing-featureRow"><div><span className="landing-number">03</span><h3>Presupuestos con perspectiva.</h3><p>Consulta tus presupuestos y sigue su evolución para tener presente lo que has utilizado.</p></div><div className="landing-miniPanel landing-budgetPanel"><div className="landing-miniHead"><span>Presupuestos</span><span>Este mes</span></div><strong>Alimentación</strong><div className="landing-budgetNumbers"><span>USD 320,00 utilizado</span><span>USD 500,00</span></div><div className="landing-progress"><span /></div><small>64 % del presupuesto</small></div></article>
          </div>
        </section>

        <section id="multimoneda" className="landing-currencySection"><div className="landing-wrap landing-currencyGrid"><div><p className="landing-eyebrow">02 / MULTIMONEDA</p><h2>Distintas monedas.<br /><em>Una visión más clara.</em></h2><p>Tu dinero no siempre vive en una sola moneda. KOSMOS mantiene tus saldos separados para que puedas ver cada uno con claridad. Cuando hay datos válidos, consulta referencias USD/VES con su fecha y procedencia.</p><div className="landing-currencyTags">{balances.map(([currency]) => <span key={currency}>{currency}</span>)}</div></div><div className="landing-currencyCard"><div className="landing-currencyCardTop"><span>Saldo disponible</span><Wallet size={18} /></div><p>Organizado por moneda</p>{balances.map(([currency, amount]) => <div className="landing-currencyLine" key={currency}><span>{currency}</span><strong>{currency} {amount}</strong></div>)}<small>Datos de ejemplo · Las monedas se muestran por separado.</small></div></div></section>

        <section className="landing-section landing-wrap"><div className="landing-perspectiveGrid"><div><p className="landing-eyebrow">03 / UNA VISIÓN COMPLETA</p><h2>Los números importan.<br /><em>Entenderlos también.</em></h2><p className="landing-bodyCopy">Del día a día a tus objetivos, encuentra contexto para tus finanzas en un mismo lugar.</p></div><div className="landing-benefitList"><div><span>01</span><div><h3>Una mirada a tu actividad</h3><p>Revisa ingresos, gastos y movimientos con gráficos que ayudan a poner tus números en perspectiva.</p></div></div><div><span>02</span><div><h3>Lo que estás construyendo</h3><p>Haz seguimiento de presupuestos e inversiones con los valores que registras manualmente.</p></div></div><div><span>03</span><div><h3>Tu información, a mano</h3><p>Exporta tu información financiera en Excel o PDF cuando la necesites.</p></div></div></div></div></section>

        <section id="seguridad" className="landing-securitySection"><div className="landing-wrap landing-securityGrid"><div><p className="landing-eyebrow">04 / SEGURIDAD Y CONTROL</p><h2>Tu cuenta,<br /><em>bajo tu control.</em></h2><p>Cuando las opciones de seguridad están habilitadas, puedes gestionar el acceso a tu cuenta y añadir una capa de verificación.</p></div><div className="landing-securityPanel"><div className="landing-securityTitle"><span className="landing-securityIcon"><ShieldCheck size={22} /></span><div><strong>Seguridad de la cuenta</strong><small>Opciones desde configuración</small></div></div><ul><li><Check size={16} /> Gestiona tus sesiones activas</li><li><Check size={16} /> Cierra sesiones individuales u otras sesiones</li><li><Check size={16} /> Activa MFA con una app autenticadora</li><li><Check size={16} /> Utiliza códigos de recuperación de un solo uso</li></ul></div></div></section>

        <section className="landing-section landing-wrap landing-experience"><div><p className="landing-eyebrow">05 / DISEÑADO PARA TI</p><h2>Una experiencia diseñada<br /><em>para la claridad.</em></h2><p className="landing-bodyCopy">En escritorio o en móvil, consulta tu información de la forma que mejor se adapte a ti.</p></div><div className="landing-experienceItems"><div><MonitorSmartphone /><strong>En cualquier pantalla</strong><p>Una interfaz que se adapta a tu dispositivo.</p></div><div><EyeOff /><strong>Privacidad a tu manera</strong><p>Oculta tus importes cuando lo necesites.</p></div><div><LockKeyhole /><strong>Claro u oscuro</strong><p>Elige el tema que prefieras para navegar.</p></div><div><FileDown /><strong>Importes claros</strong><p>Códigos de moneda visibles para cada saldo.</p></div></div></section>

        <section className="landing-closing"><div className="landing-wrap"><p className="landing-eyebrow">TU DINERO, EN PERSPECTIVA</p><h2>Dale claridad<br />a tus finanzas.</h2><p>Un solo espacio para organizar tu información financiera y mantener una mejor perspectiva de tu dinero.</p><Link href="/login" className="landing-primaryButton">Ingresar a KOSMOS <ArrowRight size={17} aria-hidden="true" /></Link></div></section>
      </main>
      <footer className="landing-footer"><div className="landing-wrap landing-footerInner"><div><Logo /><p>Un espacio para comprender mejor<br />tus finanzas personales.</p></div><div className="landing-footerLinks"><a href="#funcionalidades">Funcionalidades</a><a href="#multimoneda">Multimoneda</a><a href="#seguridad">Seguridad</a><Link href="/releases">Notas de versión</Link><Link href="/login">Ingresar</Link></div></div><div className="landing-wrap landing-footerBottom"><span>© KOSMOS</span><span>Finanzas personales, con perspectiva.</span></div></footer>
    </div>
  );
}
