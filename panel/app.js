const SUPABASE_URL = 'https://zmvuueizrehqibjjcbgd.supabase.co';
    const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InptdnV1ZWl6cmVocWliampjYmdkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODk3NTY0MDMsImV4cCI6MjEwNTMzMjQwM30.HVgy61_hS7ecm7sHMz2h5mKtb7r1LXesIjfoH5lZG8M';
    const client = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { fetch: AlphaData.instrumentFetch() },
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storage: window.localStorage
      }
    });

    // Cargar el archivo de sonido
    const sonidoVenta = new Audio('assets/venta.mp3');
    const sonidoMetaVentas = new Audio('assets/meta.mp3');
    const sonidoFinJornada = new Audio('assets/alerta.mp3');
    const AVISO_FIN_JORNADA_MS = 5 * 60 * 60 * 1000;
    let avisoJornadaMostradoId = null;

    const COMPROBANTES_BUCKET = 'comprobantes';
    const BORRADORES_DB = 'alpha-perfumes-local';
    const BORRADORES_STORE = 'borradores_venta';
    const IMAGENES_CATALOGO_BUCKET = 'catalogo-imagenes';
    let edicionImagenProducto = null;


    const datos = AlphaData;
    const PRODUCTOS_COLUMNAS = 'id,nombre,tipo,tamano,precio,precio_sugerido,precio_decant_3ml,precio_decant_5ml,precio_decant_10ml,precio_decant_30ml,stock,ml_restantes,ubicacion_stock,imagen_url,audio_url';
    const VENTAS_COLUMNAS = 'id,fecha,producto_nombre,tipo_venta,monto_total,ganancia_neta,vendedor_email,ubicacion_venta,detalles,notas';
    const MOVIMIENTOS_COLUMNAS = 'id,fecha,producto_id,producto_nombre,producto_tipo,producto_tamano,tipo_movimiento,cantidad,ubicacion_origen,ubicacion_destino,costo_unitario,costo_total,registrado_por';
    const CIERRES_COLUMNAS = 'fecha,ubicacion,contenido,inventario,actualizado_por,actualizado_en';
    const ASISTENCIA_COLUMNAS = 'id,vendedor_email,fecha_ingreso,fecha_salida,horas_trabajadas';
    const CONTACTOS_COLUMNAS = 'id,created_at,nombre,telefono,forma_entrega,estado,pedido_resumen';
    const SOLICITUDES_COLUMNAS = 'id,producto_id,producto_nombre,producto_tamano,ubicacion,ml_anterior,ml_solicitado,stock_anterior,stock_solicitado,estado,solicitado_por,solicitado_en,revisado_por,revisado_en,motivo_rechazo';
    let tabActual = 'venta';
    let historialRevision = 0;
    let cierreRevision = 0;
    let comprobanteRevision = 0;
    let sesionPendienteDeLimpiar = false;
    const firmas = new datos.ReadCache();
    const cargas = new Map();
    async function leerLista(clave, factory, ttl = 60000) {
      const epoch = datos.privateCache.epoch;
      return datos.privateCache.read(clave, () => datos.all(factory, 500, () => epoch === datos.privateCache.epoch), ttl);
    }
    async function lecturaParcial(promise) {
      try { return { data: await promise }; }
      catch (error) { if (error instanceof datos.StaleRead) throw error; return { error }; }
    }
    function protegerCarga(nombre, fn) {
      return function (...args) {
        const clave = nombre + ':' + datos.privateCache.epoch + ':' +
          ['fechaReporteDesde','fechaReporteHasta','fechaCierreInventario'].map(id => document.getElementById(id)?.value || '').join('|');
        if (cargas.has(clave)) return cargas.get(clave);
        const promise = Promise.resolve().then(() => fn(...args)).catch(error => {
          if (!(error instanceof datos.StaleRead)) mostrarAviso(error.message || datos.message(error), 'error');
        }).finally(() => { if (cargas.get(clave) === promise) cargas.delete(clave); });
        cargas.set(clave, promise); return promise;
      };
    }
    function limpiarDatosPrivados() {
      datos.privateCache.setScope(''); datos.privateCache.clear(); firmas.clear(); cargas.clear();
      historialRevision++; cierreRevision++; comprobanteRevision++;
      listaProductos = []; listaVentasCache = []; listaAsistenciaCache = []; cierresInventarioCache = [];
      notasCierreCache = {}; carritoVenta = []; comprobanteBase64 = null; registroAsistenciaActivo = null;
      ultimaVentaTicket = null; ultimoTicketImpresion = null;
      if (intervalTimer) clearInterval(intervalTimer);
      for (const id of ['listaVentas','listaAsistencia','tablaContactos','gridInventario','cierresInventarioPorUbicacion','eventosInventarioCierre','itemPerfume','listaInventarioVenta','resumenInventarioVenta','statsContactos','resumenMasVendidos','contenidoDetalleInventario']) {
        const element = document.getElementById(id);
        element?.replaceChildren();
        if (element?.dataset) delete element.dataset.alphaHtml;
      }
      document.getElementById('modalImgComprobante').src = '';
      document.getElementById('modalComprobante').classList.add('hidden');
      document.getElementById('imgComprobantePreview').src = '';
      document.getElementById('prevImg').src = '';
      for (const id of ['vtaNotas','vtaFotoComprobante']) document.getElementById(id).value = '';
      for (const id of ['metrTotal','metrBajo','metrAgotado']) document.getElementById(id).textContent = '0';
      document.getElementById('previewComprobanteContainer').classList.add('hidden');
      gruposAbiertosInventario = []; perfumesRegaloFiltrados = [];
      inventarioVentaGrupos = []; grupoSeleccionadoVenta = null;
      ocultarTrasladoReciente();
      ubicacionAsignada = null;
      asignacionesCache = [];
      perfilActual = null;
      perfilesCache = [];
      aplicarPerfilEnCabecera();
      aplicarRestriccionUbicacion();
      detenerNotificacionesPedidos();
      alertasInventarioActuales = []; ubicacionFiltroActual = null; categoriaFiltroActual = 'TODOS'; soloConStockInventario = false;
      edicionImagenProducto = null;
      for (const id of ['modalDetalleInventario','modalTrasladoStock','modalImagenProducto','modalRegaloPerfume']) document.getElementById(id)?.classList.add('hidden');
      avisoMetaVentasFecha = null; avisoJornadaMostradoId = null;
      renderizarCarrito();
      miGraficoVentas?.destroy(); miGraficoVentas = null;
      miGraficoVendedores?.destroy(); miGraficoVendedores = null;
    }
    window.addEventListener('alpha:service-error', event => {
      mostrarAviso(datos.message(event.detail), 'error');
      if (event.detail.status === 401 && usuarioActual) {
        if (procesandoVenta) sesionPendienteDeLimpiar = true;
        else { limpiarDatosPrivados(); usuarioActual = null; }
        document.getElementById('sec-app').classList.add('hidden');
        document.getElementById('sec-login').classList.remove('hidden');
      }
    });
    async function leerVentas(desde, hasta) {
      const clave = 'ventas:' + desde + ':' + hasta;
      const epoch = datos.privateCache.epoch;
      const [ventas, conCaptura] = await Promise.all([
        leerLista(clave, () => datos.dates(client.from('ventas').select(VENTAS_COLUMNAS), 'fecha', desde, hasta).order('fecha', { ascending: false }).order('id', { ascending: false })),
        leerLista(clave + ':capturas', () => datos.dates(client.from('ventas').select('id').not('comprobante_url', 'is', null).neq('comprobante_url', ''), 'fecha', desde, hasta).order('id'))
      ]);
      if (epoch !== datos.privateCache.epoch) throw new datos.StaleRead();
      const ids = new Set(conCaptura.map(v => String(v.id)));
      return ventas.map(v => ({ ...v, tiene_comprobante: ids.has(String(v.id)) }));
    }
    async function actualizarVistaActual() {
      if (!usuarioActual || procesandoVenta) return;
      datos.privateCache.clear();
      if (tabActual === 'asistencia') await cargarEstadoAsistencia();
      else if (tabActual === 'contactos') await cargarContactosMarketing();
      else if (tabActual === 'solicitudes') await cargarSolicitudes();
      else await cargarTodo();
    }

    const ADMIN_EMAILS = ['diego@alpha.com', 'luis@alpha.com', 'mau@alpha.com', 'habibi@alpha.com'];

    // Promo de decants: 2x25 (3 ml), 2x45 (5 ml) y 2x60 (10 ml).
    // Desde 2 unidades, TODAS las unidades de esa fragancia llevan el precio promo.
    // Se excluyen estos nombres aunque tengan 2 o más decants.
    const DECANT_PROMO_PRECIOS = { '3ml': 12.5, '5ml': 22.5, '10ml': 30 };
    const DECANT_PROMO_EXCLUIDOS = ['9pm night out', 'liquid brun', 'al haramain amber oud', 'bharara'];

    // null = puede entrar cualquier cuenta creada manualmente en Supabase.
    // Si algún día quieres limitarlo, cambia null por una lista de correos.
    const USUARIOS_PERMITIDOS = null;

    function puedeEntrarAlPanel(usuario) {
      if (!usuario || !usuario.email) return false;
      if (!USUARIOS_PERMITIDOS) return true;
      return USUARIOS_PERMITIDOS
        .map(correo => correo.toLowerCase())
        .includes(String(usuario.email).toLowerCase());
    }

    async function cerrarSesionNoAutorizada() {
      try { await client.auth.signOut(); } catch { /* La sesión se limpia igual. */ }
      alert('Esta cuenta no está autorizada para entrar al panel de ALPHA.');
    }

    let usuarioActual = null;
    let cierresInventarioCache = [];
    let listaProductos = [];
    let solicitudesMedicion = [];
    let contactosMarketing = [];
    let filtroEstadoContactos = 'todos';
    let prevStockBaseVenta = '';
    const aperturasEnProceso = new Set();
    let gruposAbiertosInventario = [];
    let carritoVenta = [];
    let inventarioVentaGrupos = [];
    let grupoSeleccionadoVenta = null;
    let comprobanteBase64 = null;
    let listaVentasCache = [];
    let ultimaVentaTicket = null;
    let ultimoTicketImpresion = null;
    let notasCierreCache = {};
    let listaAsistenciaCache = [];
    let registroAsistenciaActivo = null;
    let intervalTimer = null;
    
    // INSTANCIAS DE LOS DOS GRÁFICOS
    let miGraficoVentas = null;
    let miGraficoVendedores = null;

    let categoriaFiltroActual = 'TODOS';
    let ubicacionFiltroActual = null;
    let soloConStockInventario = false;
    let vistaInventarioActual = 'tarjetas';
    let historialBusqueda = '';

    // Avisos de nuevos pedidos (tabla contactos): Realtime + respaldo por sondeo.
    let pedidosRealtime = null;
    let pedidosPollTimer = null;
    const pedidosVistosIds = new Set();
    let pedidosInicializados = false;
    let pedidosNuevosSinVer = 0;

    // Asignación de ubicación por trabajador (la gestiona un administrador).
    let ubicacionAsignada = null;
    let asignacionesCache = [];
    let perfilActual = null;
    let perfilesCache = [];
    let perfilEditandoEmail = null;
    let alertasInventarioActuales = [];
    let procesandoVenta = false;
    let perfumesRegaloFiltrados = [];

    const PUNTO_EQUILIBRIO = 140;
    const META_DIARIA = 500;
    const META_DIARIA_ANTERIOR = 199;
    const METAS_DIARIAS_STORAGE = 'alpha-metas-diarias';
    let metasDiarias = cargarMetasDiarias();
    const EQUILIBRIOS_DIARIOS_STORAGE = 'alpha-equilibrios-diarios';
    let equilibriosDiarios = cargarEquilibriosDiarios();
    let avisoMetaVentasFecha = null;

    function cargarMetasDiarias() {
      try {
        const guardadas = JSON.parse(localStorage.getItem(METAS_DIARIAS_STORAGE) || '{}');
        return guardadas && typeof guardadas === 'object' && !Array.isArray(guardadas) ? guardadas : {};
      } catch (error) {
        console.warn('No se pudieron cargar las metas diarias:', error);
        return {};
      }
    }

    function obtenerMetaDiaria(fecha) {
      if (Object.prototype.hasOwnProperty.call(metasDiarias, fecha)) return Number(metasDiarias[fecha]);
      return fecha >= fechaLocalClave() ? META_DIARIA : META_DIARIA_ANTERIOR;
    }

    function cargarEquilibriosDiarios() {
      try {
        const guardados = JSON.parse(localStorage.getItem(EQUILIBRIOS_DIARIOS_STORAGE) || '{}');
        return guardados && typeof guardados === 'object' && !Array.isArray(guardados) ? guardados : {};
      } catch (error) {
        console.warn('No se pudieron cargar los puntos de equilibrio diarios:', error);
        return {};
      }
    }

    function obtenerPuntoEquilibrioDiario(fecha) {
      return Object.prototype.hasOwnProperty.call(equilibriosDiarios, fecha)
        ? Number(equilibriosDiarios[fecha])
        : PUNTO_EQUILIBRIO;
    }

    function cargarMetaEnFormulario() {
      const fecha = document.getElementById('fechaMetaDiaria')?.value;
      const campoMonto = document.getElementById('montoMetaDiaria');
      if (fecha && campoMonto) campoMonto.value = obtenerMetaDiaria(fecha);
    }

    function cargarEquilibrioEnFormulario() {
      const fecha = document.getElementById('fechaEquilibrioDiario')?.value;
      const campoMonto = document.getElementById('montoEquilibrioDiario');
      if (fecha && campoMonto) campoMonto.value = obtenerPuntoEquilibrioDiario(fecha);
    }

    function guardarPuntoEquilibrioDiario() {
      const fecha = document.getElementById('fechaEquilibrioDiario')?.value;
      const monto = Number(document.getElementById('montoEquilibrioDiario')?.value);
      if (!fecha || !Number.isFinite(monto) || monto < 0) return alert('Ingresa una fecha y un punto de equilibrio válido.');
      equilibriosDiarios[fecha] = monto;
      localStorage.setItem(EQUILIBRIOS_DIARIOS_STORAGE, JSON.stringify(equilibriosDiarios));
      renderizarGraficoVentas(ultimoGruposVentas || {});
    }

    function quitarPuntoEquilibrioDiario() {
      const fecha = document.getElementById('fechaEquilibrioDiario')?.value;
      if (!fecha) return alert('Selecciona la fecha que quieres restablecer.');
      delete equilibriosDiarios[fecha];
      localStorage.setItem(EQUILIBRIOS_DIARIOS_STORAGE, JSON.stringify(equilibriosDiarios));
      renderizarGraficoVentas(ultimoGruposVentas || {});
    }

    function guardarMetaDiaria() {
      const fecha = document.getElementById('fechaMetaDiaria')?.value;
      const monto = Number(document.getElementById('montoMetaDiaria')?.value);
      if (!fecha || !Number.isFinite(monto) || monto < 0) return alert('Ingresa una fecha y una meta válida.');
      metasDiarias[fecha] = monto;
      localStorage.setItem(METAS_DIARIAS_STORAGE, JSON.stringify(metasDiarias));
      renderizarGraficoVentas(ultimoGruposVentas || {});
    }

    function quitarMetaDiaria() {
      const fecha = document.getElementById('fechaMetaDiaria')?.value;
      if (!fecha) return alert('Selecciona la fecha que quieres restablecer.');
      delete metasDiarias[fecha];
      localStorage.setItem(METAS_DIARIAS_STORAGE, JSON.stringify(metasDiarias));
      renderizarGraficoVentas(ultimoGruposVentas || {});
    }

    let ultimoGruposVentas = {};

    function fechaLocalClave(fecha = new Date()) {
      return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}-${String(fecha.getDate()).padStart(2, '0')}`;
    }

    function escaparHTML(texto) {
      return String(texto ?? '').replace(/[&<>"']/g, caracter => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
      })[caracter]);
    }

    function reproducirAudioYEsperar(audio) {
      return new Promise(resolve => {
        let resuelto = false;
        const terminar = () => {
          if (resuelto) return;
          resuelto = true;
          audio.removeEventListener('ended', terminar);
          audio.removeEventListener('error', terminar);
          resolve();
        };
        audio.addEventListener('ended', terminar, { once: true });
        audio.addEventListener('error', terminar, { once: true });
        audio.currentTime = 0;
        audio.play().catch(error => {
          console.warn('El navegador bloqueó la reproducción del audio:', error);
          terminar();
        });
        const esperaMaxima = Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration * 1000 + 1500
          : 20000;
        setTimeout(terminar, esperaMaxima);
      });
    }

    async function comprobarMetaVentasDiaria(audioVentaFinalizado) {
      const hoy = fechaLocalClave();
      if (avisoMetaVentasFecha === hoy) return;
      const inicio = new Date();
      inicio.setHours(0, 0, 0, 0);
      const fin = new Date(inicio);
      fin.setDate(fin.getDate() + 1);
      let data;
      try {
        data = await leerLista('meta:' + hoy, () => client.from('ventas').select('id,monto_total')
          .gte('fecha', inicio.toISOString()).lt('fecha', fin.toISOString()).order('id'));
      } catch (_) {
        // The optional announcement must never interrupt cleanup of a saved sale.
        console.warn('No se pudo comprobar la meta diaria de ventas.'); return;
      }
      const totalDia = (data || []).reduce((suma, venta) => suma + Number(venta.monto_total || 0), 0);
      if (totalDia < obtenerMetaDiaria(hoy)) return;
      avisoMetaVentasFecha = hoy;
      const mensaje = `¡Meta de ventas alcanzada! Hoy se vendieron S/ ${totalDia.toFixed(2)}.`;
      if (audioVentaFinalizado) await audioVentaFinalizado;
      reproducirAudioYEsperar(sonidoMetaVentas);
      mostrarAviso(mensaje, 'success');
      alert(mensaje);
    }

    // CAJA DEL DÍA (pestaña Vender): totales por método de pago.
    // El método queda guardado en ubicacion_venta con el formato "Canal (Metodo)".
    function metodoDePagoDeVenta(ubicacionVenta) {
      const coincidencia = /\(([^()]*)\)\s*$/.exec(String(ubicacionVenta || ''));
      const texto = (coincidencia ? coincidencia[1] : '').toLowerCase();
      if (texto.includes('yape')) return 'Yape';
      if (texto.includes('efectivo')) return 'Efectivo';
      if (texto.includes('tarjeta')) return 'Tarjeta';
      return 'Otros';
    }

    function canalDeVenta(ubicacionVenta) {
      return normalizarUbicacion(String(ubicacionVenta || '').replace(/\s*\([^()]*\)\s*$/, '').trim());
    }

    const CANALES_CAJA = [
      { clave: 'Tienda Local', id: 'cajaEfectivoLocal' },
      { clave: 'Alpha Móvil 1', id: 'cajaEfectivoMovil' },
      { clave: 'Alpha Móvil 2', id: 'cajaEfectivoMovil2' },
      { clave: 'Barbería', id: 'cajaEfectivoBarberia' }
    ];

    async function cargarCajaDelDia() {
      if (!usuarioActual) return;
      const hoy = fechaLocalClave();
      const inicio = new Date();
      inicio.setHours(0, 0, 0, 0);
      const fin = new Date(inicio);
      fin.setDate(fin.getDate() + 1);
      let data;
      try {
        data = await leerLista('caja:' + hoy, () => client.from('ventas').select('monto_total,ubicacion_venta')
          .gte('fecha', inicio.toISOString()).lt('fecha', fin.toISOString()).order('id'));
      } catch (_) {
        // La caja es informativa: nunca debe interrumpir el resto de la app.
        console.warn('No se pudo cargar la caja del día.'); return;
      }
      const totales = { Yape: 0, Efectivo: 0, Tarjeta: 0, Otros: 0 };
      const efectivoPorCanal = {};
      let numeroVentas = 0;
      for (const venta of (data || [])) {
        const metodo = metodoDePagoDeVenta(venta.ubicacion_venta);
        const monto = Number(venta.monto_total || 0);
        totales[metodo] = (totales[metodo] || 0) + monto;
        if (metodo === 'Efectivo') {
          const canal = canalDeVenta(venta.ubicacion_venta);
          efectivoPorCanal[canal] = (efectivoPorCanal[canal] || 0) + monto;
        }
        numeroVentas++;
      }
      const pintar = (id, valor) => {
        const elemento = document.getElementById(id);
        if (elemento) elemento.textContent = 'S/ ' + valor.toFixed(2);
      };
      const elementoFecha = document.getElementById('cajaFecha');
      if (elementoFecha) elementoFecha.textContent = '· ' + new Date().toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' });
      pintar('cajaMontoYape', totales.Yape);
      pintar('cajaMontoEfectivo', totales.Efectivo);
      pintar('cajaMontoTarjeta', totales.Tarjeta);
      const totalDia = totales.Yape + totales.Efectivo + totales.Tarjeta + totales.Otros;
      pintar('cajaMontoTotal', totalDia);
      pintar('cajaMontoTotalDetalle', totalDia);
      for (const canal of CANALES_CAJA) pintar(canal.id, efectivoPorCanal[canal.clave] || 0);
      const elementoNumero = document.getElementById('cajaNumVentas');
      if (elementoNumero) elementoNumero.textContent = String(numeroVentas);
    }

    function refrescarCajaDelDia() {
      datos.privateCache.entries.delete('caja:' + fechaLocalClave());
      cargarCajaDelDia();
    }

    const IMG_DEFAULT = 'https://static.vecteezy.com/system/resources/thumbnails/067/553/667/small/minimalist-graphic-illustration-of-a-bottle-useful-for-beauty-wellness-or-container-themes-simplicity-and-clean-design-enhance-visual-impact-vector.jpg';
    const UBICACIONES_INVENTARIO = ['Tienda Local', 'Alpha Móvil 1', 'Alpha Móvil 2', 'Barbería'];

    // Los registros antiguos decían solo "Alpha Móvil"; se leen como el carro 1.
    function normalizarUbicacion(valor) {
      const texto = String(valor || '').trim();
      return texto === 'Alpha Móvil' ? 'Alpha Móvil 1' : (texto || 'Tienda Local');
    }

    function esAdmin() {
      return usuarioActual && ADMIN_EMAILS.map(e => e.toLowerCase()).includes(usuarioActual.email.toLowerCase());
    }

    // Restaurar la sesión persistente al volver a abrir o cambiar de app.
    client.auth.getSession().then(({ data, error }) => {
      if (error) console.error('No se pudo recuperar la sesión:', error.message);
      if (data?.session?.user) {
        if (!puedeEntrarAlPanel(data.session.user)) { void cerrarSesionNoAutorizada(); return; }
        usuarioActual = data.session.user;
        iniciarApp();
      }
    });

    client.auth.onAuthStateChange((event, session) => {
      if (session?.user && !puedeEntrarAlPanel(session.user)) {
        void cerrarSesionNoAutorizada();
        return;
      }
      if (session?.user && usuarioActual && session.user.id !== usuarioActual.id) {
        limpiarDatosPrivados(); usuarioActual = session.user;
        setTimeout(() => { void iniciarApp(); }, 0);
      }
      if (event === 'SIGNED_OUT') {
        limpiarDatosPrivados();
        usuarioActual = null;
        ultimaVentaTicket = null;
        ultimoTicketImpresion = null;
        document.getElementById('conexionImpresora').close();
        document.getElementById('alpha-ticket-frame')?.remove();
        document.getElementById('ticketVentaReciente').classList.add('hidden');
        if (intervalTimer) clearInterval(intervalTimer);
        document.getElementById('sec-app').classList.add('hidden');
        document.getElementById('sec-login').classList.remove('hidden');
      }
    });

    document.getElementById('formLogin').addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('loginEmail').value;
      const password = document.getElementById('loginPass').value;
      
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) alert('Error al ingresar: ' + error.message);
      else if (!puedeEntrarAlPanel(data.user)) {
        await cerrarSesionNoAutorizada();
      } else {
        usuarioActual = data.user;
        iniciarApp();
      }
    });

    async function imprimirTicket(venta) {
      if (!usuarioActual || !venta) return;
      ultimoTicketImpresion = venta;
      try { await window.AlphaTicket.imprimir(venta, { corregirOrdenHojas: document.getElementById('corregirOrdenHojas').checked }); }
      catch (error) { alert(error.message); }
    }

    function abrirConexionImpresora() {
      if (!usuarioActual) return;
      document.getElementById('btnReintentarTicket').disabled = !(ultimoTicketImpresion || ultimaVentaTicket);
      document.getElementById('conexionImpresora').showModal();
    }

    try {
      document.getElementById('corregirOrdenHojas').checked = localStorage.getItem('alpha-catprinter-invertir-hojas') !== 'false';
    } catch { /* La preferencia funciona también sin almacenamiento local. */ }
    document.getElementById('corregirOrdenHojas').addEventListener('change', event => {
      try { localStorage.setItem('alpha-catprinter-invertir-hojas', String(event.target.checked)); } catch { /* Solo esta sesión. */ }
    });

    function reintentarTicketImpresora() {
      const venta = ultimoTicketImpresion || ultimaVentaTicket;
      if (!usuarioActual || !venta) return;
      document.getElementById('conexionImpresora').close();
      void imprimirTicket(venta);
    }

    function imprimirTicketReciente() {
      void imprimirTicket(ultimaVentaTicket);
    }

    async function iniciarApp() {
      const scope = usuarioActual.id || usuarioActual.email;
      if (datos.privateCache.scope !== scope) { limpiarDatosPrivados(); datos.privateCache.setScope(scope); firmas.setScope(scope); }
      tabActual = 'venta';
      for (const tab of ['venta','stock','solicitudes','cierre','historial','asistencia','contactos']) {
        document.getElementById('tab-' + tab).classList.toggle('hidden', tab !== 'venta');
        const button = document.querySelector('.nav-tabs [data-tab="' + tab + '"]');
        if (tab === 'venta') button?.setAttribute('aria-current', 'page');
        else button?.removeAttribute('aria-current');
      }
      const epochInicio = datos.privateCache.epoch;
      document.getElementById('sec-login').classList.add('hidden');
      document.getElementById('sec-app').classList.remove('hidden');
      document.getElementById('userLogged').innerText = `Usuario: ${usuarioActual.email} ${esAdmin() ? ' (ADMIN)' : ''}`;
      
      const btnExcel = document.getElementById('btnExportarExcel');
      const btnAsistenciaExcel = document.getElementById('btnExportarAsistencia');
      const btnCrearProducto = document.getElementById('btnAbrirCrearProducto');

      if (esAdmin()) {
        btnExcel.classList.remove('hidden');
        btnAsistenciaExcel.classList.remove('hidden');
        btnCrearProducto.classList.remove('hidden');
      } else {
        btnExcel.classList.add('hidden');
        btnAsistenciaExcel.classList.add('hidden');
        btnCrearProducto.classList.add('hidden');
      }

      // Los reportes, el cierre de inventario y los contactos de clientes
      // contienen costos, márgenes o datos personales: solo administradores.
      for (const tab of ['cierre', 'historial', 'contactos']) {
        const boton = document.querySelector('.nav-tabs [data-tab="' + tab + '"]');
        if (boton) boton.classList.toggle('hidden', !esAdmin());
      }

      await restaurarBorradorVenta();
      if (epochInicio !== datos.privateCache.epoch || !usuarioActual) return;
      await cargarPerfil();
      await cargarUbicacionAsignada();
      document.getElementById('histKpiGanancia')?.classList.toggle('hidden', !esAdmin());
      marcarRangoHistorial('todo');
      aplicarVistaInventarioGuardada();
      sincronizarChipsPago();
      renderizarCarrito();
      await cargarTodo();
      await cargarEstadoAsistencia();
      await actualizarBadgeSolicitudes().catch(() => {});
      iniciarNotificacionesPedidos();
    }

    async function cerrarSesion() {
      if (intervalTimer) clearInterval(intervalTimer);
      await borrarBorradorVenta();
      const { error } = await client.auth.signOut();
      if (error) alert('No se pudo cerrar sesión: ' + error.message);
    }

    let avisoTimer = null;
    function mostrarAviso(mensaje, tipo = 'success') {
      const aviso = document.getElementById('avisoApp');
      aviso.textContent = mensaje;
      aviso.className = 'toast-region toast-' + tipo + ' is-visible';
      clearTimeout(avisoTimer);
      avisoTimer = setTimeout(() => aviso.classList.remove('is-visible'), 3600);
    }

    function toggleMenuNav() {
      const nav = document.getElementById('navTabs');
      const boton = document.getElementById('btnMenuNav');
      if (!nav || !boton) return;
      const abierto = nav.classList.toggle('abierto');
      boton.setAttribute('aria-expanded', String(abierto));
      boton.textContent = abierto ? '✕ Cerrar menú' : '☰ Menú de secciones';
    }

    function cerrarMenuNav() {
      const nav = document.getElementById('navTabs');
      const boton = document.getElementById('btnMenuNav');
      if (!nav || !boton) return;
      nav.classList.remove('abierto');
      boton.setAttribute('aria-expanded', 'false');
      boton.textContent = '☰ Menú de secciones';
    }

    function aplicarPerfilEnCabecera() {
      const avatar = document.getElementById('avatarPerfil');
      const nombre = document.getElementById('nombrePerfil');
      const fondo = document.getElementById('btnMiPerfil');
      if (avatar) avatar.textContent = perfilActual?.avatar || '🧑';
      if (nombre) nombre.textContent = perfilActual?.nombre || String(usuarioActual?.email || 'Vendedor').split('@')[0];
      if (avatar && perfilActual?.color) avatar.style.borderColor = perfilActual.color;
      if (fondo && perfilActual?.color) fondo.style.borderColor = perfilActual.color;
      const linea = document.getElementById('userLogged');
      if (linea) linea.textContent = `${usuarioActual?.email || ''}${esAdmin() ? ' (ADMIN)' : ''}`;
    }

    async function cargarPerfil() {
      perfilActual = null;
      if (!usuarioActual) return;
      const email = String(usuarioActual.email).toLowerCase();
      try {
        let { data, error } = await client.from('perfiles_vendedor')
          .select('email,nombre,telefono,avatar,color,biografia').eq('email', email).maybeSingle();
        if (error) throw error;
        if (!data) {
          const respuesta = await client.from('perfiles_vendedor').upsert({
            email, nombre: email.split('@')[0], telefono: '', avatar: '🧑', color: '#c99036', biografia: ''
          }, { onConflict: 'email' }).select('email,nombre,telefono,avatar,color,biografia').maybeSingle();
          data = respuesta.data;
        }
        perfilActual = data || { email, nombre: email.split('@')[0], avatar: '🧑', color: '#c99036' };
      } catch (_) {
        perfilActual = { email, nombre: email.split('@')[0], avatar: '🧑', color: '#c99036' };
      }
      aplicarPerfilEnCabecera();
    }

    function elegirAvatar(emoji, boton) {
      document.getElementById('perfilAvatar').value = emoji;
      document.querySelectorAll('#perfilAvatares button').forEach(b => b.classList.toggle('activo', b === boton));
    }

    function elegirColor(color, boton) {
      document.getElementById('perfilColor').value = color;
      document.querySelectorAll('#perfilColores button').forEach(b => b.classList.toggle('activo', b === boton));
    }

    function abrirModalPerfil(email = null) {
      const esAdminEditando = !!email && email !== String(usuarioActual?.email).toLowerCase();
      if (esAdminEditando && !esAdmin()) return alert('Solo un administrador puede editar el perfil de otro usuario.');
      perfilEditandoEmail = esAdminEditando ? email : null;
      const perfil = esAdminEditando
        ? (perfilesCache.find(p => p.email === email) || { nombre: email.split('@')[0], avatar: '🧑', color: '#c99036', telefono: '', biografia: '' })
        : (perfilActual || { nombre: String(usuarioActual?.email || '').split('@')[0], avatar: '🧑', color: '#c99036', telefono: '', biografia: '' });
      document.getElementById('perfilTitulo').textContent = esAdminEditando ? `✏️ Perfil de ${email}` : '✏️ Mi perfil de vendedor';
      document.getElementById('perfilEmail').value = esAdminEditando ? email : String(usuarioActual?.email || '').toLowerCase();
      document.getElementById('perfilNombre').value = perfil.nombre || '';
      document.getElementById('perfilTelefono').value = perfil.telefono || '';
      document.getElementById('perfilBiografia').value = perfil.biografia || '';
      document.getElementById('perfilAvatar').value = perfil.avatar || '🧑';
      document.getElementById('perfilColor').value = perfil.color || '#c99036';
      elegirAvatar(perfil.avatar || '🧑', document.querySelector(`#perfilAvatares [data-avatar="${perfil.avatar || '🧑'}"]`));
      elegirColor(perfil.color || '#c99036', document.querySelector(`#perfilColores [data-color="${perfil.color || '#c99036'}"]`));
      document.getElementById('modalPerfil').classList.remove('hidden');
    }

    function cerrarModalPerfil() {
      document.getElementById('modalPerfil').classList.add('hidden');
      perfilEditandoEmail = null;
    }

    async function guardarPerfil() {
      const email = String(document.getElementById('perfilEmail').value || '').trim().toLowerCase();
      if (!email) return mostrarAviso('Falta el correo del perfil.', 'error');
      const datos = {
        email,
        nombre: String(document.getElementById('perfilNombre').value || '').trim() || email.split('@')[0],
        telefono: String(document.getElementById('perfilTelefono').value || '').trim(),
        avatar: document.getElementById('perfilAvatar').value || '🧑',
        color: document.getElementById('perfilColor').value || '#c99036',
        biografia: String(document.getElementById('perfilBiografia').value || '').trim(),
        actualizado_en: new Date().toISOString()
      };
      const boton = document.getElementById('btnGuardarPerfil');
      boton.disabled = true;
      try {
        const { error } = await client.from('perfiles_vendedor').upsert(datos, { onConflict: 'email' });
        if (error) throw error;
        if (email === String(usuarioActual.email).toLowerCase()) {
          perfilActual = datos;
          aplicarPerfilEnCabecera();
        }
        cerrarModalPerfil();
        mostrarAviso('Perfil guardado.', 'success');
        if (esAdmin()) await cargarUsuariosAdmin();
      } catch (error) {
        mostrarAviso('No se pudo guardar el perfil: ' + (error.message || error), 'error');
      } finally { boton.disabled = false; }
    }

    function editarPerfilUsuario(email) { abrirModalPerfil(email); }

    async function cargarUsuariosAdmin() {
      if (!esAdmin()) return;
      const contenedor = document.getElementById('listaUsuariosAdmin');
      if (!contenedor) return;
      const correos = new Map();
      (listaVentasCache || []).forEach(v => { if (v.vendedor_email) correos.set(v.vendedor_email.toLowerCase(), { email: v.vendedor_email.toLowerCase() }); });
      (listaAsistenciaCache || []).forEach(r => { if (r.vendedor_email) correos.set(r.vendedor_email.toLowerCase(), { email: r.vendedor_email.toLowerCase() }); });
      try {
        const { data, error } = await client.from('perfiles_vendedor')
          .select('email,nombre,telefono,avatar,color,biografia,actualizado_en').order('email');
        if (error) throw error;
        perfilesCache = data || [];
      } catch (_) { perfilesCache = []; }
      perfilesCache.forEach(perfil => correos.set(perfil.email.toLowerCase(), perfil));
      asignacionesCache.forEach(item => {
        const actual = correos.get(item.email.toLowerCase()) || { email: item.email.toLowerCase() };
        actual.ubicacion = item.ubicacion;
        correos.set(item.email.toLowerCase(), actual);
      });
      const usuarios = [...correos.values()].sort((a, b) => a.email.localeCompare(b.email));
      if (!usuarios.length) {
        contenedor.innerHTML = '<p class="empty-msg">Aún no hay usuarios registrados. Aparecerán cuando inicien sesión y se registren ventas o asistencia.</p>';
        return;
      }
      contenedor.innerHTML = usuarios.map(usuario => {
        const avatar = usuario.avatar || '🧑';
        const nombre = usuario.nombre || usuario.email.split('@')[0];
        const color = usuario.color || '#c99036';
        return `<article class="asis-usuario-row">
          <span class="asis-usuario-avatar" style="border-color:${escaparHTML(color)}">${escaparHTML(avatar)}</span>
          <div class="asis-usuario-datos">
            <strong>${escaparHTML(nombre)}</strong>
            <small>${escaparHTML(usuario.email)}${usuario.telefono ? ' · ' + escaparHTML(usuario.telefono) : ''}</small>
            ${usuario.biografia ? `<span>${escaparHTML(usuario.biografia)}</span>` : ''}
          </div>
          <span class="badge ${usuario.ubicacion ? 'badge-ok' : 'badge-low'}">${usuario.ubicacion ? escaparHTML(usuario.ubicacion) : 'Sin punto aún'}</span>
          <div class="asis-usuario-acciones">
            <button type="button" class="btn-sec" onclick="editarPerfilUsuario('${escaparHTML(usuario.email)}')">✏️ Perfil</button>
          </div>
        </article>`;
      }).join('');
    }

    // Punto de trabajo elegido por el propio trabajador para el día actual.
    // Se guarda por correo y fecha en el dispositivo y se publica (sin bloquear)
    // en vendedores_ubicacion para que administración vea dónde trabaja cada uno.
    function clavePuntoTrabajoHoy(email) {
      return `alpha:puntoTrabajoHoy:${String(email || '').toLowerCase()}:${fechaLocalClave()}`;
    }

    function claveUltimoPuntoTrabajo(email) {
      return `alpha:puntoTrabajoUltimo:${String(email || '').toLowerCase()}`;
    }

    function leerPuntoTrabajoHoy(email) {
      try {
        const guardado = localStorage.getItem(clavePuntoTrabajoHoy(email));
        return UBICACIONES_INVENTARIO.includes(guardado) ? guardado : null;
      } catch (_) { return null; }
    }

    function guardarPuntoTrabajoHoy(email, ubicacion) {
      try {
        localStorage.setItem(clavePuntoTrabajoHoy(email), ubicacion);
        localStorage.setItem(claveUltimoPuntoTrabajo(email), ubicacion);
      } catch (_) { /* El navegador puede bloquear el almacenamiento local. */ }
    }

    async function sincronizarPuntoTrabajoConNube(ubicacion) {
      if (!usuarioActual) return;
      const email = String(usuarioActual.email).toLowerCase();
      try {
        const { error } = await client.from('vendedores_ubicacion').upsert({
          email, ubicacion, actualizado_por: email, actualizado_en: new Date().toISOString()
        }, { onConflict: 'email' });
        if (error) console.warn('No se pudo publicar el punto de trabajo:', error.message || error);
      } catch (error) {
        console.warn('No se pudo publicar el punto de trabajo:', error?.message || error);
      }
    }

    async function cargarUbicacionAsignada() {
      ubicacionAsignada = null;
      if (!usuarioActual) { aplicarRestriccionUbicacion(); return; }
      const email = String(usuarioActual.email).toLowerCase();
      let punto = leerPuntoTrabajoHoy(email);
      if (!punto) {
        // Primer ingreso del día: se sugiere el último punto usado o el que quedó
        // registrado antes; el trabajador puede cambiarlo con un toque.
        try {
          const ultimo = localStorage.getItem(claveUltimoPuntoTrabajo(email));
          if (UBICACIONES_INVENTARIO.includes(ultimo)) punto = ultimo;
        } catch (_) { /* sin almacenamiento local */ }
        if (!punto) {
          try {
            const { data, error } = await client.from('vendedores_ubicacion')
              .select('ubicacion').eq('email', email).maybeSingle();
            if (!error && data && UBICACIONES_INVENTARIO.includes(data.ubicacion)) punto = data.ubicacion;
          } catch (_) { /* Si la tabla aún no existe, seguimos con el punto por defecto. */ }
        }
        if (!punto) punto = 'Tienda Local';
        guardarPuntoTrabajoHoy(email, punto);
        void sincronizarPuntoTrabajoConNube(punto);
      }
      ubicacionAsignada = punto;
      aplicarRestriccionUbicacion();
    }

    function renderizarSelectoresPuntoTrabajo() {
      const iconos = { 'Tienda Local': '🏬', 'Alpha Móvil 1': '🚐', 'Alpha Móvil 2': '🚐', 'Barbería': '💈' };
      const html = UBICACIONES_INVENTARIO.map(ubicacion => {
        const activo = ubicacion === ubicacionAsignada;
        return `<button type="button" class="punto-trabajo-chip${activo ? ' activo' : ''}" aria-pressed="${activo}" onclick="elegirMiPuntoTrabajo('${escaparHTML(ubicacion)}')">
          <span class="ico" aria-hidden="true">${iconos[ubicacion] || '📍'}</span>
          <span class="txt"><strong>${escaparHTML(ubicacion)}</strong><small>${activo ? 'Trabajando hoy aquí' : 'Trabajar aquí'}</small></span>
        </button>`;
      }).join('');
      ['selectorMiPuntoTrabajo', 'puntoTrabajoAsistencia'].forEach(id => {
        const contenedor = document.getElementById(id);
        if (contenedor) contenedor.innerHTML = html;
      });
    }

    function aplicarRestriccionUbicacion() {
      const campo = document.getElementById('vtaCanal');
      const aviso = document.getElementById('posUbicacionBloqueo');
      const resumen = document.getElementById('resumenInventarioVenta');
      if (ubicacionAsignada && campo) campo.value = ubicacionAsignada;
      if (resumen) resumen.classList.remove('hidden');
      if (aviso) {
        if (ubicacionAsignada) {
          aviso.textContent = `📍 Hoy trabajas en ${ubicacionAsignada}. Toca otra ubicación para cambiar tu punto de trabajo del día.`;
          aviso.classList.remove('hidden');
        } else {
          aviso.classList.add('hidden');
        }
      }
      renderizarSelectoresPuntoTrabajo();
    }

    function elegirMiPuntoTrabajo(ubicacion) {
      if (!usuarioActual || !UBICACIONES_INVENTARIO.includes(ubicacion)) return;
      const campo = document.getElementById('vtaCanal');
      if (ubicacion === ubicacionAsignada && campo?.value === ubicacion) return;
      if (!carritoCompatibleConCanal(ubicacion)) {
        return alert(`Para trabajar desde ${ubicacion}, primero retira del carrito los productos agregados desde la otra ubicación.`);
      }
      ubicacionAsignada = ubicacion;
      guardarPuntoTrabajoHoy(usuarioActual.email, ubicacion);
      if (campo) campo.value = ubicacion;
      grupoSeleccionadoVenta = null;
      aplicarRestriccionUbicacion();
      filtrarPerfumesVenta();
      void guardarBorradorVenta();
      mostrarAviso(`Listo: hoy trabajas en ${ubicacion}.`, 'success');
      void sincronizarPuntoTrabajoConNube(ubicacion);
    }

    async function cargarAsignaciones() {
      const panel = document.getElementById('panelAsignacion');
      if (!esAdmin()) { panel?.classList.add('hidden'); return; }
      if (!panel) return;
      panel.classList.remove('hidden');
      const lista = document.getElementById('listaAsignaciones');
      try {
        const { data, error } = await client.from('vendedores_ubicacion')
          .select('email,ubicacion,actualizado_en').order('email');
        if (error) throw error;
        asignacionesCache = data || [];
        renderizarAsignaciones();
        void cargarUsuariosAdmin();
      } catch (error) {
        asignacionesCache = [];
        if (lista) lista.innerHTML = '<p class="contactos-error">No se pudo cargar. Ejecuta el script SQL del punto de trabajo (panel/database/vendedores-ubicacion.sql).</p>';
      }
    }

    function renderizarAsignaciones() {
      const lista = document.getElementById('listaAsignaciones');
      if (!lista) return;
      if (!asignacionesCache.length) {
        lista.innerHTML = '<p class="empty-msg">Aún no hay puntos de trabajo elegidos. Cada trabajador elige el suyo al iniciar sesión en Vender o Asistencia.</p>';
        return;
      }
      lista.innerHTML = asignacionesCache.map(item => `
        <div class="asis-asignacion-row">
          <div><strong>${escaparHTML(item.email)}</strong><small>${item.actualizado_en ? 'Elegido: ' + new Date(item.actualizado_en).toLocaleString('es-PE') : ''}</small></div>
          <span class="badge badge-ok">${escaparHTML(item.ubicacion)}</span>
        </div>`).join('');
    }

    function mostrarTab(tab) {
      const secciones = ['venta', 'stock', 'solicitudes', 'cierre', 'historial', 'asistencia', 'contactos'];
      if (!secciones.includes(tab)) return;
      if (['cierre', 'historial', 'contactos'].includes(tab) && !esAdmin()) {
        alert('Esta sección solo está disponible para administradores.');
        return;
      }
      tabActual = tab;
      cerrarMenuNav();
      if (tab === 'historial') cargarHistorial();
      if (tab === 'stock' || tab === 'venta') {
        void Promise.resolve(cargarProductos()).then(aplicarRestriccionUbicacion);
      }
      if (tab === 'venta') cargarCajaDelDia();
      if (tab === 'solicitudes') cargarSolicitudes();
      secciones.forEach(t => {
        document.getElementById('tab-' + t).classList.toggle('hidden', t !== tab);
        const boton = document.querySelector('.nav-tabs [data-tab="' + t + '"]');
        if (boton) {
          if (t === tab) boton.setAttribute('aria-current', 'page');
          else boton.removeAttribute('aria-current');
        }
      });
      if (tab === 'asistencia') { cargarEstadoAsistencia(); cargarAsignaciones(); cargarUsuariosAdmin(); }
      if (tab === 'cierre') cargarCierreInventario();
      if (tab === 'contactos') {
        pedidosNuevosSinVer = 0;
        actualizarBadgePedidos();
        actualizarEstadoNotificaciones();
        cargarContactosMarketing();
      }
      // Al abrir el historial, el gráfico debe ser lo primero que se vea.
      if (tab === 'historial') window.scrollTo({ top: 0, behavior: 'smooth' });
    }
   

    async function cargarProductos() {
      const prods = await leerLista('productos', () => client.from('productos').select(PRODUCTOS_COLUMNAS).order('id', { ascending: false }));
      listaProductos = (prods || []).map(producto => ({ ...producto, ubicacion_stock: normalizarUbicacion(producto.ubicacion_stock) }));
      carritoVenta.forEach(item => {
        if (item.tipo === 'Decant') {
          item.costo_unitario = recalcularCostoDecant(item, listaProductos);
          item.costo_total = item.costo_unitario * (Number(item.cantidad) || 1);
        }
      });
      renderizarStock();
      actualizarOpcionesVenta();
      renderizarCarrito();
    }
    async function cargarTodo() {
      await cargarProductos();
      if (tabActual === 'venta') await cargarCajaDelDia();
      if (tabActual === 'historial') await cargarHistorial();
      if (tabActual === 'cierre') await cargarCierreInventario();
    }

    function fechaLocalISO(fecha = new Date()) {
      return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}-${String(fecha.getDate()).padStart(2, '0')}`;
    }

    function irCierreHoy() {
      document.getElementById('fechaCierreInventario').value = fechaLocalISO();
      void cargarCierreInventario();
    }

    function filtrarCierreProductos() {
      const texto = normalizarTexto(document.getElementById('cierreBuscador')?.value || '');
      document.querySelectorAll('#cierresInventarioPorUbicacion .cierre-perfume-row').forEach(fila => {
        fila.classList.toggle('hidden', !!texto && !normalizarTexto(fila.textContent).includes(texto));
      });
    }

    async function cargarCierreInventario() {
      const campoFecha = document.getElementById('fechaCierreInventario');
      if (!campoFecha || !usuarioActual) return;
      if (!campoFecha.value) campoFecha.value = fechaLocalISO();
      const revision = ++cierreRevision;
      const fecha = campoFecha.value;
      const data = await leerLista('cierre:' + fecha, () => client.from('cierres_inventario_ubicaciones').select(CIERRES_COLUMNAS).eq('fecha', fecha).order('ubicacion'));
      const error = null;
      if (revision !== cierreRevision || campoFecha.value !== fecha) return;
      if (error) {
        document.getElementById('estadoCierreInventario').innerText = 'Ejecuta database/cierres-inventario.sql para activar el cierre diario.';
        return;
      }
      cierresInventarioCache = data || [];
      const estadoCierre = document.getElementById('estadoCierreInventario');
      const guardados = cierresInventarioCache.length;
      estadoCierre.textContent = guardados
        ? `✅ ${guardados} de ${UBICACIONES_INVENTARIO.length} ubicaciones con cierre guardado${guardados === UBICACIONES_INVENTARIO.length ? '. ¡Cierre completo!' : '.'}`
        : '⏳ Aún no hay cierres guardados para este día. Cuenta cada ubicación y pulsa Guardar.';
      estadoCierre.classList.toggle('completo', guardados === UBICACIONES_INVENTARIO.length);
      await renderizarDetalleCierreInventario(fecha, cierresInventarioCache, revision);
    }

    async function renderizarDetalleCierreInventario(fecha, cierres = [], revision = cierreRevision) {
      const inicio = new Date(`${fecha}T00:00:00-05:00`);
      const fin = new Date(inicio.getTime() + 24 * 60 * 60 * 1000 - 1);
      const desde = inicio.toISOString();
      const hasta = fin.toISOString();
      const [respuestaProductos, respuestaVentas, respuestaMovimientos] = await Promise.all([
        lecturaParcial(leerLista('cierre-productos', () => client.from('productos').select('id,nombre,tipo,tamano,stock,ubicacion_stock,imagen_url').eq('tipo', 'Perfume Sellado').order('nombre').order('id'))),
        lecturaParcial(leerLista('cierre-ventas:' + fecha, () => client.from('ventas').select('id,fecha,ubicacion_venta,detalles').gte('fecha', desde).lte('fecha', hasta).order('id'))),
        lecturaParcial(leerLista('cierre-movimientos:' + fecha, () => client.from('inventario_movimientos').select(MOVIMIENTOS_COLUMNAS).gte('fecha', desde).lte('fecha', hasta).order('fecha').order('id')))
      ]);
      if (revision !== cierreRevision || document.getElementById('fechaCierreInventario').value !== fecha) return;
      const contStock = document.getElementById('cierresInventarioPorUbicacion');
      const contEventos = document.getElementById('eventosInventarioCierre');
      const eventos = [];
      const movimientosPorPerfume = new Map();
      const agregarMovimientoAlCierre = (mov, etiqueta, texto) => {
        const clave = `${normalizarTexto(mov.producto_nombre).trim()}|${normalizarTexto(mov.producto_tamano || '').trim()}`;
        const hora = new Date(mov.fecha).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
        const detalle = `${etiqueta} · ${hora} · ${texto}`;
        const lista = movimientosPorPerfume.get(clave) || [];
        lista.push(detalle);
        movimientosPorPerfume.set(clave, lista);
        eventos.push({ hora, texto: `${mov.producto_nombre}: ${detalle}` });
      };
      if (!respuestaMovimientos.error) (respuestaMovimientos.data || []).forEach(mov => {
        if (mov.tipo_movimiento === 'traslado' && mov.producto_tipo === 'Perfume Sellado') agregarMovimientoAlCierre(mov, 'Se movió', `${mov.ubicacion_origen || '?'} → ${mov.ubicacion_destino || '?'}`);
        if (mov.tipo_movimiento === 'apertura') agregarMovimientoAlCierre(mov, 'Abierto para decants', `desde ${mov.ubicacion_origen || '?'} · abierto en ${mov.ubicacion_destino || '?'}`);
      });
      if (respuestaProductos.error) contStock.innerHTML = '<p>No se pudo cargar el stock sellado.</p>';
      else {
        const productos = (respuestaProductos.data || []).map(producto => ({ ...producto, ubicacion_stock: normalizarUbicacion(producto.ubicacion_stock) }));
        contStock.innerHTML = UBICACIONES_INVENTARIO.map((ubicacion, index) => {
          const cierre = cierres.find(item => item.ubicacion === ubicacion);
          const guardado = Array.isArray(cierre?.inventario) ? cierre.inventario : [];
          const filasGuardadas = guardado.map(item => ({ ...productos.find(p => String(p.id) === String(item.id)), ...item }));
          const idsGuardados = new Set(guardado.map(item => String(item.id)));
          const filasActuales = productos.filter(p => (p.ubicacion_stock || 'Tienda Local') === ubicacion && !idsGuardados.has(String(p.id))).map(p => ({ ...p, cantidad: Number(p.stock) || 0 }));
          const filas = filasGuardadas.concat(filasActuales)
            .filter(p => Number(p.cantidad ?? p.stock) > 0)
            .sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es', { sensitivity: 'base' }) || String(a.tamano || '').localeCompare(String(b.tamano || ''), 'es', { numeric: true }));
          const itemsHtml = filas.length ? filas.map(p => {
            const clave = `${normalizarTexto(p.nombre).trim()}|${normalizarTexto(p.tamano || '').trim()}`;
            const actividad = movimientosPorPerfume.get(clave) || [];
            const estado = actividad.length ? actividad.map(texto => `<small class="cierre-perfume-actividad">${escaparHTML(texto)}</small>`).join('') : '';
            return `<div class="cierre-perfume-row"><img width="68" height="68" src="${escaparHTML(datos.thumbnail(p.imagen_url) || IMG_DEFAULT)}" alt="${escaparHTML(p.nombre || 'Perfume')}" loading="lazy" onerror="this.onerror=null;this.src='${IMG_DEFAULT}'"><div class="cierre-perfume-nombre"><strong>${escaparHTML(p.nombre || 'Perfume')}</strong><small>${escaparHTML(p.tamano || '')}</small>${estado}</div><label>Cantidad<input type="number" min="0" step="1" inputmode="numeric" data-cierre-producto="${escaparHTML(String(p.id))}" value="${Number(p.cantidad ?? p.stock) || 0}" aria-label="Cantidad de ${escaparHTML(p.nombre || 'perfume')} en ${escaparHTML(ubicacion)}"></label></div>`;
          }).join('') : '<p class="cierre-sin-stock">No hay perfumes sellados con stock en esta ubicación.</p>';
          const etiquetaEstado = cierre
            ? '<span class="cierre-pill guardado">✅ Guardado</span>'
            : '<span class="cierre-pill pendiente">⏳ Pendiente</span>';
          const fechaGuardado = cierre ? `Actualizado: ${new Date(cierre.actualizado_en).toLocaleString('es-PE')}` : 'Aún sin guardar';
          return `<section class="chart-container cierre-card">
            <div class="cierre-card-head">
              <h4>${['🏬','🚐','💈'][index]} Cierre de ${escaparHTML(ubicacion)}</h4>
              ${etiquetaEstado}
            </div>
            <p class="cierre-card-fecha">${escaparHTML(fechaGuardado)}</p>
            <div class="cierre-productos">${itemsHtml}</div>
            <label for="cierreNota-${index}">Observaciones de ${escaparHTML(ubicacion)}</label>
            <textarea id="cierreNota-${index}" rows="2" placeholder="Conteo y observaciones">${escaparHTML(cierre?.contenido || '')}</textarea>
            <button type="button" class="btn-add cierre-guardar" onclick="guardarCierreInventarioUbicacion('${ubicacion}',${index})">💾 Guardar cierre de ${escaparHTML(ubicacion)}</button>
          </section>`;
        }).join('');
      }
      if (!respuestaVentas.error) (respuestaVentas.data || []).forEach(venta => {
        (Array.isArray(venta.detalles) ? venta.detalles : []).filter(item => item.tipo === 'Perfume Sellado').forEach(item => {
          const ubicacion = item.ubicacion_stock || (venta.ubicacion_venta || '').split(' (')[0] || 'Tienda Local';
          eventos.push({ hora: new Date(venta.fecha).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' }), texto: `Venta: ${Number(item.cantidad) || 1} × ${item.nombre} (${item.tamano || ''}) · ${ubicacion}` });
        });
      });
      contEventos.innerHTML = `<h4>🧾 Actividad de perfumes sellados · ${fecha}</h4>${eventos.length ? `<ul>${eventos.map(ev => `<li><strong>${ev.hora}</strong> · ${escaparHTML(ev.texto)}</li>`).join('')}</ul>` : '<p>No hay ventas, traslados ni aperturas de perfumes sellados registrados para este día.</p>'}`;
      if (respuestaVentas.error || respuestaMovimientos.error) contEventos.innerHTML += '<small>Algunos eventos no se pudieron consultar; verifica los permisos de lectura en Supabase.</small>';
    }

    async function guardarCierreInventarioUbicacion(ubicacion, indice) {
      const fecha = document.getElementById('fechaCierreInventario').value;
      const panel = document.getElementById('cierresInventarioPorUbicacion').children[indice];
      const inventario = [...panel.querySelectorAll('[data-cierre-producto]')].map(input => ({
        id: input.dataset.cierreProducto,
        nombre: input.closest('.inventory-location-action')?.querySelector('strong')?.innerText || '',
        tamano: input.closest('.inventory-location-action')?.querySelector('small')?.innerText || '',
        imagen_url: input.closest('.inventory-location-action')?.querySelector('img')?.getAttribute('src') || '',
        cantidad: Number(input.value)
      }));
      if (!fecha) return alert('Selecciona la fecha del cierre.');
      if (inventario.some(item => !Number.isInteger(Number(item.cantidad)) || Number(item.cantidad) < 0)) return alert('Las cantidades deben ser números enteros iguales o mayores que cero.');
      const contenido = document.getElementById(`cierreNota-${indice}`).value.trim();
      const fila = { fecha, ubicacion, contenido, inventario, actualizado_por: usuarioActual.email, actualizado_en: new Date().toISOString() };
      const { data, error } = await client.from('cierres_inventario_ubicaciones').upsert(fila, { onConflict: 'fecha,ubicacion' }).select(CIERRES_COLUMNAS).single();
      if (error) return alert('No se pudo guardar el cierre. Ejecuta database/cierres-inventario.sql actualizado. ' + error.message);
      cierresInventarioCache = [data, ...cierresInventarioCache.filter(item => !(item.fecha === fecha && item.ubicacion === ubicacion))];
      document.getElementById('estadoCierreInventario').innerText = `Cierre de ${ubicacion} guardado por ${usuarioActual.email} el ${new Date(data.actualizado_en).toLocaleString('es-PE')}.`;
    }

    function toggleCamposStock() {
      const stkTipoVal = document.getElementById('stkTipo').value;
      const esVacio = stkTipoVal === 'Decant Vacío';
      const esPerfume = ['Perfume Sellado', 'Perfume para Decant'].includes(stkTipoVal);
      
      document.getElementById('grpTamanoVacios').classList.toggle('hidden', !esVacio);
      document.getElementById('grpTamanoBotella').classList.toggle('hidden', esVacio);
      document.getElementById('grpAudioPerfume').classList.toggle('hidden', esVacio);
      document.getElementById('grpPreciosDecant').classList.toggle('hidden', stkTipoVal !== 'Perfume Sellado');

      const infoUbicacion = document.getElementById('infoUbicacionStock');
      if (infoUbicacion) {
        infoUbicacion.innerHTML = esVacio
          ? '♻️ Envases compartidos <span>Los envases vacíos no se asignan a una ubicación; se usan en cualquier punto de venta.</span>'
          : '🏬 Tienda Local <span>Todo producto nuevo entra aquí automáticamente. Al guardar podrás abastecer los carros.</span>';
      }
      
      document.getElementById('lblPrecioStock').innerText = esVacio ? 'Costo Total del Lote (S/)' : 'Costo Comprado (S/)';
      document.getElementById('lblCantidadStock').innerText = esVacio ? 'Cantidad de envases en el Lote' : 'Cantidad inicial de frascos';
    }

    function normalizarTexto(texto) {
      return String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    }

    function filtrarInventario() {
      renderizarStock();
    }

    function cambiarVistaInventario(modo, boton) {
      if (modo !== 'lista' && modo !== 'tarjetas') return;
      vistaInventarioActual = modo;
      try { localStorage.setItem('alpha-inventario-vista', modo); } catch (_) { /* Solo esta sesión. */ }
      document.getElementById('gridInventario')?.classList.toggle('vista-lista', modo === 'lista');
      ['btnVistaTarjetas', 'btnVistaLista'].forEach(id => {
        const botonVista = document.getElementById(id);
        if (botonVista) botonVista.classList.toggle('active', botonVista === boton);
      });
    }

    function aplicarVistaInventarioGuardada() {
      let modo = 'tarjetas';
      try { modo = localStorage.getItem('alpha-inventario-vista') || 'tarjetas'; } catch (_) { /* Solo esta sesión. */ }
      cambiarVistaInventario(modo, document.getElementById(modo === 'lista' ? 'btnVistaLista' : 'btnVistaTarjetas'));
    }

    function filtrarCategoriaChip(cat, btnEl) {
      categoriaFiltroActual = cat;
      if (btnEl) {
        btnEl.classList.add('active');
        btnEl.setAttribute('aria-pressed', 'true');
      }
      renderizarStock();
    }

    function alternarFiltroCategoria(cat) {
      filtrarCategoriaChip(categoriaFiltroActual === cat ? 'TODOS' : cat);
    }

    function filtrarUbicacionChip(ubicacion) {
      ubicacionFiltroActual = ubicacion || null;
      renderizarStock();
    }

    function alternarSoloConStock() {
      soloConStockInventario = !soloConStockInventario;
      renderizarStock();
    }

    function cerrarModalInventario() {
      document.getElementById('modalDetalleInventario').classList.add('hidden');
      document.getElementById('contenidoDetalleInventario').replaceChildren();
    }

    function abrirModalCrearProducto() {
      if (!esAdmin()) return alert('Acceso denegado: Solo los administradores pueden crear productos.');
      const modal = document.getElementById('secCrearProducto');
      modal.classList.remove('hidden');
      document.body.style.overflow = 'hidden';
      toggleCamposStock();
      document.getElementById('stkTipo').focus();
    }

    function cerrarModalCrearProducto() {
      document.getElementById('secCrearProducto').classList.add('hidden');
      document.body.style.overflow = '';
    }

    async function registrarMovimientoInventario(movimiento) {
      const { error } = await client.from('inventario_movimientos').insert([{
        ...movimiento,
        registrado_por: usuarioActual?.email || null
      }]);
      if (error) {
        console.error('No se pudo guardar el movimiento de inventario:', error);
        return error;
      }
      return null;
    }

    function eliminarProductoPorId(id) {
      const producto = listaProductos.find(item => Number(item.id) === Number(id));
      if (producto) eliminarProducto(producto.id, producto.nombre);
    }

    function marcarComoVacioPorId(id, stockActual) {
      const producto = listaProductos.find(item => Number(item.id) === Number(id));
      if (producto) marcarComoVacio(producto.id, producto.nombre, stockActual);
    }

    function abrirModalInventario(tipo, referencia) {
      const esGrupo = tipo === 'grupo';
      const grupo = esGrupo ? gruposAbiertosInventario[referencia] : null;
      const producto = esGrupo ? grupo : listaProductos.find(item => Number(item.id) === Number(referencia));
      if (!producto) return;

      const admin = esAdmin();
      const imagen = producto.imagen_url || IMG_DEFAULT;
      const abierto = Boolean(producto.esGrupoAbierto);
      const esEnvase = producto.tipo === 'Decant Vacío';
      const esLiquido = abierto;
      const estado = estadoInventario(producto);
      const ubicacionBase = producto.ubicacion_stock || 'Tienda Local';
      const porUbicacion = esGrupo
        ? producto.porUbicacion
        : Object.fromEntries(UBICACIONES_INVENTARIO.map(u => [u, {
            stock: ubicacionBase === u ? Number(producto.stock) || 0 : 0,
            ml: 0,
            filas: ubicacionBase === u ? [producto] : []
          }]));
      const unidades = UBICACIONES_INVENTARIO.flatMap(u => porUbicacion[u].filas);
      const filaReferencia = unidades[0];
      const pvp = Number(producto.precio_sugerido || 0);
      const totalUnidades = Math.max(0, Number(producto.stock) || 0);
      const totalMl = Math.max(0, Number(producto.ml) || 0);
      contextoEtiquetaActual = { producto, esGrupo, referencia, filaReferencia, esEnvase, esLiquido, totalUnidades, totalMl };
      const nombreNormalizado = normalizarTexto(producto.nombre);
      const destinosCodigo = listaProductos.filter(p =>
        normalizarTexto(p.nombre) === nombreNormalizado
        && ['Perfume Sellado', 'Perfume para Decant'].includes(p.tipo)
        && ((Number(p.stock) || 0) > 0 || mlVentaDisponible(p) > 0)
      );
      const opcionesCodigo = destinosCodigo.map(p => {
        const variante = p.tipo === 'Perfume Sellado' ? 'Sellado' : 'Abierto';
        const cantidad = p.tipo === 'Perfume Sellado' ? `${p.stock} uds` : `${Math.round(mlVentaDisponible(p))} ml`;
        return `<option value="${p.id}"${filaReferencia && p.id === filaReferencia.id ? ' selected' : ''}>${escaparHTML(p.nombre)} · ${variante} · ${escaparHTML(p.ubicacion_stock || 'Tienda Local')} · ${cantidad}</option>`;
      }).join('');
      const tamano = producto.tamano || '100ml';
      const etiquetaTipo = esEnvase ? 'Envase vacío' : abierto ? 'Abierto para decants' : 'Perfume sellado';
      const resumenTotal = esLiquido
        ? `${totalUnidades} ${totalUnidades === 1 ? 'frasco abierto' : 'frascos abiertos'} · ${Math.round(totalMl)} ml`
        : `${totalUnidades} ${esEnvase ? (totalUnidades === 1 ? 'envase' : 'envases') : (totalUnidades === 1 ? 'unidad' : 'unidades')}`;

      // Cada fila es un lote real de la base de datos: las acciones usan fila.id,
      // nunca un id inventado por el grupo (eso rompía las acciones de los abiertos).
      const filaHtml = fila => {
        const stockFila = Math.max(0, Number(fila.stock) || 0);
        if (esLiquido) {
          const capacidad = Math.max(1, parseInt(fila.tamano) || 100);
          const maxMl = capacidad * Math.max(1, stockFila);
          const ml = Math.max(0, Number(fila.ml_restantes ?? (stockFila * capacidad)) || 0);
          const mlExacto = Math.round(ml * 10) / 10;
          return `
            <div class="inventory-lot">
              <div class="inventory-lot-head">
                <strong>${stockFila} ${stockFila === 1 ? 'frasco abierto' : 'frascos abiertos'}</strong>
                <span>${mlExacto} ml restantes</span>
              </div>
              <div class="inventory-measure">
                <label for="mlReal-${fila.id}">${admin ? 'Contenido real medido' : 'Contenido real medido · requiere aprobación'}</label>
                <div class="inventory-measure-row">
                  <input type="number" id="mlReal-${fila.id}" min="0" max="${maxMl}" step="1" value="${mlExacto}" inputmode="decimal" aria-describedby="mlAyuda-${fila.id}">
                  <span class="inventory-measure-unit">ml</span>
                  <button type="button" class="btn-add" onclick="ajustarMlFrascoAbierto(${fila.id}, 'mlReal-${fila.id}')">${admin ? '✅ Guardar medición' : '📨 Solicitar aprobación'}</button>
                </div>
                <div class="inventory-measure-presets" role="group" aria-label="Medición rápida de ${escaparHTML(producto.nombre)}">
                  <button type="button" onclick="ponerMlMedicion('mlReal-${fila.id}', 0)">Vacío</button>
                  <button type="button" onclick="ponerMlMedicion('mlReal-${fila.id}', ${Math.round(maxMl * 0.25)})">¼</button>
                  <button type="button" onclick="ponerMlMedicion('mlReal-${fila.id}', ${Math.round(maxMl * 0.5)})">½</button>
                  <button type="button" onclick="ponerMlMedicion('mlReal-${fila.id}', ${Math.round(maxMl * 0.75)})">¾</button>
                  <button type="button" onclick="ponerMlMedicion('mlReal-${fila.id}', ${maxMl})">Lleno</button>
                </div>
                <p class="inventory-measure-help" id="mlAyuda-${fila.id}">${stockFila > 1 ? `Esta fila agrupa ${stockFila} frascos: escribe el total de ml de todos.` : `Máximo ${maxMl} ml. Ajusta al contenido que ves antes de vender decants.`}</p>
              </div>
              ${admin ? `<div class="inventory-lot-actions">
                <button type="button" class="btn-add" onclick="agregarFrascoAbierto(${fila.id})">➕ Añadir 1 frasco</button>
                <button type="button" class="btn-sec" onclick="editarProducto(${fila.id})">✏️ Editar</button>
                <button type="button" class="btn-sec" onclick="editarAudioProducto(${fila.id})">🎵 ${fila.audio_url ? 'Cambiar audio' : 'Audio'}</button>
                ${stockFila > 0 ? `<button type="button" class="btn-empty" onclick="marcarComoVacioPorId(${fila.id}, ${stockFila})">🚫 Marcar 1 menos</button>` : ''}
                <button type="button" class="btn-del" onclick="eliminarProductoPorId(${fila.id})">🗑️ Eliminar esta fila</button>
              </div>` : ''}
            </div>`;
        }
        if (esEnvase) {
          return `
            <div class="inventory-lot">
              <div class="inventory-lot-head">
                <strong>${stockFila} ${stockFila === 1 ? 'envase' : 'envases'}</strong>
                ${admin ? `<span>Costo S/ ${Number(fila.precio || 0).toFixed(2)}</span>` : ''}
              </div>
              ${admin ? `<div class="inventory-lot-actions">
                <button type="button" class="btn-add" onclick="sumarStockOLote(${fila.id})">➕ Añadir lote de envases</button>
                <button type="button" class="btn-sec" onclick="editarProducto(${fila.id})">✏️ Editar</button>
                ${stockFila > 0 ? `<button type="button" class="btn-empty" onclick="marcarComoVacioPorId(${fila.id}, ${stockFila})">🚫 Marcar 1 menos</button>` : ''}
                <button type="button" class="btn-del" onclick="eliminarProductoPorId(${fila.id})">🗑️ Eliminar producto</button>
              </div>` : ''}
            </div>`;
        }
        return `
          <div class="inventory-lot">
            <div class="inventory-lot-head">
              <strong>${stockFila} ${stockFila === 1 ? 'frasco sellado' : 'frascos sellados'}</strong>
              ${admin ? `<span>Costo S/ ${Number(fila.precio || 0).toFixed(2)}</span>` : ''}
            </div>
            ${admin ? `
              <p class="inventory-average-help">Registra la compra: las botellas entran a <strong>Tienda Local</strong> y el costo promedio se actualizará allí. Luego podrás abastecer los carros.</p>
              <div class="inventory-purchase-fields">
                <div><label for="modalAñadir-${fila.id}">Botellas compradas</label><input type="number" id="modalAñadir-${fila.id}" min="1" step="1" value="1" inputmode="numeric" required></div>
                <div><label for="modalCosto-${fila.id}">Costo por botella (S/)</label><input type="number" id="modalCosto-${fila.id}" min="0" step="0.01" value="${Number(fila.precio || 0).toFixed(2)}" inputmode="decimal" required></div>
              </div>
              <button type="button" class="btn-add" onclick="agregarCantidadPerfumeSellado(${fila.id}, 'modalAñadir-${fila.id}', 'modalCosto-${fila.id}')">＋ Registrar compra</button>
              <div class="inventory-lot-actions">
                <button type="button" class="btn-sec" onclick="editarProducto(${fila.id})">✏️ Editar este lote</button>
                <button type="button" class="btn-sec" onclick="editarAudioProducto(${fila.id})">🎵 ${fila.audio_url ? 'Cambiar audio' : 'Audio'}</button>
                ${stockFila > 0 ? `<button type="button" class="btn-open" onclick="abrirPerfumeSellado(${fila.id})">🍾 Abrir 1 para decant</button>` : ''}
                <button type="button" class="btn-del" onclick="eliminarProductoPorId(${fila.id})">🗑️ Eliminar este lote</button>
              </div>` : ''}
          </div>`;
      };

      const bloquesUbicacion = UBICACIONES_INVENTARIO.map(u => {
        const datos = porUbicacion[u];
        if (!datos || !datos.filas.length) return '';
        const resumen = esLiquido
          ? `${Math.round(Math.max(0, Number(datos.ml) || 0))} ml`
          : `${Math.max(0, Number(datos.stock) || 0)} ${esEnvase ? 'envases' : (Number(datos.stock) === 1 ? 'frasco' : 'frascos')}`;
        return `<section class="inventory-location-action inventory-modal-block">
          <header class="inventory-modal-block-head">
            <h4><span aria-hidden="true">${ICONOS_UBICACION[u]}</span> ${u}</h4>
            <span>${resumen}</span>
          </header>
          ${datos.filas.map(filaHtml).join('')}
        </section>`;
      }).join('');

      const hayStockLocalSellado = producto.tipo === 'Perfume Sellado' && listaProductos.some(p =>
        p.tipo === 'Perfume Sellado'
        && normalizarTexto(p.nombre) === nombreNormalizado
        && (p.tamano || '100ml') === (producto.tamano || '100ml')
        && (p.ubicacion_stock || 'Tienda Local') === 'Tienda Local'
        && (Number(p.stock) || 0) > 0);

      const accionesFragancia = [
        admin && !esEnvase && filaReferencia ? `<button type="button" class="btn-sec" onclick="abrirModalImagenProducto(${filaReferencia.id})">🖼️ Cambiar imagen</button>` : '',
        admin && hayStockLocalSellado ? `<button type="button" class="btn-add" onclick="abastecerCarrosDesdeDetalle()">🚚 Abastecer carros</button>` : '',
        admin && producto.tipo === 'Perfume Sellado' && filaReferencia ? `<button type="button" class="btn-sec" onclick="editarPreciosDecant(${filaReferencia.id})">💰 Precios de decants</button>` : '',
        admin && esGrupo && totalUnidades > 0 ? `<button type="button" class="btn-sec" onclick="cerrarModalInventario();moverPerfumeAbierto(${referencia})">↔️ Cambiar de ubicación</button>` : '',
        admin && abierto ? `<button type="button" class="btn-del" onclick="eliminarUnPerfumeAbierto(${referencia})">🗑️ Eliminar 1 frasco abierto</button>` : ''
      ].filter(Boolean).join('');

      const contenido = document.getElementById('contenidoDetalleInventario');
      contenido.innerHTML = `
        <div class="inventory-modal-head">
          <span class="inventory-modal-media">
            <img src="${escaparHTML(imagen)}" alt="${escaparHTML(producto.nombre)}" onerror="this.onerror=null;this.src='${IMG_DEFAULT}'">
            ${estado.clave === 'ok' ? '' : `<span class="invc-badge ${estado.clave}">${estado.texto}</span>`}
          </span>
          <div class="inventory-modal-title">
            <p class="traslado-etiqueta">GESTIÓN DE INVENTARIO</p>
            <h3 id="detalleInventarioTitulo">${escaparHTML(producto.nombre)}</h3>
            <p class="inventory-modal-sub">${etiquetaTipo} · ${escaparHTML(tamano)}</p>
            <div class="inventory-modal-meta">
              <span class="inventory-modal-pvp">${pvp > 0 ? `PVP S/ ${pvp.toFixed(2)}` : 'Sin PVP'}</span>
              <span class="inventory-modal-total">${resumenTotal}</span>
            </div>
            ${estado.clave === 'bajo' ? `<p class="inventory-modal-alerta aviso">⚠️ Queda poco stock${esLiquido ? ` (${Math.round(estado.restante)} ml)` : ` (${estado.restante} ${estado.restante === 1 ? 'unidad' : 'unidades'})`}. Conviene reponer.</p>` : ''}
            ${estado.clave === 'agotado' ? '<p class="inventory-modal-alerta peligro">⛔ Sin stock disponible. Registra una compra para reponer.</p>' : ''}
          </div>
        </div>

        <div class="inventory-modal-counts">
          ${UBICACIONES_INVENTARIO.map(u => {
            const valor = esLiquido
              ? Math.round(Math.max(0, Number(porUbicacion[u].ml) || 0))
              : Math.max(0, Number(porUbicacion[u].stock) || 0);
            return `<div class="${valor > 0 ? 'con-stock' : ''}"><span>${ICONOS_UBICACION[u]} ${NOMBRES_CORTOS_UBICACION[u]}</span><strong>${valor}${esLiquido ? ' ml' : ''}</strong></div>`;
          }).join('')}
          <div class="total"><span>Total</span><strong>${esLiquido ? `${Math.round(totalMl)} ml` : totalUnidades}</strong></div>
        </div>

        ${producto.tipo === 'Perfume Sellado' ? `<div class="sellado-precios"><strong>PVP del frasco: S/ ${pvp.toFixed(2)}</strong><span>Decants 3 ml: S/ ${Number(producto.precio_decant_3ml || 0).toFixed(2)} · 5 ml: S/ ${Number(producto.precio_decant_5ml || 0).toFixed(2)}</span><span>10 ml: S/ ${Number(producto.precio_decant_10ml || 0).toFixed(2)} · 30 ml: S/ ${Number(producto.precio_decant_30ml || 0).toFixed(2)}</span></div>` : ''}

        ${accionesFragancia ? `<div class="inventory-modal-toolbar">${accionesFragancia}</div>` : ''}

        ${esEnvase ? '' : `<div class="inventory-barcode-box">
          <label for="codigoDestino">¿Para qué será el código?</label>
          <select id="codigoDestino">${opcionesCodigo || `<option value="${filaReferencia ? filaReferencia.id : ''}">Sin destino disponible</option>`}</select>
          <label for="formatoCodigo">Formato de la etiqueta</label>
          <select id="formatoCodigo">
            <option value="qr" selected>Solo QR grande (recomendado para cámara)</option>
            <option value="ambos">QR + código de barras</option>
            <option value="code128">Solo código de barras</option>
          </select>
          <label for="cantidadEtiquetasCodigo">Cantidad de etiquetas</label>
          <div>
            <input type="number" id="cantidadEtiquetasCodigo" min="1" max="50" value="1" inputmode="numeric" aria-label="Cantidad de etiquetas">
            <button type="button" class="btn-sec p15-imprimir-codigo" onclick="imprimirCodigoInventario()">🏷️ Imprimir código</button>
          </div>
          <small>El QR se lee más rápido con la cámara del celular; el Code128 sirve para lectores de barras. Elige sellado o abierto y su ubicación. El resto de datos aparecen al escanear.</small>
        </div>`}

        ${bloquesUbicacion || '<p class="empty-msg">Este perfume no tiene filas de stock registradas.</p>'}

        ${admin ? '' : '<p class="inventory-readonly">Puedes proponer una medición de ml. Un administrador la revisará en “Solicitudes” antes de aplicarla.</p>'}

        <button type="button" class="btn-sec inventory-modal-cerrar" onclick="cerrarModalInventario()">Cerrar</button>
      `;
      document.getElementById('modalDetalleInventario').classList.remove('hidden');
    }

    function agruparProductosInventario(productos) {
      const gruposAbiertos = new Map();
      return productos.reduce((resultado, producto) => {
        if (!['Perfume para Decant', 'Perfume Sellado'].includes(producto.tipo)) {
          resultado.push(producto);
          return resultado;
        }
        const nombreCanonico = normalizarTexto(producto.nombre).replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/[^a-z0-9]/g, '');
        const capacidadCanonica = parseInt(String(producto.tamano || '').replace(/[^0-9]/g, ''), 10) || 100;
        const clave = `${producto.tipo}|${nombreCanonico}|${capacidadCanonica}`;
        let grupo = gruposAbiertos.get(clave);
        if (!grupo) {
          grupo = {
            clave,
            esGrupoAbierto: producto.tipo === 'Perfume para Decant',
            tipo: producto.tipo,
            nombre: producto.nombre,
            tamano: producto.tamano || '100ml',
            imagen_url: producto.imagen_url,
            precio_sugerido: producto.precio_sugerido,
            precio_decant_3ml: producto.precio_decant_3ml,
            precio_decant_5ml: producto.precio_decant_5ml,
            precio_decant_10ml: producto.precio_decant_10ml,
            precio_decant_30ml: producto.precio_decant_30ml,
            porUbicacion: Object.fromEntries(UBICACIONES_INVENTARIO.map(ubicacion => [ubicacion, { stock: 0, ml: 0, filas: [] }])),
            stock: 0,
            ml: 0
          };
          gruposAbiertos.set(clave, grupo);
          resultado.push(grupo);
        }
        const ubicacion = UBICACIONES_INVENTARIO.includes(normalizarUbicacion(producto.ubicacion_stock)) ? normalizarUbicacion(producto.ubicacion_stock) : 'Tienda Local';
        const cantidadBotellas = Math.max(0, Number(producto.stock) || 0);
        const ml = Number(producto.ml_restantes ?? (cantidadBotellas * (parseInt(producto.tamano) || 100)));
        grupo.porUbicacion[ubicacion].stock += cantidadBotellas;
        grupo.porUbicacion[ubicacion].ml += Math.max(0, ml);
        grupo.porUbicacion[ubicacion].filas.push(producto);
        grupo.stock += cantidadBotellas;
        grupo.ml += Math.max(0, ml);
        return resultado;
      }, []);
    }

    // Umbrales de reposición: avisan antes de quedarse sin stock vendible.
    // Un sellado con 2 o menos unidades, un frasco abierto con menos de 25 ml
    // y una caja de envases con 5 o menos ya no alcanzan para la jornada.
    const UMBRAL_BAJO_SELLADO = 2;
    const UMBRAL_BAJO_ENVASE = 5;
    const UMBRAL_BAJO_ML = 25;
    const ICONOS_UBICACION = { 'Tienda Local': '🏠', 'Alpha Móvil 1': '🚐', 'Alpha Móvil 2': '🚐', 'Barbería': '💈' };
    const NOMBRES_CORTOS_UBICACION = { 'Tienda Local': 'Local', 'Alpha Móvil 1': 'Móvil 1', 'Alpha Móvil 2': 'Móvil 2', 'Barbería': 'Barbería' };

    function esLiquidoInventario(p) {
      return p.esGrupoAbierto || p.tipo === 'Perfume para Decant';
    }

    function stockEnUbicacionInventario(p, ubicacion) {
      if (p.porUbicacion) {
        const datosUbicacion = p.porUbicacion[ubicacion];
        if (!datosUbicacion) return 0;
        return esLiquidoInventario(p) ? Number(datosUbicacion.ml) || 0 : Number(datosUbicacion.stock) || 0;
      }
      return (p.ubicacion_stock || 'Tienda Local') === ubicacion ? Number(p.stock) || 0 : 0;
    }

    function estadoInventario(p) {
      if (esLiquidoInventario(p)) {
        const ml = Math.max(0, Number(p.ml) || 0);
        if (ml <= 0) return { clave: 'agotado', texto: 'Agotado', restante: 0 };
        if (ml < UMBRAL_BAJO_ML) return { clave: 'bajo', texto: 'Por agotarse', restante: ml };
        return { clave: 'ok', texto: 'Disponible', restante: ml };
      }
      const stock = Math.max(0, Number(p.stock) || 0);
      const umbral = p.tipo === 'Decant Vacío' ? UMBRAL_BAJO_ENVASE : UMBRAL_BAJO_SELLADO;
      if (stock <= 0) return { clave: 'agotado', texto: 'Agotado', restante: 0 };
      if (stock <= umbral) return { clave: 'bajo', texto: 'Por agotarse', restante: stock };
      return { clave: 'ok', texto: 'Disponible', restante: stock };
    }

    function detalleUbicacionesInventario(p) {
      const esLiquido = esLiquidoInventario(p);
      const partes = UBICACIONES_INVENTARIO
        .map(u => ({ u, valor: stockEnUbicacionInventario(p, u) }))
        .filter(({ valor }) => valor > 0)
        .map(({ u, valor }) => `${ICONOS_UBICACION[u]} ${NOMBRES_CORTOS_UBICACION[u]} ${esLiquido ? `${Math.round(valor)} ml` : valor}`);
      return partes.length ? partes.join(' · ') : 'Sin stock';
    }

    function renderizarAlertasInventario(productosAgrupados) {
      const contenedor = document.getElementById('alertasInventario');
      if (!contenedor) return;
      alertasInventarioActuales = [];
      const conEstado = productosAgrupados.map(p => ({ p, estado: estadoInventario(p) }));
      const agotados = conEstado.filter(({ estado }) => estado.clave === 'agotado');
      const bajos = conEstado.filter(({ estado }) => estado.clave === 'bajo')
        .sort((a, b) => a.estado.restante - b.estado.restante);

      if (!agotados.length && !bajos.length) {
        contenedor.innerHTML = '<p class="inv-alerta-ok">✅ Todo el stock está en orden: no hay perfumes agotados ni por agotarse.</p>';
        return;
      }

      const bloque = (lista, clase, filtro, icono, titulo) => {
        if (!lista.length) return '';
        const visibles = lista.slice(0, 3);
        const base = alertasInventarioActuales.length;
        visibles.forEach(({ p }) => alertasInventarioActuales.push(p));
        const resto = lista.length - visibles.length;
        const items = visibles.map(({ p, estado }, i) => `
          <button type="button" class="inv-alerta-item" onclick="abrirAlertaInventario(${base + i})" title="Abrir gestión de ${escaparHTML(p.nombre)}">
            <span class="inv-alerta-nombre">${escaparHTML(p.nombre)}${p.tamano ? ` <small>${escaparHTML(p.tamano)}</small>` : ''}</span>
            <span class="inv-alerta-detalle">${detalleUbicacionesInventario(p)}${clase === 'aviso' ? ` · quedan ${esLiquidoInventario(p) ? `${Math.round(estado.restante)} ml` : estado.restante}` : ''}</span>
          </button>`).join('');
        return `<div class="inv-alerta-bloque ${clase}">
          <button type="button" class="inv-alerta-cab" onclick="filtrarCategoriaChip('${filtro}')" title="Ver la lista completa">
            <span aria-hidden="true">${icono}</span><strong>${titulo}</strong><b>${lista.length}</b>
            <small>${resto > 0 ? `+${resto} más ›` : 'ver ›'}</small>
          </button>
          <div class="inv-alerta-lista">${items}</div>
        </div>`;
      };

      contenedor.innerHTML = bloque(agotados, 'peligro', 'AGOTADO', '⛔', 'Agotados')
        + bloque(bajos, 'aviso', 'BAJO', '⚠️', 'Por agotarse');
    }

    function renderizarChipsInventario(productosAgrupados) {
      const mapa = { TODOS: 'chipTodos', SELLADO: 'chipSellado', DECANT: 'chipDecant', VACIO: 'chipVacio', BAJO: 'chipBajo', AGOTADO: 'chipAgotado' };
      const etiquetas = { TODOS: '🌐 Todos', SELLADO: '🧴 Sellados', DECANT: '🧪 Abiertos p/ Decant', VACIO: '📦 Envases Vacíos', BAJO: '⚠️ Por agotarse', AGOTADO: '⛔ Agotados' };
      const conteos = {
        TODOS: productosAgrupados.length,
        SELLADO: productosAgrupados.filter(p => p.tipo === 'Perfume Sellado').length,
        DECANT: productosAgrupados.filter(p => p.tipo === 'Perfume para Decant').length,
        VACIO: productosAgrupados.filter(p => p.tipo === 'Decant Vacío').length,
        BAJO: productosAgrupados.filter(p => estadoInventario(p).clave === 'bajo').length,
        AGOTADO: productosAgrupados.filter(p => estadoInventario(p).clave === 'agotado').length
      };
      Object.entries(mapa).forEach(([cat, id]) => {
        const boton = document.getElementById(id);
        if (!boton) return;
        const activo = categoriaFiltroActual === cat;
        boton.innerHTML = `${etiquetas[cat]} <b>${conteos[cat]}</b>`;
        boton.classList.toggle('active', activo);
        boton.setAttribute('aria-pressed', activo ? 'true' : 'false');
      });
      const contenedor = document.getElementById('chipsUbicacion');
      if (!contenedor) return;
      const botones = [`<button type="button" class="chip-ubicacion${!ubicacionFiltroActual && !soloConStockInventario ? ' active' : ''}" aria-pressed="${!ubicacionFiltroActual && !soloConStockInventario}" onclick="filtrarUbicacionChip(null)">🌐 Todas</button>`];
      UBICACIONES_INVENTARIO.forEach(u => {
        const disponibles = productosAgrupados.filter(p => stockEnUbicacionInventario(p, u) > 0).length;
        const activo = ubicacionFiltroActual === u;
        botones.push(`<button type="button" class="chip-ubicacion${activo ? ' active' : ''}" aria-pressed="${activo}" onclick="filtrarUbicacionChip('${u}')" title="Perfumes con stock en ${u}">${ICONOS_UBICACION[u]} ${NOMBRES_CORTOS_UBICACION[u]} <b>${disponibles}</b></button>`);
      });
      const disponiblesTotal = productosAgrupados.filter(p => estadoInventario(p).clave !== 'agotado').length;
      botones.push(`<button type="button" class="chip-ubicacion chip-disponibles${soloConStockInventario ? ' active' : ''}" aria-pressed="${soloConStockInventario}" onclick="alternarSoloConStock()" title="Ocultar los que no tienen stock">✅ Con stock <b>${disponiblesTotal}</b></button>`);
      contenedor.innerHTML = botones.join('');
    }

    function abrirAlertaInventario(indice) {
      const objetivo = alertasInventarioActuales[indice];
      if (!objetivo) return;
      if (!objetivo.porUbicacion) return abrirModalInventario('producto', objetivo.id);
      // Volvemos a la vista completa para localizar el grupo sin ambigüedad.
      categoriaFiltroActual = 'TODOS';
      ubicacionFiltroActual = null;
      soloConStockInventario = false;
      document.getElementById('inputBusqueda').value = '';
      document.getElementById('ordenInventario').value = 'prioridad';
      renderizarStock();
      const grupoIdx = gruposAbiertosInventario.findIndex(g => g.clave === objetivo.clave);
      if (grupoIdx >= 0) abrirModalInventario('grupo', grupoIdx);
      else alert('Ese perfume ya no está en el inventario. Actualiza la lista e inténtalo de nuevo.');
    }

    function aplicarVistaInventarioSegunRol() {
      const trabajador = !esAdmin();
      ['invHeadingAdmin', 'alertasInventario', 'invResumenAdmin', 'invControlesAdmin', 'gridInventario'].forEach(id => {
        document.getElementById(id)?.classList.toggle('hidden', trabajador);
      });
      document.getElementById('inventarioTrabajador')?.classList.toggle('hidden', !trabajador);
      const avisoTraslado = document.getElementById('trasladoReciente');
      if (avisoTraslado) avisoTraslado.classList.toggle('hidden', !ultimoTraslado);
    }

    function tarjetaInventarioTrabajador(grupo, indice, esAbierto) {
      const ubicaciones = UBICACIONES_INVENTARIO.map(u => {
        const cantidad = esAbierto
          ? Math.round(Number(grupo.porUbicacion[u]?.ml) || 0)
          : Math.max(0, Number(grupo.porUbicacion[u]?.stock) || 0);
        return `<span class="inv-trab-ub${cantidad ? ' con-stock' : ''}">
          <span class="ico" aria-hidden="true">${ICONOS_UBICACION[u]}</span>
          <b>${cantidad}${esAbierto ? ' ml' : ''}</b>
          <small>${NOMBRES_CORTOS_UBICACION[u]}</small>
        </span>`;
      }).join('');
      const imagen = escaparHTML(datos.thumbnail(grupo.imagen_url) || IMG_DEFAULT);
      const resumen = esAbierto
        ? `${Math.round(Number(grupo.ml) || 0)} ml restantes`
        : `${grupo.stock} ${grupo.stock === 1 ? 'unidad' : 'unidades'} en total`;
      const botonAbrir = esAbierto ? '' : `<button type="button" class="inv-trabr-abrir" onclick="abrirPerfumeDesdeVistaTrabajador(${indice})">🧴 Abrir para decantar</button>`;
      return `<article class="inv-trab-card">
        <div class="inv-trab-card-principal">
          <img class="inv-trab-imagen" src="${imagen}" alt="${escaparHTML(grupo.nombre)}" loading="lazy" onerror="this.onerror=null;this.src='${IMG_DEFAULT}'">
          <div class="inv-trab-card-head">
            <strong>${escaparHTML(grupo.nombre)}</strong>
            <small>${escaparHTML(grupo.tamano || '100ml')} · ${resumen}</small>
          </div>
        </div>
        <div class="inv-trab-ubicaciones">${ubicaciones}</div>
        ${botonAbrir}
        <button type="button" class="inv-trab-mover" onclick="moverPerfumeAbierto(${indice})">↔️ Cambiar de ubicación</button>
      </article>`;
    }

    function renderizarInventarioTrabajador(grupos) {
      const sellados = grupos.filter(grupo => grupo.tipo === 'Perfume Sellado');
      const abiertos = grupos.filter(grupo => grupo.tipo === 'Perfume para Decant');
      const contenedor = document.getElementById('listaInventarioTrabajador');
      const contenedorAbiertos = document.getElementById('listaAbiertosTrabajador');
      if (contenedor) {
        contenedor.innerHTML = sellados.length
          ? sellados.map(grupo => tarjetaInventarioTrabajador(grupo, grupos.indexOf(grupo), false)).join('')
          : '<p class="empty-msg">No hay perfumes sellados con stock para mostrar.</p>';
      }
      if (contenedorAbiertos) {
        contenedorAbiertos.innerHTML = abiertos.length
          ? abiertos.map(grupo => tarjetaInventarioTrabajador(grupo, grupos.indexOf(grupo), true)).join('')
          : '<p class="empty-msg">Aún no hay perfumes abiertos. Usa «🧴 Abrir para decantar» en un perfume sellado.</p>';
      }
    }

    function abrirPerfumeDesdeVistaTrabajador(indice) {
      const grupo = gruposAbiertosInventario[indice];
      if (!grupo || grupo.tipo !== 'Perfume Sellado') return;
      const filas = UBICACIONES_INVENTARIO.flatMap(u => grupo.porUbicacion[u]?.filas || []);
      const fila = filas.slice()
        .sort((a, b) => (Number(b.stock) || 0) - (Number(a.stock) || 0))
        .find(producto => Number(producto.stock) > 0);
      if (!fila) return mostrarAviso('No hay unidades disponibles para abrir.', 'error');
      const ubicacion = normalizarUbicacion(ubicacionAsignada || fila.ubicacion_stock || 'Tienda Local');
      void abrirPerfumeSellado(fila.id, ubicacion);
    }

    function renderizarStock() {
      aplicarVistaInventarioSegunRol();
      if (!esAdmin()) {
        const texto = normalizarTexto(document.getElementById('invTrabajadorBuscar')?.value || '');
        const grupos = agruparProductosInventario(listaProductos)
          .filter(grupo => ['Perfume Sellado', 'Perfume para Decant'].includes(grupo.tipo) && Number(grupo.stock) > 0)
          .filter(grupo => !texto || normalizarTexto(grupo.nombre).includes(texto));
        gruposAbiertosInventario = grupos;
        renderizarInventarioTrabajador(grupos);
        return;
      }
      const query = normalizarTexto(document.getElementById('inputBusqueda').value.trim());
      const productosAgrupados = agruparProductosInventario(listaProductos);
      const estados = new Map(productosAgrupados.map(p => [p, estadoInventario(p)]));

      document.getElementById('metrTotal').innerText = productosAgrupados.length;
      document.getElementById('metrBajo').innerText = productosAgrupados.filter(p => estados.get(p).clave === 'bajo').length;
      document.getElementById('metrAgotado').innerText = productosAgrupados.filter(p => estados.get(p).clave === 'agotado').length;

      renderizarAlertasInventario(productosAgrupados);
      renderizarChipsInventario(productosAgrupados);

      let filtrados = productosAgrupados.filter(p => normalizarTexto(String(p.nombre) + ' ' + String(p.tipo) + ' ' + String(p.tamano || '')).includes(query));

      if (categoriaFiltroActual === 'SELLADO') filtrados = filtrados.filter(p => p.tipo === 'Perfume Sellado');
      else if (categoriaFiltroActual === 'DECANT') filtrados = filtrados.filter(p => p.tipo === 'Perfume para Decant');
      else if (categoriaFiltroActual === 'VACIO') filtrados = filtrados.filter(p => p.tipo === 'Decant Vacío');
      else if (categoriaFiltroActual === 'BAJO') filtrados = filtrados.filter(p => estados.get(p).clave === 'bajo');
      else if (categoriaFiltroActual === 'AGOTADO') filtrados = filtrados.filter(p => estados.get(p).clave === 'agotado');

      if (ubicacionFiltroActual) filtrados = filtrados.filter(p => stockEnUbicacionInventario(p, ubicacionFiltroActual) > 0);
      if (soloConStockInventario) filtrados = filtrados.filter(p => estados.get(p).clave !== 'agotado');

      const modoOrden = document.getElementById('ordenInventario').value;
      const prioridadEstado = { agotado: 0, bajo: 1, ok: 2 };
      const porNombre = (a, b) => String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es', { sensitivity: 'base' });
      filtrados.sort((a, b) => {
        if (modoOrden === 'prioridad') return (prioridadEstado[estados.get(a).clave] - prioridadEstado[estados.get(b).clave]) || porNombre(a, b);
        if (modoOrden === 'stock_asc') return (estados.get(a).restante - estados.get(b).restante) || porNombre(a, b);
        if (modoOrden === 'stock_desc') return (estados.get(b).restante - estados.get(a).restante) || porNombre(a, b);
        if (modoOrden === 'precio_asc') return Number(a.precio_sugerido || 0) - Number(b.precio_sugerido || 0);
        if (modoOrden === 'precio_desc') return Number(b.precio_sugerido || 0) - Number(a.precio_sugerido || 0);
        return porNombre(a, b);
      });
      const contGrid = document.getElementById('gridInventario');
      if (!filtrados.length) {
        delete contGrid.dataset.alphaHtml;
        const detalleFiltro = ubicacionFiltroActual ? ` en ${ubicacionFiltroActual}` : '';
        contGrid.innerHTML = `<p class="empty-msg" style="grid-column: 1/-1; text-align:center; padding:20px;">No se encontraron productos${detalleFiltro} con este filtro.</p>`;
        return;
      }

      gruposAbiertosInventario = [];
      const stockHTML = filtrados.map(p => {
        const estado = estados.get(p);
        const esLiquido = esLiquidoInventario(p);
        const precioSugerido = Number(p.precio_sugerido || 0);
        const precioTexto = precioSugerido > 0 ? `PVP S/ ${precioSugerido.toFixed(2)}` : 'Sin PVP';

        if (p.esGrupoAbierto || p.tipo === 'Perfume Sellado') {
          const grupoIdx = gruposAbiertosInventario.push(p) - 1;
          const ubicaciones = estado.clave === 'agotado' ? '' : UBICACIONES_INVENTARIO.map(u => {
            const datosUb = p.porUbicacion[u];
            const valor = esLiquido ? Math.round(datosUb.ml) : datosUb.stock;
            const conStock = valor > 0;
            return `<span class="invc-ubicacion${conStock ? ' con-stock' : ''}" title="${u}: ${esLiquido ? `${valor} ml` : `${valor} unidades`}">
              <span class="ico" aria-hidden="true">${ICONOS_UBICACION[u]}</span>
              <b>${valor}${esLiquido ? ' ml' : ''}</b>
              <small>${NOMBRES_CORTOS_UBICACION[u]}</small>
            </span>`;
          }).join('');
          const badge = estado.clave === 'ok' ? '' : `<span class="invc-badge ${estado.clave}">${estado.texto}</span>`;
          const resumen = estado.clave === 'agotado'
            ? 'Sin stock en las 4 ubicaciones'
            : esLiquido
              ? `${p.stock} ${p.stock === 1 ? 'frasco abierto' : 'frascos abiertos'} · ${Math.round(p.ml)} ml`
              : `${p.stock} ${p.stock === 1 ? 'unidad' : 'unidades'} en total`;
          return `
            <div class="product-card inventory-product estado-${estado.clave}">
              <button type="button" class="invc-abrir" onclick="abrirModalInventario('grupo', ${grupoIdx})" aria-label="Ver ${escaparHTML(p.nombre)} y administrar inventario. ${estado.texto}">
                <span class="invc-imagen">
                  <img width="360" height="360" class="inventory-card-image" src="${escaparHTML(datos.thumbnail(p.imagen_url) || IMG_DEFAULT)}" alt="${escaparHTML(p.nombre)}" loading="lazy" onerror="this.onerror=null;this.src='${IMG_DEFAULT}'">
                  ${badge}
                </span>
                <span class="inventory-card-info">
                  <strong class="inventory-card-name">${escaparHTML(p.nombre)}</strong>
                  <span class="inventory-card-type">${p.esGrupoAbierto ? 'Abierto' : 'Sellado'} · ${escaparHTML(p.tamano)}</span>
                  <span class="invc-resumen${estado.clave === 'agotado' ? ' sin-stock' : ''}">${resumen}</span>
                  <span class="inventory-card-locations">${ubicaciones}</span>
                  <span class="inventory-card-total">${precioTexto} <span>Gestionar ›</span></span>
                </span>
              </button>
              <button type="button" class="invc-mover" onclick="moverPerfumeAbierto(${grupoIdx})">↔️ Mover a otro carro / local</button>
            </div>
          `;
        }

        const ubicaciones = estado.clave === 'agotado' ? '' : UBICACIONES_INVENTARIO.map(u => {
          const valor = stockEnUbicacionInventario(p, u);
          return `<span class="invc-ubicacion${valor > 0 ? ' con-stock' : ''}" title="${u}: ${valor} unidades">
            <span class="ico" aria-hidden="true">${ICONOS_UBICACION[u]}</span>
            <b>${valor}</b>
            <small>${NOMBRES_CORTOS_UBICACION[u]}</small>
          </span>`;
        }).join('');
        const badge = estado.clave === 'ok' ? '' : `<span class="invc-badge ${estado.clave}">${estado.texto}</span>`;
        const resumenEnvase = estado.clave === 'agotado'
          ? 'Sin stock en las 4 ubicaciones'
          : `${p.stock} ${p.stock === 1 ? 'envase' : 'envases'} en total`;
        return `
          <div class="product-card inventory-product estado-${estado.clave}">
            <button type="button" class="invc-abrir" onclick="abrirModalInventario('producto', ${p.id})" aria-label="Ver ${escaparHTML(p.nombre)} y administrar inventario. ${estado.texto}">
              <span class="invc-imagen">
                <img width="360" height="360" class="inventory-card-image" src="${escaparHTML(datos.thumbnail(p.imagen_url) || IMG_DEFAULT)}" alt="${escaparHTML(p.nombre)}" loading="lazy" onerror="this.onerror=null;this.src='${IMG_DEFAULT}'">
                ${badge}
              </span>
              <span class="inventory-card-info">
                <strong class="inventory-card-name">${escaparHTML(p.nombre)}</strong>
                <span class="inventory-card-type">Envase · ${escaparHTML(p.tamano || '')}</span>
                <span class="invc-resumen${estado.clave === 'agotado' ? ' sin-stock' : ''}">${resumenEnvase}</span>
                <span class="inventory-card-locations">${ubicaciones}</span>
                <span class="inventory-card-total">${precioTexto} <span>Gestionar ›</span></span>
              </span>
            </button>
          </div>
        `;
      }).join('');
      if (contGrid.dataset.alphaHtml !== stockHTML) {
        contGrid.innerHTML = stockHTML;
        contGrid.dataset.alphaHtml = stockHTML;
      }
    }

    let grupoTrasladoActual = null;
    let ultimoTraslado = null;
    let temporizadorDeshacerTraslado = null;

    const SUFIJOS_TRASLADO = ['Local', 'Movil', 'Movil2', 'Barberia'];

    function maximoTraslado() {
      const grupo = gruposAbiertosInventario[grupoTrasladoActual];
      const origen = document.querySelector('input[name="trasladoOrigen"]:checked')?.value;
      if (!grupo || !origen) return 0;
      return (grupo.porUbicacion[origen]?.filas || []).reduce((total, fila) => total + Math.max(0, Number(fila.stock) || 0), 0);
    }

    function moverPerfumeAbierto(grupoIdx) {
      const grupo = gruposAbiertosInventario[grupoIdx];
      if (!grupo) return alert('No se encontró el perfume abierto. Actualiza el inventario e inténtalo de nuevo.');
      grupoTrasladoActual = grupoIdx;
      document.getElementById('trasladoTitulo').innerText = grupo.esGrupoAbierto ? 'Mover perfume abierto' : 'Mover perfume sellado';
      document.getElementById('trasladoNombre').innerText = `${grupo.nombre} · ${grupo.tamano}`;
      let primerOrigen = null;
      UBICACIONES_INVENTARIO.forEach((u, i) => {
        const stock = Math.max(0, Number(grupo.porUbicacion[u]?.stock) || 0);
        const input = document.getElementById(`trasladoOrigen${SUFIJOS_TRASLADO[i]}`);
        document.getElementById(`trasladoStock${SUFIJOS_TRASLADO[i]}`).innerText = stock;
        if (input) { input.disabled = stock <= 0; input.checked = false; }
        input?.closest('.traslado-opcion')?.classList.toggle('sin-stock', stock <= 0);
        if (stock > 0 && !primerOrigen) primerOrigen = u;
      });
      if (primerOrigen) {
        const input = document.getElementById(`trasladoOrigen${SUFIJOS_TRASLADO[UBICACIONES_INVENTARIO.indexOf(primerOrigen)]}`);
        if (input) input.checked = true;
      }
      document.getElementById('trasladoCantidad').value = 1;
      const botonTraslado = document.getElementById('btnConfirmarTraslado');
      botonTraslado.disabled = true;
      botonTraslado.textContent = 'Confirmar traslado';
      document.getElementById('modalTrasladoStock').classList.remove('hidden');
      actualizarFormularioTraslado();
      document.getElementById('trasladoCantidad').focus();
    }

    function cerrarModalTrasladoStock() {
      document.getElementById('modalTrasladoStock').classList.add('hidden');
      grupoTrasladoActual = null;
    }

    function elegirDestinoTraslado(destino, boton) {
      const origen = document.querySelector('input[name="trasladoOrigen"]:checked')?.value;
      const select = document.getElementById('trasladoDestinoSelect');
      if (!select || !destino) return;
      if (destino === origen) return mostrarAviso('El destino debe ser distinto del origen.', 'error');
      select.value = destino;
      actualizarFormularioTraslado();
    }

    function sincronizarDestinosTraslado() {
      const origen = document.querySelector('input[name="trasladoOrigen"]:checked')?.value;
      const destino = document.getElementById('trasladoDestinoSelect')?.value;
      document.querySelectorAll('#trasladoDestinos .traslado-destino').forEach(boton => {
        const esOrigen = boton.dataset.destino === origen;
        boton.classList.toggle('activo', boton.dataset.destino === destino);
        boton.classList.toggle('desactivado', esOrigen);
        boton.disabled = esOrigen;
        boton.setAttribute('aria-pressed', String(boton.dataset.destino === destino));
      });
    }

    function cambiarCantidadTraslado(cambio) {
      const maximo = maximoTraslado();
      const campo = document.getElementById('trasladoCantidad');
      const actual = Number(campo.value) || 1;
      campo.value = String(Math.min(maximo || 1, Math.max(1, actual + cambio)));
      validarCantidadTraslado();
    }

    function moverTodoTraslado() {
      const campo = document.getElementById('trasladoCantidad');
      campo.value = String(Math.max(1, maximoTraslado()));
      validarCantidadTraslado();
    }

    function actualizarFormularioTraslado() {
      const origen = document.querySelector('input[name="trasladoOrigen"]:checked')?.value;
      const destinoSelect = document.getElementById('trasladoDestinoSelect');
      if (destinoSelect) [...destinoSelect.options].forEach(option => { option.disabled = option.value === origen; });
      if (destinoSelect && (!destinoSelect.value || destinoSelect.value === origen)) {
        destinoSelect.value = UBICACIONES_INVENTARIO.find(u => u !== origen) || '';
      }
      const disponibles = maximoTraslado();
      const cantidad = document.getElementById('trasladoCantidad');
      document.getElementById('trasladoMaximo').innerText = origen
        ? `Disponibles: ${disponibles} ${disponibles === 1 ? 'frasco' : 'frascos'}`
        : 'Selecciona una ubicación para ver el stock disponible.';
      cantidad.max = disponibles || 1;
      if (Number(cantidad.value) > disponibles) cantidad.value = disponibles || 1;
      sincronizarDestinosTraslado();
      validarCantidadTraslado();
    }

    function validarCantidadTraslado() {
      const origen = document.querySelector('input[name="trasladoOrigen"]:checked')?.value;
      const destino = document.getElementById('trasladoDestinoSelect')?.value;
      const cantidad = Number(document.getElementById('trasladoCantidad').value);
      const disponibles = maximoTraslado();
      const sinConexion = typeof navigator !== 'undefined' && navigator.onLine === false;
      const valido = !!origen && !!destino && destino !== origen
        && Number.isInteger(cantidad) && cantidad >= 1 && cantidad <= disponibles && !sinConexion;
      const boton = document.getElementById('btnConfirmarTraslado');
      boton.disabled = !valido;
      boton.textContent = sinConexion
        ? 'Sin conexión: no se puede registrar'
        : valido
          ? `Confirmar: ${cantidad} ${cantidad === 1 ? 'frasco' : 'frascos'} → ${destino}`
          : 'Confirmar traslado';
      const resumen = document.getElementById('trasladoDestino');
      if (resumen) {
        resumen.innerHTML = origen && destino
          ? `${ICONOS_UBICACION[origen]} ${escaparHTML(origen)} <span>→</span> ${ICONOS_UBICACION[destino]} ${escaparHTML(destino)} · ${cantidad || 1} ${cantidad === 1 ? 'frasco' : 'frascos'}`
          : 'Selecciona un origen';
      }
    }

    function ocultarTrasladoReciente() {
      if (temporizadorDeshacerTraslado) { clearTimeout(temporizadorDeshacerTraslado); temporizadorDeshacerTraslado = null; }
      ultimoTraslado = null;
      document.getElementById('trasladoReciente')?.classList.add('hidden');
    }

    function mostrarTrasladoReciente(datos) {
      ultimoTraslado = datos;
      const aviso = document.getElementById('trasladoReciente');
      const texto = document.getElementById('trasladoRecienteTexto');
      if (!aviso || !texto) return;
      texto.textContent = `✅ ${datos.cantidad} ${datos.cantidad === 1 ? 'frasco movido' : 'frascos movidos'} de ${datos.origen} a ${datos.destino} · ${datos.nombre}`;
      aviso.classList.remove('hidden');
      if (temporizadorDeshacerTraslado) clearTimeout(temporizadorDeshacerTraslado);
      temporizadorDeshacerTraslado = setTimeout(ocultarTrasladoReciente, 5 * 60 * 1000);
    }

    async function deshacerTraslado() {
      const datos = ultimoTraslado;
      if (!datos) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return alert('Sin conexión a internet. No se puede deshacer el traslado ahora.');
      }
      if (!confirm(`¿Deshacer el traslado de ${datos.cantidad} ${datos.cantidad === 1 ? 'frasco' : 'frascos'} de ${datos.origen} a ${datos.destino}?`)) return;
      try {
        for (const cambio of [...datos.cambios].reverse()) {
          if (cambio.tipo === 'mover') {
            const { error } = await client.from('productos').update({ ubicacion_stock: datos.origen })
              .eq('id', cambio.id).eq('ubicacion_stock', datos.destino);
            if (error) throw error;
          } else {
            const { error: errorBorrado } = await client.from('productos').delete().eq('id', cambio.nuevoId);
            if (errorBorrado) throw errorBorrado;
            const campos = { stock: cambio.stockAnterior };
            if (cambio.mlAnterior !== undefined) campos.ml_restantes = cambio.mlAnterior;
            const { error: errorRestaurar } = await client.from('productos').update(campos).eq('id', cambio.id);
            if (errorRestaurar) throw errorRestaurar;
          }
        }
        await registrarMovimientoInventario({
          producto_id: datos.cambios.map(cambio => String(cambio.id)).join(','),
          producto_nombre: datos.nombre,
          producto_tipo: datos.tipo,
          producto_tamano: datos.tamano,
          tipo_movimiento: 'ajuste',
          cantidad: datos.cantidad,
          ubicacion_origen: datos.destino,
          ubicacion_destino: datos.origen
        });
        ocultarTrasladoReciente();
        mostrarAviso('Traslado deshecho. Los frascos volvieron a su ubicación original.', 'success');
        await cargarTodo();
      } catch (error) {
        alert('No se pudo deshacer el traslado: ' + (error.message || error));
      }
    }

    async function confirmarTrasladoPerfume() {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return alert('Sin conexión a internet. El traslado NO se registró. Espera a tener señal y vuelve a confirmarlo.');
      }
      const grupo = gruposAbiertosInventario[grupoTrasladoActual];
      if (!grupo) return cerrarModalTrasladoStock();
      const origen = document.querySelector('input[name="trasladoOrigen"]:checked')?.value;
      if (!origen) return;
      const destino = document.getElementById('trasladoDestinoSelect').value;
      if (destino === origen) return alert('Elige una ubicación de destino diferente al origen.');
      const filasOrigen = grupo.porUbicacion[origen]?.filas || [];
      const disponibles = filasOrigen.reduce((total, fila) => total + Math.max(0, Number(fila.stock) || 0), 0);
      const cantidad = Number(document.getElementById('trasladoCantidad').value);
      if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > disponibles) return validarCantidadTraslado();
      const botonTraslado = document.getElementById('btnConfirmarTraslado');
      botonTraslado.disabled = true;
      botonTraslado.innerText = 'Moviendo…';

      let pendientes = cantidad;
      const cambios = [];
      try {
        for (const fila of filasOrigen) {
          if (pendientes <= 0) break;
          const stockAnterior = Math.max(0, Number(fila.stock) || 0);
          if (!stockAnterior) continue;
          const mover = Math.min(stockAnterior, pendientes);

          if (mover === stockAnterior) {
            const { data, error } = await client.from('productos').update({ ubicacion_stock: destino })
              .eq('id', fila.id).eq('stock', stockAnterior).select('id').maybeSingle();
            if (error || !data) throw new Error(error?.message || 'El inventario cambió durante el traslado.');
            cambios.push({ tipo: 'mover', id: fila.id, origen, destino, stock: stockAnterior });
          } else if (grupo.esGrupoAbierto) {
            const mlAnterior = Number(fila.ml_restantes ?? (stockAnterior * (parseInt(fila.tamano) || 100)));
            const mlTrasladados = mlAnterior * mover / stockAnterior;
            const stockRestante = stockAnterior - mover;
            const mlRestantes = Math.max(0, mlAnterior - mlTrasladados);
            const { data, error } = await client.from('productos').update({ stock: stockRestante, ml_restantes: mlRestantes })
              .eq('id', fila.id).eq('stock', stockAnterior).eq('ml_restantes', fila.ml_restantes).select('id').maybeSingle();
            if (error || !data) throw new Error(error?.message || 'El inventario cambió durante el traslado.');

            const { data: nuevaFila, error: errorInsert } = await client.from('productos').insert([{
              nombre: fila.nombre,
              tipo: fila.tipo,
              tamano: fila.tamano,
              precio: fila.precio,
              precio_sugerido: fila.precio_sugerido,
              precio_decant_3ml: fila.precio_decant_3ml,
              precio_decant_5ml: fila.precio_decant_5ml,
              precio_decant_10ml: fila.precio_decant_10ml,
              precio_decant_30ml: fila.precio_decant_30ml,
              stock: mover,
              ubicacion_stock: destino,
              ml_restantes: mlTrasladados,
              imagen_url: fila.imagen_url,
              audio_url: fila.audio_url || null
            }]).select('id').single();
            if (errorInsert || !nuevaFila) {
              await client.from('productos').update({ stock: stockAnterior, ml_restantes: fila.ml_restantes }).eq('id', fila.id).eq('stock', stockRestante);
              throw new Error(errorInsert?.message || 'No se pudo crear el registro en la ubicación de destino.');
            }
            cambios.push({ tipo: 'dividir', id: fila.id, nuevoId: nuevaFila.id, origen, destino, stockAnterior, mlAnterior: fila.ml_restantes, stockRestante });
          } else {
            const stockRestante = stockAnterior - mover;
            const { data, error } = await client.from('productos').update({ stock: stockRestante })
              .eq('id', fila.id).eq('stock', stockAnterior).select('id').maybeSingle();
            if (error || !data) throw new Error(error?.message || 'El inventario cambió durante el traslado.');
            const { data: nuevaFila, error: errorInsert } = await client.from('productos').insert([{
              nombre: fila.nombre, tipo: fila.tipo, tamano: fila.tamano, precio: fila.precio,
              precio_sugerido: fila.precio_sugerido, precio_decant_3ml: fila.precio_decant_3ml,
              precio_decant_5ml: fila.precio_decant_5ml, precio_decant_10ml: fila.precio_decant_10ml,
              precio_decant_30ml: fila.precio_decant_30ml, stock: mover, ubicacion_stock: destino,
              imagen_url: fila.imagen_url, audio_url: fila.audio_url || null
            }]).select('id').single();
            if (errorInsert || !nuevaFila) {
              await client.from('productos').update({ stock: stockAnterior }).eq('id', fila.id).eq('stock', stockRestante);
              throw new Error(errorInsert?.message || 'No se pudo crear el registro en la ubicación de destino.');
            }
            cambios.push({ tipo: 'dividir', id: fila.id, nuevoId: nuevaFila.id, origen, destino, stockAnterior, stockRestante });
          }
          pendientes -= mover;
        }
        if (pendientes) throw new Error('No se pudieron trasladar todos los frascos solicitados.');
      } catch (error) {
        for (const cambio of cambios.reverse()) {
          if (cambio.tipo === 'mover') {
            await client.from('productos').update({ ubicacion_stock: cambio.origen }).eq('id', cambio.id).eq('ubicacion_stock', cambio.destino);
          } else {
            await client.from('productos').delete().eq('id', cambio.nuevoId);
            await client.from('productos').update(grupo.esGrupoAbierto ? { stock: cambio.stockAnterior, ml_restantes: cambio.mlAnterior } : { stock: cambio.stockAnterior }).eq('id', cambio.id).eq('stock', cambio.stockRestante);
          }
        }
        botonTraslado.innerText = 'Confirmar traslado';
        botonTraslado.disabled = false;
        return alert('No se completó el cambio de ubicación: ' + error.message);
      }

      cerrarModalTrasladoStock();
      const errorMovimiento = await registrarMovimientoInventario({
        producto_id: cambios.map(cambio => String(cambio.id)).join(','),
        producto_nombre: grupo.nombre,
        producto_tipo: grupo.tipo,
        producto_tamano: grupo.tamano,
        tipo_movimiento: 'traslado',
        cantidad,
        ubicacion_origen: origen,
        ubicacion_destino: destino
      });
      mostrarTrasladoReciente({
        cantidad, origen, destino, nombre: grupo.nombre,
        tipo: grupo.tipo, tamano: grupo.tamano, cambios
      });
      alert(`Se movieron ${cantidad} frasco(s) de ${origen} a ${destino}.`);
      if (errorMovimiento) alert('El traslado se completó, pero no se registró en el historial. Ejecuta database/inventario-movimientos.sql.');
      cargarTodo();
    }

    // --- Abastecer los carros: el stock siempre sale de Tienda Local ---
    let abastecerProductoActual = null;
    let abastecerFilasOrigen = [];
    const DESTINOS_ABASTECER = ['Alpha Móvil 1', 'Alpha Móvil 2', 'Barbería'];

    function abastecerTotalDisponible() {
      return abastecerFilasOrigen.reduce((total, fila) => total + Math.max(0, Number(fila.stock) || 0), 0);
    }

    function abrirModalAbastecerProducto(producto, filasOrigen = null) {
      if (!producto) return;
      const origen = (Array.isArray(filasOrigen) && filasOrigen.length ? filasOrigen : [producto])
        .filter(fila => fila && fila.id)
        .map(fila => ({
          id: fila.id,
          stock: Math.max(0, Number(fila.stock) || 0),
          ml_restantes: fila.ml_restantes === undefined ? null : fila.ml_restantes,
          tamano: fila.tamano || producto.tamano
        }));
      if (!origen.length) return;
      abastecerProductoActual = producto;
      abastecerFilasOrigen = origen;
      const stockTotal = abastecerTotalDisponible();
      document.getElementById('abastecerNombre').innerText = `${producto.nombre} · ${producto.tamano || ''}`.trim();
      document.getElementById('abastecerStockTotal').innerText = String(stockTotal);
      document.getElementById('abastecerDestinos').innerHTML = DESTINOS_ABASTECER.map(destino => `
        <div class="abastecer-destino">
          <span class="abastecer-destino-icono" aria-hidden="true">${ICONOS_UBICACION[destino] || '🚐'}</span>
          <div class="abastecer-destino-info"><strong>${escaparHTML(destino)}</strong><small>Enviar a este punto</small></div>
          <div class="abastecer-cantidad">
            <button type="button" onclick="cambiarCantidadAbastecer('${escaparHTML(destino)}', -1)" aria-label="Quitar una unidad para ${escaparHTML(destino)}">−</button>
            <input type="number" min="0" max="${stockTotal}" step="1" value="0" inputmode="numeric" data-abastecer="${escaparHTML(destino)}" aria-label="Unidades para ${escaparHTML(destino)}" oninput="actualizarResumenAbastecer()">
            <button type="button" onclick="cambiarCantidadAbastecer('${escaparHTML(destino)}', 1)" aria-label="Agregar una unidad para ${escaparHTML(destino)}">+</button>
          </div>
        </div>`).join('');
      actualizarResumenAbastecer();
      document.getElementById('modalAbastecerProducto').classList.remove('hidden');
      document.getElementById('abastecerDestinos').querySelector('input')?.focus();
    }

    function cerrarModalAbastecerProducto() {
      document.getElementById('modalAbastecerProducto').classList.add('hidden');
      abastecerProductoActual = null;
      abastecerFilasOrigen = [];
    }

    // Botón "Abastecer carros" dentro del detalle de inventario: envía stock
    // de Tienda Local a los carros sin necesidad de registrar una compra.
    function abastecerCarrosDesdeDetalle() {
      if (!esAdmin()) return alert('Acceso denegado: Solo los administradores pueden abastecer los carros.');
      const producto = contextoEtiquetaActual?.producto;
      if (!producto) return alert('Abre de nuevo el producto e inténtalo otra vez.');
      const tamanoClave = producto.tamano || '100ml';
      const nombreClave = normalizarTexto(producto.nombre);
      const filasLocal = listaProductos.filter(p => p.tipo === 'Perfume Sellado'
        && normalizarTexto(p.nombre) === nombreClave
        && (p.tamano || '100ml') === tamanoClave
        && (p.ubicacion_stock || 'Tienda Local') === 'Tienda Local'
        && (Number(p.stock) || 0) > 0);
      if (!filasLocal.length) return alert('No hay stock de este perfume en Tienda Local. Registra una compra para reponer.');
      const productoParaAbastecer = {
        ...filasLocal[0],
        tipo: 'Perfume Sellado',
        stock: filasLocal.reduce((total, fila) => total + Math.max(0, Number(fila.stock) || 0), 0),
        ubicacion_stock: 'Tienda Local',
        ml_restantes: null
      };
      cerrarModalInventario();
      abrirModalAbastecerProducto(productoParaAbastecer, filasLocal);
    }

    function cantidadesAbastecer() {
      const cantidades = {};
      document.querySelectorAll('#abastecerDestinos input[data-abastecer]').forEach(input => {
        const destino = input.dataset.abastecer;
        cantidades[destino] = Math.max(0, Math.floor(Number(input.value) || 0));
      });
      return cantidades;
    }

    function cambiarCantidadAbastecer(destino, cambio) {
      const input = document.querySelector(`#abastecerDestinos input[data-abastecer="${destino}"]`);
      if (!input || !abastecerProductoActual) return;
      const total = abastecerTotalDisponible();
      const usadas = Object.entries(cantidadesAbastecer()).filter(([d]) => d !== destino).reduce((suma, [, c]) => suma + c, 0);
      const maximo = Math.max(0, total - usadas);
      const actual = Math.max(0, Math.floor(Number(input.value) || 0));
      input.value = String(Math.min(maximo, Math.max(0, actual + cambio)));
      actualizarResumenAbastecer();
    }

    function actualizarResumenAbastecer() {
      const producto = abastecerProductoActual;
      const resumen = document.getElementById('abastecerResumen');
      const boton = document.getElementById('btnConfirmarAbastecer');
      if (!producto || !resumen || !boton) return;
      const total = abastecerTotalDisponible();
      const cantidades = cantidadesAbastecer();
      const suma = Object.values(cantidades).reduce((acc, c) => acc + c, 0);
      const quedan = total - suma;
      const excede = suma > total;
      resumen.classList.toggle('excede', excede);
      const destinos = DESTINOS_ABASTECER.filter(d => cantidades[d] > 0)
        .map(d => `${cantidades[d]} a ${NOMBRES_CORTOS_UBICACION[d] || d}`);
      resumen.textContent = excede
        ? `No puedes repartir más de ${total} ${total === 1 ? 'unidad' : 'unidades'}.`
        : suma > 0
          ? `${destinos.join(' · ')} · Quedan ${Math.max(0, quedan)} en Tienda Local`
          : `Todo se queda en Tienda Local (${total} ${total === 1 ? 'unidad' : 'unidades'}).`;
      boton.disabled = suma <= 0 || excede;
      boton.textContent = suma > 0 && !excede
        ? `🚚 Abastecer ${suma} ${suma === 1 ? 'unidad' : 'unidades'}`
        : 'Abastecer carros';
    }

    async function confirmarAbastecerProducto() {
      const producto = abastecerProductoActual;
      if (!producto) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return alert('Sin conexión a internet. El producto quedó en Tienda Local y no se abastecieron los carros.');
      }
      const cantidades = cantidadesAbastecer();
      const stockInicial = abastecerTotalDisponible();
      const suma = Object.values(cantidades).reduce((acc, c) => acc + c, 0);
      if (suma <= 0) return alert('Indica cuántas unidades quieres enviar a los carros.');
      if (suma > stockInicial) return actualizarResumenAbastecer();
      const boton = document.getElementById('btnConfirmarAbastecer');
      boton.disabled = true;
      boton.textContent = 'Abasteciendo…';

      const baseFila = {
        nombre: producto.nombre,
        tipo: producto.tipo,
        tamano: producto.tamano,
        precio: producto.precio,
        precio_sugerido: producto.precio_sugerido,
        precio_decant_3ml: producto.precio_decant_3ml,
        precio_decant_5ml: producto.precio_decant_5ml,
        precio_decant_10ml: producto.precio_decant_10ml,
        precio_decant_30ml: producto.precio_decant_30ml,
        imagen_url: producto.imagen_url,
        audio_url: producto.audio_url || null
      };
      const originales = abastecerFilasOrigen.map(fila => ({ ...fila }));
      const enviado = {};
      const creados = [];
      try {
        for (const fila of abastecerFilasOrigen) {
          const stockFila = Math.max(0, Number(fila.stock) || 0);
          let disponible = stockFila;
          if (disponible <= 0) continue;
          const mlUnidad = fila.ml_restantes != null && stockFila > 0 ? Number(fila.ml_restantes) / stockFila : null;
          for (const destino of DESTINOS_ABASTECER) {
            const falta = (cantidades[destino] || 0) - (enviado[destino] || 0);
            if (falta <= 0) continue;
            const tomar = Math.min(falta, disponible);
            if (tomar <= 0) continue;
            const nuevoStock = disponible - tomar;
            const cambiosOrigen = { stock: nuevoStock };
            if (mlUnidad != null) cambiosOrigen.ml_restantes = Math.max(0, mlUnidad * nuevoStock);
            const { data: actualizada, error: errorUpdate } = await client.from('productos')
              .update(cambiosOrigen)
              .eq('id', fila.id)
              .eq('stock', disponible)
              .select('id').maybeSingle();
            if (errorUpdate || !actualizada) throw new Error(errorUpdate?.message || 'El inventario cambió mientras se abastecía.');
            const filaDestino = { ...baseFila, stock: tomar, ubicacion_stock: destino };
            if (mlUnidad != null) filaDestino.ml_restantes = mlUnidad * tomar;
            const { data: creada, error: errorInsert } = await client.from('productos').insert([filaDestino]).select('id').single();
            if (errorInsert || !creada) throw new Error(errorInsert?.message || `No se pudo crear el stock en ${destino}.`);
            creados.push({ id: creada.id, destino, cantidad: tomar });
            disponible = nuevoStock;
            enviado[destino] = (enviado[destino] || 0) + tomar;
          }
        }
      } catch (error) {
        for (const creado of [...creados].reverse()) {
          await client.from('productos').delete().eq('id', creado.id);
        }
        for (const original of originales) {
          const restauracion = { stock: original.stock };
          if (original.ml_restantes != null) restauracion.ml_restantes = original.ml_restantes;
          await client.from('productos').update(restauracion).eq('id', original.id);
        }
        boton.disabled = false;
        actualizarResumenAbastecer();
        return alert('No se pudo abastecer los carros: ' + (error.message || error));
      }

      let errorMovimiento = null;
      for (const creado of creados) {
        const error = await registrarMovimientoInventario({
          producto_id: String(producto.id),
          producto_nombre: producto.nombre,
          producto_tipo: producto.tipo,
          producto_tamano: producto.tamano,
          tipo_movimiento: 'traslado',
          cantidad: creado.cantidad,
          ubicacion_origen: 'Tienda Local',
          ubicacion_destino: creado.destino
        });
        if (error) errorMovimiento = error;
      }
      const resumen = creados.map(c => `${c.cantidad} a ${NOMBRES_CORTOS_UBICACION[c.destino] || c.destino}`).join(' · ');
      const restante = stockInicial - suma;
      cerrarModalAbastecerProducto();
      mostrarAviso(`🚚 Carros abastecidos: ${resumen}. Quedan ${restante} en Tienda Local.`, 'success');
      if (errorMovimiento) console.warn('No se registró algún movimiento de abastecimiento:', errorMovimiento);
      await cargarTodo();
    }

    async function eliminarUnPerfumeAbierto(grupoIdx) {
      if (!esAdmin()) return alert('Acceso denegado: Solo los administradores pueden modificar el inventario.');
      const grupo = gruposAbiertosInventario[grupoIdx];
      if (!grupo) return alert('No se encontró el perfume abierto. Actualiza el inventario e inténtalo de nuevo.');

      const disponibles = UBICACIONES_INVENTARIO.filter(u => grupo.porUbicacion[u].stock > 0);
      const origenElegido = prompt(`¿De dónde deseas eliminar 1 frasco abierto de "${grupo.nombre}"?\n\n${disponibles.map((u, i) => `${i + 1}. ${u} (${grupo.porUbicacion[u].stock})`).join('\n')}`, '1');
      if (origenElegido === null) return;
      const origen = disponibles[Number(origenElegido.trim()) - 1];
      if (!origen) return alert('Selecciona una ubicación válida de la lista.');

      const filasOrigen = grupo.porUbicacion[origen].filas
        .filter(fila => Number(fila.stock) > 0);
      const fila = filasOrigen[0];
      if (!fila) return alert(`No hay perfumes abiertos disponibles en ${origen}.`);

      const stockAnterior = Number(fila.stock);
      const mlAnterior = Number(fila.ml_restantes ?? (stockAnterior * (parseInt(fila.tamano) || 100)));
      const mlPorFrasco = mlAnterior / stockAnterior;
      if (!confirm(`¿Eliminar 1 frasco abierto de "${grupo.nombre}" en ${origen}?\n\nSe retirarán aproximadamente ${mlPorFrasco.toFixed(1)} ml del inventario.`)) return;

      let resultado;
      if (stockAnterior === 1) {
        resultado = await client.from('productos').delete().eq('id', fila.id).eq('ubicacion_stock', origen).eq('stock', stockAnterior).select('id').maybeSingle();
      } else {
        let consulta = client.from('productos').update({
          stock: stockAnterior - 1,
          ml_restantes: Math.max(0, mlAnterior - mlPorFrasco)
        }).eq('id', fila.id).eq('ubicacion_stock', origen).eq('stock', stockAnterior);
        consulta = fila.ml_restantes == null ? consulta.is('ml_restantes', null) : consulta.eq('ml_restantes', fila.ml_restantes);
        resultado = await consulta.select('id').maybeSingle();
      }

      if (resultado.error) return alert('No se pudo eliminar el perfume abierto: ' + resultado.error.message);
      if (!resultado.data) return alert('El inventario cambió mientras procesabas la eliminación. Actualiza e inténtalo otra vez.');
      alert(`Se eliminó 1 frasco abierto de "${grupo.nombre}" en ${origen}.`);
      cargarTodo();
    }

    async function sumarStockOLote(id) {
      if (!esAdmin()) return alert('Acceso denegado: Solo los administradores pueden gestionar el inventario.');

      const producto = listaProductos.find(p => p.id === id);
      if (!producto) return;

      if (producto.tipo === 'Decant Vacío') {
        const cantStr = prompt(`📦 INGRESAR NUEVO LOTE DE DECANTS (${producto.nombre} ${producto.tamano || ''})\n\n¿Cuántos envases vienen en el nuevo lote que compraste? (Ej: 112):`);
        if (!cantStr || isNaN(cantStr) || parseInt(cantStr) <= 0) return;
        const cantLote = parseInt(cantStr);

        const precioLoteStr = prompt(`💰 Precio TOTAL pagado por ese lote de ${cantLote} envases (S/): (Ej: 75.00)`);
        if (!precioLoteStr || isNaN(precioLoteStr) || parseFloat(precioLoteStr) < 0) return;
        const precioLote = parseFloat(precioLoteStr);

        const costoAnterior = Math.max(0, Number(producto.precio) || 0);
        const stockAnterior = Math.max(0, Number(producto.stock) || 0);
        const nuevoCostoUnitario = (stockAnterior + cantLote) > 0
          ? ((stockAnterior * costoAnterior) + precioLote) / (stockAnterior + cantLote)
          : 0;
        const nuevoStockTotal = producto.stock + cantLote;

        const { error } = await client.from('productos').update({
          stock: nuevoStockTotal,
          precio: nuevoCostoUnitario
        }).eq('id', id);

        if (error) alert('Error al actualizar lote: ' + error.message);
        else {
          const errorMovimiento = await registrarMovimientoInventario({
            producto_id: String(producto.id),
            producto_nombre: producto.nombre,
            producto_tipo: producto.tipo,
            producto_tamano: producto.tamano,
            tipo_movimiento: 'compra',
            cantidad: cantLote,
            ubicacion_destino: producto.ubicacion_stock,
            costo_unitario: precioLote / cantLote,
            costo_total: precioLote
          });
          await cargarTodo();
          alert(`¡Lote agregado con éxito!\n- Envases agregados: ${cantLote}\n- Nuevo Stock Total: ${nuevoStockTotal}\n- Costo promedio por envase: S/ ${nuevoCostoUnitario.toFixed(2)}`);
          if (errorMovimiento) alert('El lote se agregó, pero no se registró en el historial. Ejecuta database/inventario-movimientos.sql.');
        }
        return;
      }

      const cantidadStr = prompt(`¿Cuántas botellas/unidades deseas sumar al stock de "${producto.nombre}"?`);
      if (!cantidadStr || isNaN(cantidadStr) || parseInt(cantidadStr) <= 0) return;

      const precioBotellaStr = prompt(`Costo Comprado en S/ (deja en blanco para mantener S/ ${parseFloat(producto.precio || 0).toFixed(2)}):`, producto.precio);
      let nuevoPrecio = parseFloat(producto.precio || 0);
      if (precioBotellaStr && !isNaN(precioBotellaStr) && parseFloat(precioBotellaStr) >= 0) {
        nuevoPrecio = parseFloat(precioBotellaStr);
      }

      const pvpStr = prompt(`Precio Sugerido de Venta (PVP) en S/ (deja en blanco para mantener S/ ${parseFloat(producto.precio_sugerido || 0).toFixed(2)}):`, producto.precio_sugerido);
      let nuevoPVP = parseFloat(producto.precio_sugerido || 0);
      if (pvpStr && !isNaN(pvpStr) && parseFloat(pvpStr) >= 0) {
        nuevoPVP = parseFloat(pvpStr);
      }

      const nuevoStock = producto.stock + parseInt(cantidadStr);
      const { error } = await client.from('productos').update({ 
        stock: nuevoStock, 
        precio: nuevoPrecio,
        precio_sugerido: nuevoPVP 
      }).eq('id', id);

      if (error) alert('Error al actualizar stock: ' + error.message);
      else {
        const cantidadAñadida = parseInt(cantidadStr);
        const errorMovimiento = await registrarMovimientoInventario({
          producto_id: String(producto.id),
          producto_nombre: producto.nombre,
          producto_tipo: producto.tipo,
          producto_tamano: producto.tamano,
          tipo_movimiento: 'compra',
          cantidad: cantidadAñadida,
          ubicacion_destino: producto.ubicacion_stock,
          costo_unitario: nuevoPrecio,
          costo_total: nuevoPrecio * cantidadAñadida
        });
        alert(`¡Stock actualizado! Nuevo total: ${nuevoStock} unidades.`);
        if (errorMovimiento) alert('El stock se actualizó, pero no se registró en el historial. Ejecuta database/inventario-movimientos.sql.');
        cargarTodo();
      }
    }

    // Suma un frasco abierto completo a una fila existente. A diferencia de
    // sumarStockOLote, también incrementa los mililitros disponibles para que
    // las alertas y el stock de decants sigan siendo exactos.
    async function agregarFrascoAbierto(id) {
      if (!esAdmin()) return alert('Acceso denegado: Solo los administradores pueden modificar el inventario.');
      const producto = listaProductos.find(p => String(p.id) === String(id) && p.tipo === 'Perfume para Decant');
      if (!producto) return alert('No se encontró el perfume abierto. Actualiza el inventario e inténtalo de nuevo.');

      const mlPorFrasco = parseInt(producto.tamano) || 100;
      const stockAnterior = Math.max(0, Number(producto.stock) || 0);
      const mlAnterior = Math.max(0, Number(producto.ml_restantes ?? (stockAnterior * mlPorFrasco)) || 0);
      const ubicacion = producto.ubicacion_stock || 'Tienda Local';
      if (!confirm(`¿Agregar 1 frasco abierto de "${producto.nombre}" en ${ubicacion}?\n\nSe sumarán ${mlPorFrasco} ml al contenido disponible.`)) return;

      const { error } = await client.from('productos').update({
        stock: stockAnterior + 1,
        ml_restantes: mlAnterior + mlPorFrasco
      }).eq('id', id);
      if (error) return alert('No se pudo agregar el frasco abierto: ' + error.message);

      const errorMovimiento = await registrarMovimientoInventario({
        producto_id: String(producto.id),
        producto_nombre: producto.nombre,
        producto_tipo: producto.tipo,
        producto_tamano: producto.tamano,
        tipo_movimiento: 'compra',
        cantidad: 1,
        ubicacion_destino: ubicacion,
        costo_unitario: Number(producto.precio) || 0,
        costo_total: Number(producto.precio) || 0
      });
      if (errorMovimiento) alert('El frasco se agregó, pero no se registró en el historial de inventario. Ejecuta database/inventario-movimientos.sql.');
      else alert(`Se agregó 1 frasco abierto de "${producto.nombre}" en ${ubicacion}. Ahora hay ${Math.round(mlAnterior + mlPorFrasco)} ml disponibles.`);
      cargarTodo();
    }

    // Rellena el campo de medición con una fracción del frasco. No guarda nada:
    // el administrador confirma con "Guardar medición" para evitar toques accidentales.
    function ponerMlMedicion(campoId, ml) {
      const campo = document.getElementById(campoId);
      if (!campo) return;
      campo.value = String(Math.max(0, Math.round(Number(ml) || 0)));
      campo.focus?.();
    }

    // Corrige los mililitros reales de un frasco abierto. Es la forma práctica de
    // que el inventario deje de acumular diferencias entre lo vendido y lo que
    // realmente queda en la botella (por ejemplo, 2 ml registrados y ~25 ml reales).
    async function ajustarMlFrascoAbierto(id, campoId) {
      if (!usuarioActual) return alert('Inicia sesión para registrar la medición.');
      const fila = listaProductos.find(p => String(p.id) === String(id) && p.tipo === 'Perfume para Decant');
      if (!fila) return alert('No se encontró el frasco abierto. Actualiza el inventario e inténtalo de nuevo.');

      const campo = document.getElementById(campoId);
      const valorCampo = String(campo?.value ?? '').trim();
      if (!valorCampo) return alert('Escribe la cantidad de ml que mediste en el frasco.');
      const capacidad = Math.max(1, parseInt(fila.tamano) || 100);
      const stockFila = Math.max(0, Number(fila.stock) || 0);
      const maxMl = capacidad * Math.max(1, stockFila);
      const mlAnterior = Math.max(0, Number(fila.ml_restantes ?? (stockFila * capacidad)) || 0);
      const mlNuevo = Math.round(Number(valorCampo) * 100) / 100;
      if (!Number.isFinite(mlNuevo) || mlNuevo < 0) return alert('Escribe una cantidad de ml válida (0 o más).');
      if (mlNuevo > maxMl) return alert(`El máximo para esta fila es ${maxMl} ml (${Math.max(1, stockFila)} × ${capacidad} ml). Si el frasco está más lleno, revisa la capacidad o crea una fila nueva.`);
      if (Math.abs(mlNuevo - mlAnterior) < 0.01) return alert('La medición ya está al día: no hay diferencias por guardar.');

      const diferencia = Math.round((mlNuevo - mlAnterior) * 100) / 100;
      const nuevoStock = mlNuevo > 0 ? Math.max(1, stockFila) : 0;
      const ubicacion = fila.ubicacion_stock || 'Tienda Local';
      const textoMl = valor => `${Math.round(valor * 10) / 10} ml`;
      const signo = diferencia > 0 ? '+' : '';
      const adminUsuario = esAdmin();
      const pregunta = adminUsuario
        ? `¿Guardar la medición real de "${fila.nombre}" en ${ubicacion}?`
        : `¿Enviar la medición de "${fila.nombre}" en ${ubicacion} para aprobación?`;
      if (!confirm(`${pregunta}\n\nAntes: ${textoMl(mlAnterior)}\nAhora: ${textoMl(mlNuevo)}\nDiferencia: ${signo}${textoMl(diferencia)}\n\n${adminUsuario ? 'Los próximos decants se descontarán desde este valor.' : 'El cambio se aplicará recién cuando un administrador lo apruebe.'}`)) return;

      // Los vendedores no aplican el cambio: lo dejan en la bandeja de solicitudes.
      if (!adminUsuario) {
        const { error } = await peticionConLimite(
          client.from('solicitudes_medicion_ml').insert([{
            producto_id: fila.id,
            producto_nombre: fila.nombre,
            producto_tamano: fila.tamano || null,
            ubicacion,
            ml_anterior: mlAnterior,
            ml_solicitado: mlNuevo,
            stock_anterior: stockFila,
            stock_solicitado: nuevoStock,
            estado: 'pendiente',
            solicitado_por: usuarioActual.email
          }]).select('id').single(),
          20000,
          'La conexión tardó demasiado al enviar la solicitud.'
        );
        if (error) return alert('No se pudo enviar la solicitud: ' + error.message + '\n\nAvisa al administrador para ejecutar database/solicitudes-medicion-ml.sql.');
        alert('Solicitud enviada. Un administrador debe aprobarla antes de que la medición se aplique.');
        try {
          await cargarSolicitudes();
          actualizarBadgeSolicitudes().catch(() => {});
        } catch (_) {}
        return;
      }

      let consulta = client.from('productos')
        .update({ ml_restantes: mlNuevo, stock: nuevoStock })
        .eq('id', id);
      consulta = fila.ml_restantes == null
        ? consulta.is('ml_restantes', null)
        : consulta.eq('ml_restantes', fila.ml_restantes).eq('stock', fila.stock);
      const { data: actualizado, error } = await consulta.select('id').maybeSingle();
      if (error) return alert('No se pudo guardar la medición: ' + error.message);
      if (!actualizado) return alert('El inventario cambió mientras medías. Vuelve a abrir la ficha y registra la medición otra vez.');

      const errorMovimiento = await registrarMovimientoInventario({
        producto_id: String(fila.id),
        producto_nombre: fila.nombre,
        producto_tipo: fila.tipo,
        producto_tamano: fila.tamano,
        tipo_movimiento: 'ajuste',
        cantidad: Math.max(1, Math.round(Math.abs(diferencia))),
        ubicacion_destino: ubicacion,
        costo_unitario: 0,
        costo_total: 0
      });
      if (errorMovimiento) {
        alert('La medición se guardó, pero no se registró en el historial. Ejecuta database/inventario-ajuste-ml.sql para dejar el rastro de los ajustes.');
      } else {
        alert(`Medición guardada: ${textoMl(mlNuevo)} en ${ubicacion}.`);
      }
      try {
        await cargarTodo();
        // Refresca la ficha abierta para que el encabezado y los totales muestren
        // de inmediato la medición nueva, sin tener que cerrar y volver a entrar.
        const modal = document.getElementById('modalDetalleInventario');
        if (modal && !modal.classList.contains('hidden')) {
          const idx = gruposAbiertosInventario.findIndex(g => g.esGrupoAbierto
            && UBICACIONES_INVENTARIO.some(u => (g.porUbicacion[u]?.filas || []).some(f => String(f.id) === String(id))));
          if (idx >= 0) abrirModalInventario('grupo', idx);
        }
      } catch (_) {
        // La medición ya quedó guardada; una recarga fallida no debe revertirla.
      }
    }

    async function actualizarBadgeSolicitudes() {
      const badge = document.getElementById('badgeSolicitudes');
      if (!badge || !usuarioActual) return;
      try {
        const data = await leerLista('solicitudes-pendientes', () => client.from('solicitudes_medicion_ml').select('id').eq('estado', 'pendiente'), 30000);
        const total = (data || []).length;
        badge.textContent = String(total);
        badge.classList.toggle('hidden', total === 0);
      } catch (_) {
        badge.classList.add('hidden');
      }
    }

    async function cargarSolicitudes() {
      const resumen = document.getElementById('solicitudesResumen');
      if (!usuarioActual) return;
      try {
        const data = await leerLista('solicitudes-medicion', () => client.from('solicitudes_medicion_ml')
          .select(SOLICITUDES_COLUMNAS)
          .order('solicitado_en', { ascending: false })
          .order('id', { ascending: false }));
        solicitudesMedicion = data || [];
      } catch (error) {
        solicitudesMedicion = [];
        if (resumen) resumen.textContent = 'No se pudieron cargar las solicitudes. Ejecuta database/solicitudes-medicion-ml.sql en Supabase.';
        console.warn('No se pudieron cargar las solicitudes de medición:', error);
        return;
      }
      renderizarSolicitudes();
      const pendientes = solicitudesMedicion.filter(s => s.estado === 'pendiente').length;
      const badge = document.getElementById('badgeSolicitudes');
      if (badge) {
        badge.textContent = String(pendientes);
        badge.classList.toggle('hidden', pendientes === 0);
      }
    }

    function renderizarSolicitudes() {
      const cont = document.getElementById('listaSolicitudes');
      const resumen = document.getElementById('solicitudesResumen');
      if (!cont || !resumen) return;
      const contar = estado => solicitudesMedicion.filter(s => s.estado === estado).length;
      const pendientes = contar('pendiente');
      resumen.innerHTML = `<strong>${pendientes}</strong> ${pendientes === 1 ? 'pendiente' : 'pendientes'} · ${contar('aprobada')} aprobadas · ${contar('rechazada')} rechazadas`;
      if (!solicitudesMedicion.length) {
        cont.innerHTML = `<p class="empty-msg">${esAdmin() ? 'No hay solicitudes de medición todavía.' : 'Todavía no enviaste solicitudes de medición.'}</p>`;
        return;
      }
      cont.innerHTML = solicitudesMedicion.map(solicitud => {
        const estado = ['pendiente', 'aprobada', 'rechazada'].includes(solicitud.estado) ? solicitud.estado : 'pendiente';
        const etiqueta = { pendiente: 'Pendiente', aprobada: 'Aprobada', rechazada: 'Rechazada' }[estado];
        const clase = { pendiente: 'aviso', aprobada: 'ok', rechazada: 'peligro' }[estado];
        const mlAnterior = Math.round((Number(solicitud.ml_anterior) || 0) * 10) / 10;
        const mlSolicitado = Math.round((Number(solicitud.ml_solicitado) || 0) * 10) / 10;
        const diferencia = Math.round((mlSolicitado - mlAnterior) * 10) / 10;
        const signo = diferencia > 0 ? '+' : '';
        const fecha = solicitud.solicitado_en ? new Date(solicitud.solicitado_en).toLocaleString('es-PE') : '';
        const revision = estado !== 'pendiente' && solicitud.revisado_por
          ? `<p class="solicitud-revision">${estado === 'aprobada' ? 'Aprobada' : 'Rechazada'} por ${escaparHTML(solicitud.revisado_por)}${solicitud.revisado_en ? ` · ${new Date(solicitud.revisado_en).toLocaleString('es-PE')}` : ''}</p>`
          : '';
        const motivo = estado === 'rechazada' && solicitud.motivo_rechazo
          ? `<p class="solicitud-motivo">Motivo: ${escaparHTML(solicitud.motivo_rechazo)}</p>`
          : '';
        const acciones = esAdmin() && estado === 'pendiente'
          ? `<div class="solicitud-acciones">
              <button type="button" class="btn-add" onclick="aprobarSolicitudMedicion(${solicitud.id})">✅ Aprobar y aplicar</button>
              <button type="button" class="btn-del" onclick="rechazarSolicitudMedicion(${solicitud.id})">🚫 Rechazar</button>
            </div>`
          : '';
        return `<article class="solicitud-card estado-${estado}">
          <div class="solicitud-head">
            <strong>${escaparHTML(solicitud.producto_nombre || 'Perfume')}</strong>
            <span class="solicitud-badge ${clase}">${etiqueta}</span>
          </div>
          <p class="solicitud-detalle">${escaparHTML(solicitud.ubicacion || 'Sin ubicación')}${solicitud.producto_tamano ? ` · ${escaparHTML(solicitud.producto_tamano)}` : ''}</p>
          <p class="solicitud-ml"><span>${mlAnterior} ml</span> → <strong>${mlSolicitado} ml</strong> <small>(${signo}${diferencia} ml)</small></p>
          <p class="solicitud-meta">Solicitado por ${escaparHTML(solicitud.solicitado_por || '—')}${fecha ? ` · ${fecha}` : ''}</p>
          ${revision}${motivo}${acciones}
        </article>`;
      }).join('');
    }

    async function aprobarSolicitudMedicion(id) {
      if (!esAdmin()) return alert('Acceso denegado: Solo los administradores pueden aprobar solicitudes.');
      const solicitud = solicitudesMedicion.find(s => Number(s.id) === Number(id));
      if (!solicitud) return alert('No se encontró la solicitud. Actualiza la lista e inténtalo de nuevo.');
      if (solicitud.estado !== 'pendiente') return alert('Esta solicitud ya fue revisada.');

      const { data: producto, error } = await peticionConLimite(
        client.from('productos').select('ml_restantes,stock,tamano').eq('id', solicitud.producto_id).single(),
        20000,
        'La conexión tardó demasiado al leer el perfume. Inténtalo de nuevo.'
      );
      if (error || !producto) return alert('No se pudo leer el perfume para aplicar la medición: ' + (error?.message || 'No existe.'));
      const mlActual = Math.max(0, Number(producto.ml_restantes ?? (Number(producto.stock) * (parseInt(producto.tamano) || 100))) || 0);
      if (Math.abs(mlActual - Number(solicitud.ml_anterior)) > 0.01) {
        const continuar = confirm(`El frasco cambió desde la solicitud.\n\nCuando se pidió: ${Number(solicitud.ml_anterior)} ml\nAhora: ${mlActual} ml\nSe aplicará: ${Number(solicitud.ml_solicitado)} ml\n\n¿Aplicar igual la medición solicitada?`);
        if (!continuar) return;
      }

      const mlNuevo = Number(solicitud.ml_solicitado);
      const stockNuevo = mlNuevo > 0 ? Math.max(1, Number(producto.stock) || 1) : 0;
      const { error: errorProducto } = await peticionConLimite(
        client.from('productos').update({ ml_restantes: mlNuevo, stock: stockNuevo }).eq('id', solicitud.producto_id),
        20000,
        'La conexión tardó demasiado al aplicar la medición.'
      );
      if (errorProducto) return alert('No se pudo aplicar la medición: ' + errorProducto.message);

      const { data: revisada, error: errorSolicitud } = await client.from('solicitudes_medicion_ml')
        .update({ estado: 'aprobada', revisado_por: usuarioActual.email, revisado_en: new Date().toISOString() })
        .eq('id', solicitud.id).eq('estado', 'pendiente').select('id').maybeSingle();
      if (errorSolicitud) alert('La medición se aplicó, pero no se pudo marcar la solicitud como aprobada: ' + errorSolicitud.message);
      else if (!revisada) alert('La medición se aplicó, pero la solicitud ya había sido revisada por otro administrador.');

      if (!errorSolicitud && revisada) {
        const errorMovimiento = await registrarMovimientoInventario({
          producto_id: String(solicitud.producto_id),
          producto_nombre: solicitud.producto_nombre,
          producto_tipo: 'Perfume para Decant',
          producto_tamano: solicitud.producto_tamano,
          tipo_movimiento: 'ajuste',
          cantidad: Math.max(1, Math.round(Math.abs(mlNuevo - mlActual))),
          ubicacion_destino: solicitud.ubicacion,
          costo_unitario: 0,
          costo_total: 0
        });
        if (errorMovimiento) alert('La medición se aplicó, pero no se registró en el historial. Ejecuta database/inventario-ajuste-ml.sql.');
      }

      datos.privateCache.clear();
      try { await cargarTodo(); } catch (_) {}
      await cargarSolicitudes();
      mostrarAviso('Solicitud aprobada. La medición ya está aplicada.', 'success');
    }

    async function rechazarSolicitudMedicion(id) {
      if (!esAdmin()) return alert('Acceso denegado: Solo los administradores pueden rechazar solicitudes.');
      const solicitud = solicitudesMedicion.find(s => Number(s.id) === Number(id));
      if (!solicitud) return alert('No se encontró la solicitud. Actualiza la lista e inténtalo de nuevo.');
      if (solicitud.estado !== 'pendiente') return alert('Esta solicitud ya fue revisada.');
      const motivo = typeof prompt === 'function'
        ? prompt(`Motivo del rechazo de "${solicitud.producto_nombre}" (opcional):`, '')
        : '';
      if (motivo === null) return;
      const { data: revisada, error } = await client.from('solicitudes_medicion_ml')
        .update({
          estado: 'rechazada',
          revisado_por: usuarioActual.email,
          revisado_en: new Date().toISOString(),
          motivo_rechazo: String(motivo || '').trim() || null
        })
        .eq('id', solicitud.id).eq('estado', 'pendiente').select('id').maybeSingle();
      if (error) return alert('No se pudo rechazar la solicitud: ' + error.message);
      if (!revisada) return alert('La solicitud ya había sido revisada por otro administrador.');
      datos.privateCache.clear();
      await cargarSolicitudes();
      mostrarAviso('Solicitud rechazada. El inventario no cambió.', 'success');
    }

    async function agregarCantidadPerfumeSellado(id, campoId = `cantidadAgregarSellado-${id}`, costoId = null) {
      if (!esAdmin()) return alert('Acceso denegado: Solo los administradores pueden modificar el inventario.');
      const producto = listaProductos.find(p => String(p.id) === String(id) && p.tipo === 'Perfume Sellado');
      const campoCantidad = document.getElementById(campoId);
      const campoCosto = costoId ? document.getElementById(costoId) : null;
      if (!producto || !campoCantidad || !campoCosto) return alert('No se encontró el perfume o los datos de compra. Actualiza el inventario e inténtalo de nuevo.');
      const cantidad = Number(campoCantidad.value);
      if (!Number.isInteger(cantidad) || cantidad < 1) return alert('Ingresa una cantidad entera mayor que cero.');
      if (!campoCosto.value.trim()) return alert('Ingresa el costo de compra por botella.');
      const costoNuevo = Number(campoCosto.value);
      if (!Number.isFinite(costoNuevo) || costoNuevo < 0) return alert('Ingresa un costo de compra válido por botella.');
      // La compra siempre entra a Tienda Local; desde ahí se abastecen los carros.
      const filasLocal = listaProductos.filter(p => p.tipo === 'Perfume Sellado'
        && p.nombre === producto.nombre
        && (p.tamano || '100ml') === (producto.tamano || '100ml')
        && (p.ubicacion_stock || 'Tienda Local') === 'Tienda Local');
      const stockLocal = filasLocal.reduce((total, p) => total + Math.max(0, Number(p.stock) || 0), 0);
      const valorLocal = filasLocal.reduce((total, p) => total + Math.max(0, Number(p.stock) || 0) * Math.max(0, Number(p.precio) || 0), 0);
      const costoPromedio = (valorLocal + cantidad * costoNuevo) / (stockLocal + cantidad);
      const filaLocal = filasLocal.find(p => String(p.id) === String(id)) || filasLocal[0] || null;
      const stockFilaLocal = filaLocal ? Math.max(0, Number(filaLocal.stock) || 0) : 0;

      let idDestino = filaLocal ? filaLocal.id : null;
      if (filaLocal) {
        const { data, error } = await client.from('productos')
          .update({ stock: stockFilaLocal + cantidad, precio: costoPromedio })
          .eq('id', filaLocal.id).eq('stock', stockFilaLocal).select('id').maybeSingle();
        if (error || !data) return alert('No se pudo registrar la compra. Actualiza el inventario e inténtalo de nuevo.' + (error?.message ? ` ${error.message}` : ''));
      } else {
        const { data, error } = await client.from('productos').insert([{
          nombre: producto.nombre,
          tipo: 'Perfume Sellado',
          tamano: producto.tamano,
          precio: costoNuevo,
          precio_sugerido: producto.precio_sugerido,
          precio_decant_3ml: producto.precio_decant_3ml,
          precio_decant_5ml: producto.precio_decant_5ml,
          precio_decant_10ml: producto.precio_decant_10ml,
          precio_decant_30ml: producto.precio_decant_30ml,
          stock: cantidad,
          ubicacion_stock: 'Tienda Local',
          ml_restantes: null,
          imagen_url: producto.imagen_url,
          audio_url: producto.audio_url || null
        }]).select('id').single();
        if (error || !data) return alert('No se pudo registrar la compra en Tienda Local. Actualiza el inventario e inténtalo de nuevo.' + (error?.message ? ` ${error.message}` : ''));
        idDestino = data.id;
      }

      const idsOtrasLocal = filasLocal.filter(p => String(p.id) !== String(idDestino)).map(p => p.id);
      if (idsOtrasLocal.length) {
        const { error: errorCosto } = await client.from('productos').update({ precio: costoPromedio }).in('id', idsOtrasLocal);
        if (errorCosto) {
          if (filaLocal) await client.from('productos').update({ stock: stockFilaLocal, precio: filaLocal.precio }).eq('id', filaLocal.id);
          else if (idDestino) await client.from('productos').delete().eq('id', idDestino);
          return alert('No se pudo aplicar el costo promedio. Se revirtió el ingreso de stock; inténtalo de nuevo. ' + errorCosto.message);
        }
      }

      const errorMovimiento = await registrarMovimientoInventario({
        producto_id: String(producto.id),
        producto_nombre: producto.nombre,
        producto_tipo: producto.tipo,
        producto_tamano: producto.tamano,
        tipo_movimiento: 'compra',
        cantidad,
        ubicacion_destino: 'Tienda Local',
        costo_unitario: costoNuevo,
        costo_total: costoNuevo * cantidad
      });
      if (errorMovimiento) console.warn('No se guardó el historial de compra:', errorMovimiento);

      const filasLocalActualizadas = filasLocal.map(p => ({
        ...p,
        stock: String(p.id) === String(idDestino) ? stockFilaLocal + cantidad : p.stock,
        precio: costoPromedio
      }));
      if (!filaLocal) {
        filasLocalActualizadas.push({
          id: idDestino,
          nombre: producto.nombre,
          tipo: 'Perfume Sellado',
          tamano: producto.tamano,
          precio: costoPromedio,
          stock: cantidad,
          ml_restantes: null,
          ubicacion_stock: 'Tienda Local'
        });
      }
      const productoParaAbastecer = {
        ...producto,
        id: idDestino,
        tipo: 'Perfume Sellado',
        precio: costoPromedio,
        stock: filasLocalActualizadas.reduce((total, p) => total + Math.max(0, Number(p.stock) || 0), 0),
        ubicacion_stock: 'Tienda Local',
        ml_restantes: null
      };
      void cargarTodo();
      mostrarAviso(`Compra registrada: ${cantidad} ${cantidad === 1 ? 'frasco' : 'frascos'} de "${producto.nombre}" en Tienda Local. Ahora puedes abastecer los carros.`, 'success');
      if (errorMovimiento) mostrarAviso('La compra se guardó, pero no el historial. Ejecuta database/inventario-movimientos.sql.', 'error');
      cerrarModalInventario();
      abrirModalAbastecerProducto(productoParaAbastecer, filasLocalActualizadas);
    }

    async function editarPreciosDecant(id) {
      if (!esAdmin()) return alert('Acceso denegado: Solo los administradores pueden editar precios.');
      const producto = listaProductos.find(p => String(p.id) === String(id) && p.tipo === 'Perfume Sellado');
      if (!producto) return alert('No se encontró el perfume. Actualiza el inventario e inténtalo de nuevo.');
      const tamaños = ['3ml', '5ml', '10ml', '30ml'];
      const precios = {};
      for (const tamano of tamaños) {
        const columna = `precio_decant_${tamano}`;
        const actual = producto[columna] === null || producto[columna] === undefined ? '' : producto[columna];
        const entrada = prompt(`Precio de decant ${tamano} para "${producto.nombre}" (S/):\nDeja vacío si no ofreces este tamaño.`, actual);
        if (entrada === null) return;
        if (entrada.trim() === '') {
          precios[columna] = null;
          continue;
        }
        const valor = Number(entrada);
        if (!Number.isFinite(valor) || valor < 0) return alert(`Ingresa un precio válido para ${tamano}.`);
        precios[columna] = valor;
      }
      const { error } = await client.from('productos').update(precios)
        .eq('nombre', producto.nombre).eq('tamano', producto.tamano)
        .in('tipo', ['Perfume Sellado', 'Perfume para Decant']);
      if (error) return alert('No se pudieron actualizar los precios de decant: ' + error.message);
      alert(`Precios de decant actualizados para "${producto.nombre}".`);
      cargarTodo();
    }

    async function abrirPerfumeSellado(idSellado, ubicacionForzada = null) {
      const llaveApertura = String(idSellado);
      if (aperturasEnProceso.has(llaveApertura)) return;
      const perfumeSelladoObj = listaProductos.find(p => p.id === idSellado);
      if (!perfumeSelladoObj || perfumeSelladoObj.stock < 1) return alert('No hay stock disponible para abrir.');
      aperturasEnProceso.add(llaveApertura);
      try {
        let ubicacion = ubicacionForzada && UBICACIONES_INVENTARIO.includes(ubicacionForzada) ? ubicacionForzada : null;
        if (!ubicacion) {
          const ubicacionElegida = prompt(`¿Dónde estará el frasco abierto de "${perfumeSelladoObj.nombre}"?\n\n1. Tienda Local\n2. Alpha Móvil 1\n3. Alpha Móvil 2\n4. Barbería`, '1');
          if (ubicacionElegida === null) return;
          const opcionesUbicacion = { '1': 'Tienda Local', '2': 'Alpha Móvil 1', '3': 'Alpha Móvil 2', '4': 'Barbería' };
          ubicacion = opcionesUbicacion[ubicacionElegida.trim()] || null;
          if (!ubicacion) return alert('Selecciona 1, 2, 3 o 4 para elegir una ubicación válida.');
        }

        const stockAnterior = Number(perfumeSelladoObj.stock);
        const nuevoStockSellado = stockAnterior - 1;
        const { data: selladoActualizado, error: err1 } = await client.from('productos').update({ stock: nuevoStockSellado })
          .eq('id', idSellado).eq('stock', stockAnterior).select('id').maybeSingle();
        if (err1) return alert('Error al actualizar stock sellado: ' + err1.message);
        if (!selladoActualizado) return alert('El stock cambió mientras abrías el perfume. Actualiza el inventario y vuelve a intentarlo.');

        const mlInicial = parseInt(perfumeSelladoObj.tamano) || 100;
        const { error: errOpen } = await client.from('productos').insert([{
          nombre: perfumeSelladoObj.nombre,
          tipo: 'Perfume para Decant',
          tamano: perfumeSelladoObj.tamano || '100ml',
          precio: perfumeSelladoObj.precio,
          precio_sugerido: perfumeSelladoObj.precio_sugerido,
          precio_decant_3ml: perfumeSelladoObj.precio_decant_3ml,
          precio_decant_5ml: perfumeSelladoObj.precio_decant_5ml,
          precio_decant_10ml: perfumeSelladoObj.precio_decant_10ml,
          precio_decant_30ml: perfumeSelladoObj.precio_decant_30ml,
          stock: 1,
          ubicacion_stock: ubicacion,
          ml_restantes: mlInicial,
          imagen_url: perfumeSelladoObj.imagen_url,
          audio_url: perfumeSelladoObj.audio_url || null
        }]);
        if (errOpen) {
          await client.from('productos').update({ stock: stockAnterior }).eq('id', idSellado).eq('stock', nuevoStockSellado);
          return alert('No se pudo registrar el frasco abierto: ' + errOpen.message + '. Ejecuta primero la migración SQL indicada.');
        }

        const errorApertura = await registrarMovimientoInventario({
        producto_id: String(idSellado), producto_nombre: perfumeSelladoObj.nombre,
        producto_tipo: 'Perfume Sellado', producto_tamano: perfumeSelladoObj.tamano || '100ml',
        tipo_movimiento: 'apertura', cantidad: 1,
        ubicacion_origen: perfumeSelladoObj.ubicacion_stock || 'Tienda Local', ubicacion_destino: ubicacion
        });

        alert(`¡"${perfumeSelladoObj.nombre}" se abrió correctamente! Quedan ${nuevoStockSellado} sellados.`);
        if (errorApertura) alert('La apertura se realizó, pero no quedó en el historial del cierre. Ejecuta database/cierres-inventario.sql.');
        cargarTodo();
      } finally {
        aperturasEnProceso.delete(llaveApertura);
      }
    }

    async function editarProducto(id) {
      if (!esAdmin()) return alert('Acceso denegado: Solo los administradores pueden editar productos.');

      const prod = listaProductos.find(p => p.id === id);
      if (!prod) return;

      const nuevoNombre = prompt("Editar nombre:", prod.nombre);
      if (nuevoNombre === null) return;

      const nuevoStockStr = prompt("Editar stock actual:", prod.stock);
      if (nuevoStockStr === null) return;
      const nuevoStock = parseInt(nuevoStockStr);

      const nuevoPrecioStr = prompt("Editar costo comprado (S/):", prod.precio);
      if (nuevoPrecioStr === null) return;
      const nuevoPrecio = parseFloat(nuevoPrecioStr);

      const nuevoPVPStr = prompt("Editar precio sugerido PVP (S/):", prod.precio_sugerido);
      if (nuevoPVPStr === null) return;
      const nuevoPVP = parseFloat(nuevoPVPStr);

      const nuevaImagen = prompt("Editar URL de imagen:", prod.imagen_url || "");
      if (nuevaImagen === null) return;

      if (isNaN(nuevoStock) || isNaN(nuevoPrecio) || isNaN(nuevoPVP)) {
        return alert("Por favor ingresa valores numéricos válidos.");
      }

      // El nombre y el PVP son de la fragancia: se sincronizan en TODAS sus filas
      // (lotes y ubicaciones) para que ALPHA Store muestre el precio editado.
      const claveFragancia = normalizarTexto(prod.nombre).replace(/\s+/g, ' ').trim();
      const idsFragancia = listaProductos.filter(p => ['Perfume Sellado', 'Perfume para Decant'].includes(p.tipo)
        && normalizarTexto(p.nombre).replace(/\s+/g, ' ').trim() === claveFragancia).map(p => p.id);
      const { error: errorFragancia } = await client.from('productos').update({
        nombre: nuevoNombre.trim(),
        precio_sugerido: nuevoPVP
      }).in('id', idsFragancia.length ? idsFragancia : [id]);

      // El stock, el costo y la imagen son de esta fila específica (lote/ubicación).
      const { error } = await client.from('productos').update({
        stock: nuevoStock,
        precio: nuevoPrecio,
        imagen_url: nuevaImagen.trim() || null
      }).eq('id', id);

      if (error || errorFragancia) alert('Error al editar producto: ' + (error || errorFragancia).message);
      else {
        alert(`¡Producto actualizado correctamente! Precio sincronizado en ${Math.max(idsFragancia.length, 1)} fila(s) del perfume.`);
        cargarTodo();
      }
    }

    function abrirModalImagenProducto(id) {
      if (!esAdmin()) return alert('Solo los administradores pueden cambiar imágenes.');
      if (edicionImagenProducto?.guardando) return;
      const producto = listaProductos.find(p => Number(p.id) === Number(id));
      if (!producto) return;
      cerrarModalImagenProducto();
      const clave = normalizarTexto(producto.nombre).replace(/\s+/g, ' ').trim();
      const ids = listaProductos.filter(p => ['Perfume Sellado', 'Perfume para Decant'].includes(p.tipo)
        && normalizarTexto(p.nombre).replace(/\s+/g, ' ').trim() === clave).map(p => p.id);
      if (!ids.length) return;
      edicionImagenProducto = { producto, ids, archivo: null, previewUrl: null, guardando: false };
      document.getElementById('formImagenProducto').reset();
      document.getElementById('nombreImagenProducto').textContent = producto.nombre;
      document.getElementById('previewImagenProducto').src = producto.imagen_url || IMG_DEFAULT;
      document.getElementById('estadoImagenProducto').textContent = '';
      document.getElementById('btnGuardarImagenProducto').disabled = true;
      cerrarModalInventario();
      document.getElementById('modalImagenProducto').classList.remove('hidden');
      document.getElementById('archivoImagenProducto').focus();
    }

    function cerrarModalImagenProducto() {
      if (edicionImagenProducto?.guardando) return;
      const modal = document.getElementById('modalImagenProducto');
      const estabaAbierto = !modal.classList.contains('hidden');
      if (edicionImagenProducto?.previewUrl) URL.revokeObjectURL(edicionImagenProducto.previewUrl);
      edicionImagenProducto = null;
      modal.classList.add('hidden');
      if (estabaAbierto) document.getElementById('inputBusqueda').focus();
    }

    document.getElementById('modalImagenProducto').addEventListener('keydown', event => {
      if (event.key === 'Escape') cerrarModalImagenProducto();
      if (event.key !== 'Tab') return;
      const controles = Array.from(event.currentTarget.querySelectorAll('button:not(:disabled), input:not(:disabled)'));
      const primero = controles[0];
      const ultimo = controles[controles.length - 1];
      if (event.shiftKey && document.activeElement === primero) {
        event.preventDefault();
        ultimo?.focus();
      } else if (!event.shiftKey && document.activeElement === ultimo) {
        event.preventDefault();
        primero?.focus();
      }
    });

    async function previsualizarImagenProducto() {
      const edicion = edicionImagenProducto;
      if (!edicion || edicion.guardando) return;
      const archivo = document.getElementById('archivoImagenProducto').files[0];
      const estado = document.getElementById('estadoImagenProducto');
      const boton = document.getElementById('btnGuardarImagenProducto');
      edicion.archivo = null;
      boton.disabled = true;
      estado.textContent = '';
      if (edicion.previewUrl) URL.revokeObjectURL(edicion.previewUrl);
      edicion.previewUrl = null;
      document.getElementById('previewImagenProducto').src = edicion.producto.imagen_url || IMG_DEFAULT;
      if (!archivo) return;
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(archivo.type)) {
        estado.textContent = 'Selecciona una imagen JPG, PNG o WebP.';
        return;
      }
      if (archivo.size > 5 * 1024 * 1024) {
        estado.textContent = 'La imagen debe pesar como máximo 5 MB.';
        return;
      }
      const previewUrl = URL.createObjectURL(archivo);
      edicion.previewUrl = previewUrl;
      const imagen = new Image();
      imagen.src = previewUrl;
      try {
        await imagen.decode();
        if (edicionImagenProducto !== edicion || edicion.previewUrl !== previewUrl) return;
        edicion.archivo = archivo;
        document.getElementById('previewImagenProducto').src = previewUrl;
        boton.disabled = false;
        estado.textContent = 'Vista previa lista. Pulsa Guardar imagen para publicarla.';
      } catch (error) {
        if (edicionImagenProducto === edicion && edicion.previewUrl === previewUrl) {
          estado.textContent = 'No se pudo leer la imagen. Selecciona otro archivo.';
          URL.revokeObjectURL(previewUrl);
          edicion.previewUrl = null;
        }
      }
    }

    async function guardarImagenProducto() {
      const edicion = edicionImagenProducto;
      if (!esAdmin() || !edicion?.archivo || edicion.guardando) return;
      edicion.guardando = true;
      const controles = ['btnGuardarImagenProducto', 'cancelarImagenProducto', 'cerrarImagenProducto', 'archivoImagenProducto'];
      controles.forEach(id => { document.getElementById(id).disabled = true; });
      const estado = document.getElementById('estadoImagenProducto');
      estado.textContent = 'Guardando imagen…';
      const base = `${usuarioActual.id}/${crypto.randomUUID()}`;
      const ruta = base + '.full.jpg';
      const rutaMiniatura = base + '.thumb.jpg';
      const storage = client.storage.from(IMAGENES_CATALOGO_BUCKET);
      let imagenGuardada = false;
      try {
        const variantes = await datos.imageVariants(edicion.archivo);
        const { error: errorMiniatura } = await storage.upload(rutaMiniatura, variantes.thumb, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false });
        if (errorMiniatura) throw new Error('No se pudo subir la miniatura.');
        const { error: errorSubida } = await storage.upload(ruta, variantes.full, {
          contentType: 'image/jpeg', cacheControl: '31536000', upsert: false
        });
        if (errorSubida) await storage.remove([rutaMiniatura]);
        if (errorSubida) throw new Error('No se pudo subir la imagen: ' + errorSubida.message);
        const imagenUrl = storage.getPublicUrl(ruta).data.publicUrl;
        const { data, error } = await client.from('productos').update({ imagen_url: imagenUrl }).in('id', edicion.ids).select('id');
        if (error || !data?.length) {
          const { error: errorLimpieza } = await storage.remove([ruta, rutaMiniatura]);
          if (errorLimpieza) console.warn('No se pudo retirar la imagen sin asociar:', errorLimpieza);
          throw new Error('No se pudo asociar la imagen al perfume: ' + (error?.message || 'revisa tus permisos de edición.'));
        }
        imagenGuardada = true;
        const idsActualizados = new Set(data.map(p => Number(p.id)));
        listaProductos.forEach(p => { if (idsActualizados.has(Number(p.id))) p.imagen_url = imagenUrl; });
        renderizarStock();
        const perfumeSeleccionado = Number(document.getElementById('itemPerfume').value);
        if (idsActualizados.has(perfumeSeleccionado)) document.getElementById('prevImg').src = imagenUrl;
        if (data.length !== edicion.ids.length) {
          throw new Error('La imagen se guardó, pero algunos registros no pudieron actualizarse. Revisa tus permisos y vuelve a intentarlo.');
        }
        edicion.guardando = false;
        cerrarModalImagenProducto();
        mostrarAviso('Imagen actualizada. El catálogo público mostrará el cambio en un máximo de 30 segundos.');
      } catch (error) {
        estado.textContent = error.message || 'No se pudo guardar la imagen. Vuelve a intentarlo.';
        console.error('Error al cambiar la imagen del perfume:', error);
      } finally {
        edicion.guardando = false;
        controles.forEach(id => { document.getElementById(id).disabled = false; });
        if (imagenGuardada && edicionImagenProducto === edicion) renderizarStock();
      }
    }

    async function editarAudioProducto(id) {
      if (!esAdmin()) return alert('Acceso denegado: Solo los administradores pueden gestionar audios.');
      const producto = listaProductos.find(p => p.id === id);
      if (!producto) return;

      const selector = document.createElement('input');
      selector.type = 'file';
      selector.accept = 'audio/*';
      selector.addEventListener('change', async () => {
        const audioFile = selector.files[0];
        if (!audioFile) return;
        if (!audioFile.type.startsWith('audio/')) return alert('Selecciona un archivo de audio válido.');
        if (audioFile.size > 20 * 1024 * 1024) return alert('El audio debe pesar menos de 20 MB.');

        const extension = (audioFile.name.split('.').pop() || 'audio').toLowerCase().replace(/[^a-z0-9]/g, '');
        const rutaAudio = `${crypto.randomUUID()}.${extension || 'audio'}`;
        const { error: errorAudio } = await client.storage.from('catalogo-audios').upload(rutaAudio, audioFile, {
          contentType: audioFile.type,
          cacheControl: '3600',
          upsert: false
        });
        if (errorAudio) return alert('No se pudo subir el audio. Revisa la configuración de almacenamiento: ' + errorAudio.message);

        const audioUrl = client.storage.from('catalogo-audios').getPublicUrl(rutaAudio).data.publicUrl;
        const { error } = await client.from('productos').update({ audio_url: audioUrl }).eq('id', id);
        if (error) {
          await client.storage.from('catalogo-audios').remove([rutaAudio]);
          return alert('No se pudo asociar el audio al perfume: ' + error.message);
        }
        alert(`Audio actualizado para ${producto.nombre}.`);
        cargarTodo();
      });
      selector.click();
    }

    async function eliminarProducto(id, nombre) {
      if (!esAdmin()) return alert('Acceso denegado: Solo los administradores pueden eliminar productos.');

      const confirmar = confirm(`⚠️ ¿Confirmas que deseas ELIMINAR permanentemente el producto "${nombre}"?\n\nEsta acción no se puede deshacer.`);
      if (!confirmar) return;

      const { error } = await client.from('productos').delete().eq('id', id);
      if (error) alert('Error al eliminar producto: ' + error.message);
      else {
        alert(`El producto "${nombre}" ha sido eliminado del inventario.`);
        cargarTodo();
      }
    }

    async function marcarComoVacio(id, nombre, stockActual) {
      if (!esAdmin()) return alert('Acceso denegado: Solo los administradores pueden modificar el inventario.');
      if (stockActual <= 0) return alert(`"${nombre}" ya no tiene unidades disponibles.`);

      const producto = listaProductos.find(p => Number(p.id) === Number(id));
      const esAbierto = producto?.tipo === 'Perfume para Decant';
      const confirmar = confirm(`¿Confirmas que se terminó 1 unidad de "${nombre}"?\n\nStock actual: ${stockActual} ➔ Quedarán: ${stockActual - 1}${esAbierto ? '\n\nTambién se descontarán del líquido disponible los ml de ese frasco.' : ''}`);
      if (!confirmar) return;

      const nuevoStock = stockActual - 1;
      const cambios = { stock: nuevoStock };
      if (esAbierto) {
        // Un frasco terminado ya no aporta líquido. Si la fila agrupa varios
        // frascos, se descuenta la parte proporcional; la medición real permite
        // corregir el valor exacto en un toque.
        const capacidad = Math.max(1, parseInt(producto?.tamano) || 100);
        const mlActual = Math.max(0, Number(producto?.ml_restantes ?? (stockActual * capacidad)) || 0);
        cambios.ml_restantes = nuevoStock > 0
          ? Math.max(0, mlActual - (mlActual / Math.max(1, stockActual)))
          : 0;
      }
      const { error } = await client.from('productos').update(cambios).eq('id', id);

      if (error) alert('Error al actualizar: ' + error.message);
      else {
        alert(`Se descontó 1 unidad de "${nombre}". Quedan: ${nuevoStock}.`);
        cargarTodo();
      }
    }

    // --- Atajos de la pantalla de venta rápida ---
    function toggleCajaRapido(boton) {
      const panel = document.getElementById('cajaDelDia');
      if (!panel) return;
      const oculto = panel.classList.toggle('hidden');
      if (boton) {
        boton.textContent = oculto ? 'Ver caja' : 'Ocultar caja';
        boton.setAttribute('aria-expanded', String(!oculto));
      }
    }

    function cambiarTipoRapido(modo, boton) {
      const campo = document.getElementById('itemTipo');
      if (!campo) return;
      campo.value = modo;
      sincronizarChipsTipo();
      actualizarOpcionesVenta();
      document.getElementById('itemBuscador')?.focus();
    }

    function sincronizarChipsTipo() {
      const modo = document.getElementById('itemTipo')?.value;
      document.querySelectorAll('#posTipos .pos-tipo').forEach(boton => {
        const activo = boton.dataset.tipo === modo;
        boton.classList.toggle('active', activo);
        boton.setAttribute('aria-pressed', String(activo));
      });
    }

    function elegirTamanoRapido(tamano, boton) {
      const campo = document.getElementById('itemTamano');
      if (!campo) return;
      campo.value = tamano;
      document.querySelectorAll('#grpTamano .pos-tamano').forEach(b => b.classList.toggle('active', b === boton));
      mostrarPreviewPerfumeVenta();
      renderizarListaInventarioVenta(contextoInventarioVenta());
    }

    function sincronizarChipsTamano() {
      const tamano = document.getElementById('itemTamano')?.value;
      document.querySelectorAll('#grpTamano .pos-tamano').forEach(boton => {
        boton.classList.toggle('active', boton.dataset.tamano === tamano);
      });
    }

    function precioRapidoGrupo(grupo, ctx) {
      const fila = filaVentaParaGrupo(grupo, ctx.ubicacion) || grupo.filas[0];
      if (!fila) return '';
      const tamano = ctx.modo === 'Decant' ? (document.getElementById('itemTamano')?.value || '3ml') : null;
      const cantidad = document.getElementById('itemCantidad')?.value || 1;
      const precio = ctx.modo === 'Decant'
        ? obtenerPrecioSugeridoVenta(fila, 'Decant', tamano, cantidad)
        : Number(fila.precio_sugerido || 0);
      return Number(precio || 0).toFixed(2);
    }

    function agregarProductoRapido(indice, ubicacion) {
      seleccionarPerfumeVenta(indice, ubicacion);
      if (!document.getElementById('itemPerfume').value) return;
      agregarAlCarrito();
      document.getElementById('itemCantidad').value = '1';
    }

    function elegirPagoRapido(metodo, boton) {
      const campo = document.getElementById('vtaMetodoPago');
      if (!campo) return;
      campo.value = metodo;
      sincronizarChipsPago();
      guardarBorradorVenta();
    }

    function sincronizarChipsPago() {
      const metodo = document.getElementById('vtaMetodoPago')?.value;
      document.querySelectorAll('#posPagoChips .pos-pago').forEach(boton => {
        const activo = boton.dataset.pago === metodo;
        boton.classList.toggle('active', activo);
        boton.setAttribute('aria-pressed', String(activo));
      });
    }

    function editarPrecioCarrito(indice, valor) {
      const item = carritoVenta[indice];
      if (!item || item.es_regalo) return;
      const precio = Number(valor);
      if (!Number.isFinite(precio) || precio <= 0) {
        mostrarAviso('Ingresa un precio mayor a 0.', 'error');
        renderizarCarrito();
        return;
      }
      item.precio_unitario = precio;
      item.subtotal = item.cantidad * precio;
      renderizarCarrito();
      guardarBorradorVenta();
    }

    function actualizarOpcionesVenta() {
      grupoSeleccionadoVenta = null;
      sincronizarChipsTipo();
      sincronizarChipsTamano();
      filtrarPerfumesVenta();
    }

    // --- Inventario de la pestaña Vender ---
    // Una fila por perfume (agrupando sus lotes) con el stock visible en cada ubicación,
    // para elegir de un toque desde dónde se vende sin adivinar dónde está el frasco.
    function mlVentaDisponible(producto) {
      const ml = producto.ml_restantes ?? ((Number(producto.stock) || 0) * (parseInt(producto.tamano) || 100));
      return Math.max(0, Number(ml) || 0);
    }

    function stockVentaDisponible(producto) {
      if (producto.tipo === 'Perfume para Decant') return mlVentaDisponible(producto) > 0;
      return (Number(producto.stock) || 0) > 0;
    }

    function claveInventarioVenta(producto) {
      const nombre = normalizarTexto(producto.nombre).replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/[^a-z0-9]/g, '');
      const capacidad = parseInt(String(producto.tamano || '').replace(/[^0-9]/g, ''), 10) || 100;
      return `${producto.tipo}|${nombre}|${capacidad}`;
    }

    function contextoInventarioVenta() {
      const modo = document.getElementById('itemTipo').value || 'Perfume Sellado';
      return {
        modo,
        tipo: (modo === 'Decant' || modo === 'Perfume Abierto') ? 'Perfume para Decant' : (modo === 'Decant Vacío' ? 'Decant Vacío' : 'Perfume Sellado'),
        esEnvase: modo === 'Decant Vacío',
        esLiquido: modo === 'Decant' || modo === 'Perfume Abierto',
        ubicacion: document.getElementById('vtaCanal').value
      };
    }

    function agruparInventarioVenta(ctx) {
      const query = normalizarTexto(document.getElementById('itemBuscador').value).replace(/\s+/g, ' ').trim();
      const grupos = new Map();
      listaProductos.forEach(producto => {
        if (producto.tipo !== ctx.tipo || !stockVentaDisponible(producto)) return;
        if (query && !normalizarTexto(producto.nombre).includes(query)) return;
        const clave = claveInventarioVenta(producto);
        if (!grupos.has(clave)) {
          grupos.set(clave, {
            clave,
            nombre: String(producto.nombre || '').trim(),
            tamano: producto.tamano || '100ml',
            filas: [],
            porUbicacion: {},
            stock: 0,
            ml: 0
          });
        }
        const grupo = grupos.get(clave);
        const ubicacion = UBICACIONES_INVENTARIO.includes(normalizarUbicacion(producto.ubicacion_stock)) ? normalizarUbicacion(producto.ubicacion_stock) : 'Tienda Local';
        const datosUbicacion = grupo.porUbicacion[ubicacion] || (grupo.porUbicacion[ubicacion] = { stock: 0, ml: 0, filas: [] });
        const cantidad = Number(producto.stock) || 0;
        datosUbicacion.stock += cantidad;
        datosUbicacion.ml += mlVentaDisponible(producto);
        datosUbicacion.filas.push(producto);
        grupo.filas.push(producto);
        grupo.stock += cantidad;
        grupo.ml += mlVentaDisponible(producto);
      });
      // Primero los que sí tienen stock en el punto de venta elegido; luego, alfabético.
      const prioridad = grupo => (grupo.porUbicacion[ctx.ubicacion]?.filas.length ? 0 : 1);
      return [...grupos.values()].sort((a, b) => {
        const diferencia = prioridad(a) - prioridad(b);
        if (diferencia) return diferencia;
        if (ctx.esEnvase) return (parseInt(a.tamano) || 0) - (parseInt(b.tamano) || 0);
        return a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' });
      });
    }

    function filaVentaParaGrupo(grupo, ubicacion) {
      const filas = grupo?.porUbicacion?.[ubicacion]?.filas || [];
      return filas.slice().sort((a, b) => mlVentaDisponible(b) - mlVentaDisponible(a))[0] || null;
    }

    function descripcionStockVenta(grupo, ctx) {
      const tamanoEnNombre = normalizarTexto(grupo.nombre).includes(normalizarTexto(grupo.tamano));
      const prefijo = tamanoEnNombre ? '' : `${grupo.tamano} · `;
      if (ctx.esLiquido) {
        return `${prefijo}${grupo.stock} ${grupo.stock === 1 ? 'frasco abierto' : 'frascos abiertos'} · ${Math.round(grupo.ml)} ml`;
      }
      if (ctx.esEnvase) return `${prefijo}${grupo.stock} ${grupo.stock === 1 ? 'envase' : 'envases'} en total`;
      return `${prefijo}${grupo.stock} ${grupo.stock === 1 ? 'unidad' : 'unidades'} en total`;
    }

    function renderizarResumenInventarioVenta(ctx) {
      const contenedor = document.getElementById('resumenInventarioVenta');
      if (!contenedor) return;
      const iconos = { 'Tienda Local': '🏠', 'Alpha Móvil 1': '🚐', 'Alpha Móvil 2': '🚐', 'Barbería': '💈' };
      const totales = Object.fromEntries(UBICACIONES_INVENTARIO.map(u => [u, { stock: 0, ml: 0 }]));
      inventarioVentaGrupos.forEach(grupo => UBICACIONES_INVENTARIO.forEach(u => {
        const datosUbicacion = grupo.porUbicacion[u];
        if (!datosUbicacion) return;
        totales[u].stock += datosUbicacion.stock;
        totales[u].ml += datosUbicacion.ml;
      }));
      contenedor.innerHTML = UBICACIONES_INVENTARIO.map(u => {
        const total = totales[u];
        const detalle = total.stock === 0
          ? 'Sin stock'
          : ctx.modo === 'Decant'
            ? `${total.stock} fr. · ${Math.round(total.ml)} ml`
            : ctx.modo === 'Perfume Abierto'
              ? `${total.stock} ${total.stock === 1 ? 'frasco' : 'frascos'}`
              : `${total.stock} ${total.stock === 1 ? 'unidad' : 'unidades'}`;
        const sinStock = total.stock === 0;
        return `<button type="button" class="invv-resumen-chip${ctx.ubicacion === u ? ' activo' : ''}${sinStock ? ' sin-stock' : ''}"
          ${sinStock && ctx.ubicacion !== u ? 'disabled' : ''}
          onclick="elegirCanalVenta('${u}')" title="${sinStock ? u + ': sin stock' : 'Vender desde ' + u}">
          <span class="ico" aria-hidden="true">${iconos[u]}</span>
          <span class="txt"><strong>${u}</strong><small>${detalle}</small></span>
        </button>`;
      }).join('');
    }

    function renderizarListaInventarioVenta(ctx) {
      const contenedor = document.getElementById('listaInventarioVenta');
      const aviso = document.getElementById('inventarioVentaVacio');
      const conteo = document.getElementById('conteoInventarioVenta');
      if (!contenedor) return;
      const iconos = { 'Tienda Local': '🏠', 'Alpha Móvil 1': '🚐', 'Alpha Móvil 2': '🚐', 'Barbería': '💈' };
      const etiquetas = { 'Tienda Local': 'Local', 'Alpha Móvil 1': 'Móvil 1', 'Alpha Móvil 2': 'Móvil 2', 'Barbería': 'Barbería' };
      const nombresTipo = {
        'Perfume Sellado': 'perfumes sellados',
        'Perfume para Decant': ctx.modo === 'Decant' ? 'frascos para decantar' : 'frascos abiertos',
        'Decant Vacío': 'envases vacíos'
      };
      if (conteo) conteo.textContent = `${inventarioVentaGrupos.length} ${inventarioVentaGrupos.length === 1 ? 'perfume' : 'perfumes'}`;

      if (!inventarioVentaGrupos.length) {
        contenedor.innerHTML = '';
        if (aviso) {
          aviso.classList.remove('hidden');
          aviso.textContent = `No hay ${nombresTipo[ctx.tipo]} disponibles${ctx.esEnvase ? '' : ' con ese filtro'}.`;
        }
        return;
      }

      const hayEnCanal = inventarioVentaGrupos.some(grupo => filaVentaParaGrupo(grupo, ctx.ubicacion));
      if (aviso) {
        if (hayEnCanal) aviso.classList.add('hidden');
        else {
          aviso.classList.remove('hidden');
          aviso.innerHTML = `No hay ${nombresTipo[ctx.tipo]} en <strong>${escaparHTML(ctx.ubicacion)}</strong>. Toca la ubicación con stock en la lista para vender desde ahí.`;
        }
      }

      contenedor.innerHTML = inventarioVentaGrupos.map((grupo, indice) => {
        const activo = grupo.clave === grupoSeleccionadoVenta;
        const precio = precioRapidoGrupo(grupo, ctx);
        const hayAqui = !!filaVentaParaGrupo(grupo, ctx.ubicacion);
        const otrosLugares = UBICACIONES_INVENTARIO.filter(u => u !== ctx.ubicacion && filaVentaParaGrupo(grupo, u))
          .map(u => NOMBRES_CORTOS_UBICACION[u]).join(', ');
        const avisoUbicacion = ubicacionAsignada && ctx.ubicacion === ubicacionAsignada && !hayAqui && otrosLugares
          ? ` · <span class="pos-alt-ubicacion">Sí en ${escaparHTML(otrosLugares)} · tócalo para traerlo</span>`
          : '';
        const ubicaciones = UBICACIONES_INVENTARIO.map(u => {
          const datosUbicacion = grupo.porUbicacion[u];
          const cantidad = datosUbicacion ? datosUbicacion.stock : 0;
          const clases = ['invv-ubicacion'];
          if (ctx.ubicacion === u) clases.push('activa');
          if (!cantidad) clases.push('vacia');
          const contenido = `<span class="ico" aria-hidden="true">${iconos[u]}</span><span class="lbl">${etiquetas[u]}</span><b>${cantidad}</b>`;
          if (!cantidad) return `<span class="${clases.join(' ')}" title="${u}: sin stock" aria-label="${u}: sin stock">${contenido}</span>`;
          return `<button type="button" class="${clases.join(' ')}" title="Vender desde ${u} (${cantidad} ${cantidad === 1 ? 'disponible' : 'disponibles'})"
            aria-label="Vender desde ${u}: ${cantidad} ${cantidad === 1 ? 'disponible' : 'disponibles'}" onclick="event.stopPropagation(); seleccionarPerfumeVenta(${indice}, '${u}')">${contenido}</button>`;
        }).join('');
        return `<div class="pos-producto${activo ? ' activo' : ''}${hayAqui ? '' : ' otro-punto'}">
          <div class="pos-producto-fila">
            <button type="button" class="pos-producto-info" onclick="seleccionarPerfumeVenta(${indice})"
              aria-label="Elegir ${escaparHTML(grupo.nombre)} para la venta">
              <strong>${escaparHTML(grupo.nombre)}</strong>
              <small>${escaparHTML(descripcionStockVenta(grupo, ctx))}${avisoUbicacion}</small>
            </button>
            <span class="pos-producto-precio">${precio ? 'S/ ' + precio : ''}</span>
          </div>
          <div class="invv-ubicaciones">${ubicaciones}</div>
          <div class="pos-producto-actions">
            <button type="button" class="pos-producto-ajustar" onclick="seleccionarPerfumeVenta(${indice})">✏️ Ajustar</button>
            <button type="button" class="pos-producto-agregar" onclick="agregarProductoRapido(${indice})">＋ Agregar</button>
          </div>
        </div>`;
      }).join('');
    }

    function aplicarSeleccionInventarioVenta(ctx) {
      const select = document.getElementById('itemPerfume');
      if (!select) return;
      const filaConMasStock = grupo => grupo.filas.slice().sort((a, b) => (Number(b.stock) || 0) - (Number(a.stock) || 0))[0] || null;
      let grupo = inventarioVentaGrupos.find(g => g.clave === grupoSeleccionadoVenta) || null;
      let fila = null;
      if (grupo) fila = ctx.esEnvase ? filaConMasStock(grupo) : filaVentaParaGrupo(grupo, ctx.ubicacion);
      if (!fila) {
        grupo = inventarioVentaGrupos.find(g => ctx.esEnvase ? g.filas.length : filaVentaParaGrupo(g, ctx.ubicacion)) || null;
        fila = grupo ? (ctx.esEnvase ? filaConMasStock(grupo) : filaVentaParaGrupo(grupo, ctx.ubicacion)) : null;
      }
      grupoSeleccionadoVenta = grupo && fila ? grupo.clave : null;
      if (!fila) {
        select.innerHTML = `<option value="">Sin stock${ctx.esEnvase ? '' : ' en ' + escaparHTML(ctx.ubicacion)}</option>`;
        select.value = '';
        return;
      }
      const ubicacionFila = ctx.esEnvase ? (fila.ubicacion_stock || 'Tienda Local') : ctx.ubicacion;
      select.innerHTML = `<option value="${fila.id}">${escaparHTML(fila.nombre)} [${escaparHTML(fila.tamano || '100ml')}] · ${escaparHTML(ubicacionFila)}</option>`;
      select.value = String(fila.id);
    }

    function filtrarPerfumesVenta() {
      const ctx = contextoInventarioVenta();
      document.getElementById('grpTamano').classList.toggle('hidden', ctx.modo !== 'Decant');
      document.getElementById('grpCostoAbierto')?.classList.toggle('hidden', ctx.modo !== 'Perfume Abierto' || !esAdmin());
      if (ctx.modo !== 'Perfume Abierto') {
        const campoCosto = document.getElementById('itemCostoAbierto');
        if (campoCosto) campoCosto.value = '';
      }

      inventarioVentaGrupos = agruparInventarioVenta(ctx);
      aplicarSeleccionInventarioVenta(ctx);
      renderizarResumenInventarioVenta(ctx);
      renderizarListaInventarioVenta(ctx);
      mostrarPreviewPerfumeVenta();
    }

    function carritoCompatibleConCanal(canal) {
      return !carritoVenta.some(item => {
        const producto = listaProductos.find(p => String(p.id) === String(item.producto_id));
        const ubicacionItem = normalizarUbicacion(item.ubicacion_stock || producto?.ubicacion_stock || 'Tienda Local');
        return ubicacionItem !== canal;
      });
    }

    function elegirCanalVenta(ubicacion) {
      if (!UBICACIONES_INVENTARIO.includes(ubicacion)) return;
      elegirMiPuntoTrabajo(ubicacion);
    }

    function origenParaTrasladoVenta(grupo, destino) {
      const alternativas = UBICACIONES_INVENTARIO.filter(u => u !== destino && filaVentaParaGrupo(grupo, u));
      if (!alternativas.length) return null;
      const preferido = destino === 'Alpha Móvil 1' ? 'Alpha Móvil 2'
        : destino === 'Alpha Móvil 2' ? 'Alpha Móvil 1' : null;
      if (preferido && alternativas.includes(preferido)) return preferido;
      if (alternativas.length === 1) return alternativas[0];
      const lista = alternativas.map((u, i) => `${i + 1}. ${u}`).join('\n');
      const respuesta = prompt(`¿Desde dónde traes "${grupo.nombre}"?\n\n${lista}`, '1');
      return alternativas[Number(respuesta) - 1] || null;
    }

    async function trasladarUnidadParaVenta(indice, origen, destino) {
      const grupo = inventarioVentaGrupos[indice];
      const sufijo = SUFIJOS_TRASLADO[UBICACIONES_INVENTARIO.indexOf(origen)];
      if (!grupo || !sufijo) return false;
      const radio = document.getElementById(`trasladoOrigen${sufijo}`);
      if (!radio) return false;
      gruposAbiertosInventario = inventarioVentaGrupos;
      grupoTrasladoActual = indice;
      radio.checked = true;
      document.getElementById('trasladoDestinoSelect').value = destino;
      document.getElementById('trasladoCantidad').value = '1';
      await confirmarTrasladoPerfume();
      await cargarTodo();
      return true;
    }

    async function seleccionarPerfumeVenta(indice, ubicacionElegida) {
      const grupo = inventarioVentaGrupos[indice];
      if (!grupo) return;
      const ctx = contextoInventarioVenta();
      const campo = document.getElementById('vtaCanal');
      let destino = ubicacionElegida || campo.value;
      if (!filaVentaParaGrupo(grupo, destino)) {
        if (ubicacionAsignada && destino === ubicacionAsignada && !ctx.esEnvase) {
          const origen = origenParaTrasladoVenta(grupo, destino);
          if (!origen) return mostrarAviso(`No hay "${grupo.nombre}" en ${destino} ni en otras ubicaciones.`, 'error');
          const acepta = confirm(`No tienes "${grupo.nombre}" en ${destino}, pero sí en ${origen}.\n\n¿Mover 1 unidad sellada de ${origen} a ${destino} para continuar con la venta?`);
          if (!acepta) return;
          const claveGrupo = grupo.clave;
          if (!await trasladarUnidadParaVenta(indice, origen, destino)) return;
          const nuevoIndice = inventarioVentaGrupos.findIndex(g => g.clave === claveGrupo);
          if (nuevoIndice >= 0) {
            grupoSeleccionadoVenta = claveGrupo;
            filtrarPerfumesVenta();
            mostrarAviso(`Perfume traído de ${origen} a ${destino}. Ya puedes venderlo.`, 'success');
          }
          return;
        }
        destino = UBICACIONES_INVENTARIO.find(u => filaVentaParaGrupo(grupo, u));
        if (!destino) return;
      }
      // Los envases vacíos no dependen de la ubicación: no cambiamos el punto de venta.
      if (destino !== campo.value && !ctx.esEnvase) {
        if (!carritoCompatibleConCanal(destino)) {
          return alert(`Ese perfume solo tiene stock en ${destino}. Retira del carrito los productos de otra ubicación para venderlo desde ahí.`);
        }
        ubicacionAsignada = destino;
        guardarPuntoTrabajoHoy(usuarioActual.email, destino);
        campo.value = destino;
        aplicarRestriccionUbicacion();
        void guardarBorradorVenta();
        void sincronizarPuntoTrabajoConNube(destino);
      }
      grupoSeleccionadoVenta = grupo.clave;
      filtrarPerfumesVenta();
    }

    function buscarEnvaseDecantDisponible(tamano, inventario = listaProductos) {
      const envases = inventario.filter(p => p.tipo === 'Decant Vacío' && p.tamano === tamano);
      envases.sort((a, b) => Number(b.stock || 0) - Number(a.stock || 0));
      return envases.find(p => Number(p.stock) > 0) || envases[0] || null;
    }

    function obtenerCostoUnitarioEnvase(tamano, inventario = listaProductos) {
      return 1;
    }

    // Costo del líquido que queda en un frasco abierto. Se calcula siempre desde
    // el costo de compra de la botella y su capacidad original, no desde el precio
    // de venta, para que el margen no dependa de la utilidad que se le ponga.
    function costoFrascoAbierto(producto, mlVendido) {
      const capacidad = Math.max(1, parseInt(producto?.tamano) || 100);
      const ml = Math.max(0, Number(mlVendido) || 0);
      return (Math.max(0, Number(producto?.precio) || 0) / capacidad) * ml;
    }

    function infoCostoFrascoAbierto(perfume) {
      if (!esAdmin()) return '';
      const mlDisponibles = Number(perfume?.ml_restantes ?? (perfume?.stock * (parseInt(perfume?.tamano) || 100))) || 0;
      const mlEnDecants = carritoVenta.filter(i => i.tipo === 'Decant' && String(i.producto_id) === String(perfume?.id))
        .reduce((suma, i) => suma + (parseInt(i.tamano) || 3) * Number(i.cantidad || 0), 0);
      const mlVender = Math.max(0, mlDisponibles - mlEnDecants);
      const valorManual = String(document.getElementById('itemCostoAbierto')?.value ?? '').trim();
      const costo = valorManual ? Math.max(0, Number(valorManual) || 0) : costoFrascoAbierto(perfume, mlVender);
      if (!valorManual) {
        const campoCosto = document.getElementById('itemCostoAbierto');
        if (campoCosto) campoCosto.value = costo.toFixed(2);
      }
      const precio = parseFloat(document.getElementById('itemPrecio')?.value);
      const margen = Number.isFinite(precio)
        ? ` | Margen: S/ ${(precio - costo).toFixed(2)}${precio - costo < 0 ? ' ⚠️' : ''}`
        : '';
      return ` | Costo del líquido: S/ ${costo.toFixed(2)} | Mínimo sin pérdida: S/ ${costo.toFixed(2)}${margen}`;
    }

    function actualizarMargenVistaPrevia() {
      const destino = document.getElementById('prevStock');
      if (!destino || !prevStockBaseVenta) return;
      const perfume = listaProductos.find(p => p.id == document.getElementById('itemPerfume').value);
      const tipo = document.getElementById('itemTipo').value;
      destino.innerText = prevStockBaseVenta + (tipo === 'Perfume Abierto' && perfume ? infoCostoFrascoAbierto(perfume) : '');
    }

    function recalcularCostoDecant(item, catalogo = listaProductos) {
      const perfume = catalogo.find(p => String(p.id) === String(item.producto_id)) ||
        catalogo.find(p => p.nombre?.toLowerCase() === (item.nombre || '').toLowerCase());
      if (!perfume) return Math.max(0, Number(item.costo_unitario) || 0);
      if (item.tipo === 'Perfume Abierto') {
        const ml = Number(item.ml_vendido) || parseInt(item.tamano) || 0;
        return costoFrascoAbierto(perfume, ml);
      }
      const ml = parseInt(item.tamano) || 3;
      const mlBase = parseInt(perfume.tamano) || 100;
      const costoLiquido = (Math.max(0, Number(perfume.precio) || 0) / mlBase) * ml;
      return costoLiquido + obtenerCostoUnitarioEnvase(item.tamano, catalogo);
    }

    function esDecantConPromo(nombre, tamano) {
      if (!DECANT_PROMO_PRECIOS[tamano]) return false;
      const texto = normalizarTexto(nombre).replace(/\s+/g, ' ').trim();
      if (texto.includes('9pm night out') || texto.includes('liquid brun') || texto.includes('bharara')) return false;
      const esHaramain = texto.includes('haramain') || texto.includes('alharamain');
      if (esHaramain && (texto.includes('amber') || texto.includes('oud') || texto.includes('gold edition'))) return false;
      return true;
    }

    function precioDecantPromoUnitario(nombre, tamano, cantidad) {
      const unidades = Math.max(0, Math.floor(Number(cantidad) || 0));
      if (unidades < 2 || !esDecantConPromo(nombre, tamano)) return null;
      return DECANT_PROMO_PRECIOS[tamano];
    }

    function obtenerPrecioSugeridoVenta(perfumeObj, tipoVenta, tamanoDecant, cantidad = 1) {
      if (!perfumeObj) return 0;
      if (tipoVenta === 'Decant') {
        const promo = precioDecantPromoUnitario(perfumeObj.nombre, tamanoDecant, cantidad);
        if (promo !== null) return promo;
      }

      if (tipoVenta === 'Decant' && tamanoDecant === '30ml') {
        return window.AlphaDecantPricing.price30ml(perfumeObj.nombre);
      }

      const precioPersonalizado = perfumeObj[`precio_decant_${parseInt(tamanoDecant)}ml`];
      if (tipoVenta === 'Decant' && precioPersonalizado !== null && precioPersonalizado !== undefined && precioPersonalizado !== '') {
        return parseFloat(precioPersonalizado) || 0;
      }

      if (tipoVenta === 'Perfume Sellado' || tipoVenta === 'Perfume Abierto') {
        return parseFloat(perfumeObj.precio_sugerido || 0);
      }

      const nombreNorm = perfumeObj.nombre.toUpperCase().trim();

      if (nombreNorm.includes('AL HARAMAIN') || nombreNorm.includes('GOLD EDITION')) {
        if (tamanoDecant === '3ml') return 25;
        if (tamanoDecant === '5ml') return 45;
        if (tamanoDecant === '10ml') return 65;
        if (tamanoDecant === '30ml') return 195;
        if (tamanoDecant === '2ml') return 18;
      }

      if (nombreNorm.includes('LIQUID BRUN') || nombreNorm.includes('LIQUID BRUM')) {
        if (tamanoDecant === '3ml') return 20;
        if (tamanoDecant === '5ml') return 30;
        if (tamanoDecant === '10ml') return 40;
        if (tamanoDecant === '30ml') return 120;
        if (tamanoDecant === '2ml') return 15;
      }
      if (nombreNorm.includes('VALENTINO INTENSE') || nombreNorm.includes('VALENTINO INTENSE')) {
        if (tamanoDecant === '3ml') return 30;
        if (tamanoDecant === '5ml') return 45;
        if (tamanoDecant === '10ml') return 80;
        if (tamanoDecant === '30ml') return 240;
        if (tamanoDecant === '2ml') return 20;
      }
      if (nombreNorm.includes('9PM NIGHT OUT') || nombreNorm.includes('NIGHT OUT')) {
        if (tamanoDecant === '3ml') return 20;
        if (tamanoDecant === '5ml') return 30;
        if (tamanoDecant === '10ml') return 40;
        if (tamanoDecant === '30ml') return 120;
        if (tamanoDecant === '2ml') return 15;
      }

      if (tamanoDecant === '3ml') return 15;
      if (tamanoDecant === '5ml') return 25;
      if (tamanoDecant === '10ml') return 35;
      if (tamanoDecant === '30ml') return 90;
      if (tamanoDecant === '2ml') return 10;

      return parseFloat(perfumeObj.precio_sugerido || 0);
    }

    function mostrarPreviewPerfumeVenta() {
      const perfumeId = document.getElementById('itemPerfume').value;
      const cardPreview = document.getElementById('previewPerfumeVenta');
      const tipoVenta = document.getElementById('itemTipo').value;
      const tamanoDecant = document.getElementById('itemTamano').value;

      if (!perfumeId) {
        cardPreview.classList.add('hidden');
        document.getElementById('itemPrecio').value = '';
        document.getElementById('promoHint')?.classList.add('hidden');
        return;
      }

      const perfume = listaProductos.find(p => p.id == perfumeId);
      if (perfume) {
        const cantidadItem = document.getElementById('itemCantidad').value || 1;
        const precioAuto = tipoVenta === 'Decant Vacío'
          ? parseFloat(perfume.precio_sugerido || 0)
          : obtenerPrecioSugeridoVenta(perfume, tipoVenta, tamanoDecant, cantidadItem);
        const promo = precioDecantPromoUnitario(perfume.nombre, tamanoDecant, cantidadItem);
        const hint = document.getElementById('promoHint');
        if (hint) {
          const aplica = tipoVenta === 'Decant' && promo !== null;
          hint.classList.toggle('hidden', !aplica);
          if (aplica) {
            const totalPaquete = Number(DECANT_PROMO_PRECIOS[tamanoDecant]) * 2;
            hint.textContent = `🎉 Promo 2x${totalPaquete} aplicada: S/ ${promo.toFixed(2)} por decant (${cantidadItem} × ${tamanoDecant}).`;
          }
        }

        document.getElementById('prevNombre').innerText = `${perfume.nombre} (${tipoVenta === 'Decant' ? tamanoDecant : (perfume.tamano || '100ml')})`;
        const stockLabel = tipoVenta === 'Decant' || tipoVenta === 'Perfume Abierto'
          ? `${Number(perfume.ml_restantes ?? (perfume.stock * (parseInt(perfume.tamano) || 100))).toFixed(1)} ml restantes · ${perfume.ubicacion_stock || 'Tienda Local'}`
          : `${perfume.stock} ${Number(perfume.stock) === 1 ? 'unidad' : 'unidades'} en ${perfume.ubicacion_stock || 'Tienda Local'}`;
        const base = `Stock disponible: ${stockLabel} | PVP Sugerido: S/ ${precioAuto.toFixed(2)}`;
        prevStockBaseVenta = base;
        let infoCosto = '';
        if (tipoVenta === 'Perfume Abierto') {
          infoCosto = infoCostoFrascoAbierto(perfume);
        }
        document.getElementById('prevStock').innerText = base + infoCosto;
        document.getElementById('prevImg').src = perfume.imagen_url || IMG_DEFAULT;
        cardPreview.classList.remove('hidden');

        document.getElementById('itemPrecio').value = precioAuto > 0 ? precioAuto.toFixed(2) : '';
      } else {
        cardPreview.classList.add('hidden');
      }
    }

    function abrirModalQRYape() {
      document.getElementById('modalQRYape').classList.remove('hidden');
    }

    function cerrarModalQRYape() {
      document.getElementById('modalQRYape').classList.add('hidden');
    }

    // QR de la tienda online: apunta al mismo sitio donde está publicado el panel
    // (Cloudflare Pages o GitHub Pages), sin una URL fija.
    const URL_TIENDA_ONLINE = new URL('../index.html', window.location.href).href;

    function abrirModalQRTienda() {
      document.getElementById('modalQRTienda').classList.remove('hidden');
      document.getElementById('enlaceQRTienda').href = URL_TIENDA_ONLINE;
      generarQRTienda();
    }

    function cerrarModalQRTienda() {
      document.getElementById('modalQRTienda').classList.add('hidden');
    }

    function generarQRTienda() {
      const contenedor = document.getElementById('qrTiendaContenedor');
      const caja = document.getElementById('qrTiendaCaja');
      const estado = document.getElementById('estadoQRTienda');
      estado.textContent = '';
      if (typeof window.qrcode !== 'function') {
        caja.style.display = 'none';
        estado.textContent = `No se pudo generar el QR (sin conexión con la librería). Comparte este enlace: ${URL_TIENDA_ONLINE}`;
        return;
      }
      caja.style.display = 'inline-block';
      try {
        const qr = window.qrcode(0, 'M');
        qr.addData(URL_TIENDA_ONLINE);
        qr.make();
        contenedor.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
        const svg = contenedor.querySelector('svg');
        if (svg) { svg.style.width = '100%'; svg.style.height = '100%'; svg.style.display = 'block'; }
        estado.textContent = 'QR generado para la página de ALPHA Store.';
      } catch (error) {
        caja.style.display = 'none';
        estado.textContent = `No se pudo generar el QR. Comparte este enlace: ${URL_TIENDA_ONLINE}`;
      }
    }

    async function copiarEnlaceTienda() {
      const estado = document.getElementById('estadoQRTienda');
      try {
        await navigator.clipboard.writeText(URL_TIENDA_ONLINE);
        estado.textContent = 'Enlace copiado al portapapeles.';
      } catch {
        estado.textContent = `No se pudo copiar automáticamente. El enlace es: ${URL_TIENDA_ONLINE}`;
      }
    }

    function previsualizarComprobante(e) {
      const file = e.target.files[0];
      if (!file) {
        comprobanteBase64 = null;
        document.getElementById('previewComprobanteContainer').classList.add('hidden');
        guardarBorradorVenta();
        return;
      }

      const reader = new FileReader();
      reader.onload = function(evt) {
        const img = new Image();
        img.onload = function() {
          const canvas = document.createElement('canvas');
          const maxDimension = 800;
          let width = img.width;
          let height = img.height;

          if (width > height && width > maxDimension) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else if (height > maxDimension) {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);

          comprobanteBase64 = canvas.toDataURL('image/jpeg', 0.7);
          document.getElementById('imgComprobantePreview').src = comprobanteBase64;
          document.getElementById('previewComprobanteContainer').classList.remove('hidden');
          guardarBorradorVenta();
        };
        img.src = evt.target.result;
      };
      reader.readAsDataURL(file);
    }

    function abrirBaseDatosBorradores() {
      return new Promise((resolve, reject) => {
        const request = indexedDB.open(BORRADORES_DB, 1);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(BORRADORES_STORE)) {
            request.result.createObjectStore(BORRADORES_STORE);
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    }

    async function guardarBorradorVenta() {
      if (!usuarioActual) return;
      try {
        const db = await abrirBaseDatosBorradores();
        await new Promise((resolve, reject) => {
          const tx = db.transaction(BORRADORES_STORE, 'readwrite');
          tx.objectStore(BORRADORES_STORE).put({
            carritoVenta,
            comprobanteBase64,
            vtaNotas: document.getElementById('vtaNotas').value,
            vtaCanal: document.getElementById('vtaCanal').value,
            vtaMetodoPago: document.getElementById('vtaMetodoPago').value,
            actualizado: new Date().toISOString()
          }, usuarioActual.id);
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        });
        db.close();
      } catch (error) {
        console.error('No se pudo guardar el borrador de venta:', error);
      }
    }

    async function restaurarBorradorVenta() {
      if (!usuarioActual) return;
      const epoch = datos.privateCache.epoch;
      try {
        const db = await abrirBaseDatosBorradores();
        const borrador = await new Promise((resolve, reject) => {
          const tx = db.transaction(BORRADORES_STORE, 'readonly');
          const request = tx.objectStore(BORRADORES_STORE).get(usuarioActual.id);
          request.onsuccess = () => resolve(request.result || null);
          request.onerror = () => reject(request.error);
        });
        db.close();
        if (!borrador || epoch !== datos.privateCache.epoch || !usuarioActual) return;

        carritoVenta = Array.isArray(borrador.carritoVenta) ? borrador.carritoVenta : [];
        comprobanteBase64 = borrador.comprobanteBase64 || null;
        document.getElementById('vtaNotas').value = borrador.vtaNotas || '';
        if (borrador.vtaCanal && UBICACIONES_INVENTARIO.includes(borrador.vtaCanal)) document.getElementById('vtaCanal').value = borrador.vtaCanal;
        if (borrador.vtaMetodoPago) document.getElementById('vtaMetodoPago').value = borrador.vtaMetodoPago;
        if (comprobanteBase64) {
          document.getElementById('imgComprobantePreview').src = comprobanteBase64;
          document.getElementById('previewComprobanteContainer').classList.remove('hidden');
        }
      } catch (error) {
        console.error('No se pudo recuperar el borrador de venta:', error);
      }
    }

    async function borrarBorradorVenta() {
      if (!usuarioActual || !('indexedDB' in window)) return;
      try {
        const db = await abrirBaseDatosBorradores();
        await new Promise((resolve, reject) => {
          const tx = db.transaction(BORRADORES_STORE, 'readwrite');
          tx.objectStore(BORRADORES_STORE).delete(usuarioActual.id);
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        });
        db.close();
      } catch (error) {
        console.error('No se pudo borrar el borrador de venta:', error);
      }
    }

    async function guardarComprobanteEnStorage(dataUrl) {
      if (!dataUrl) return null;
      const response = await fetch(dataUrl);
      const blob = await response.blob();
      const ruta = `${usuarioActual.id}/${crypto.randomUUID()}.jpg`;
      const { error } = await peticionConLimite(client.storage.from(COMPROBANTES_BUCKET).upload(ruta, blob, {
        contentType: 'image/jpeg',
        upsert: false
      }), 45000, 'El comprobante tardó demasiado en subirse. Revisa tu internet o registra la venta sin foto.');
      if (error) throw new Error(`No se pudo guardar el comprobante: ${error.message}`);
      return ruta;
    }

    async function obtenerUrlComprobante(valor) {
      if (!valor) return null;
      // Compatibilidad con ventas antiguas que guardaron la imagen como Base64.
      if (valor.startsWith('data:image/')) return valor;
      return firmas.read(valor, async () => {
        const { data, error } = await client.storage.from(COMPROBANTES_BUCKET).createSignedUrl(valor, 300);
        if (error) throw new Error(datos.message(error));
        return data.signedUrl;
      }, 240000);
    }

    function agregarAlCarrito() {
      const perfumeId = document.getElementById('itemPerfume').value;
      const tipoVenta = document.getElementById('itemTipo').value;
      const tamanoDecant = document.getElementById('itemTamano').value;
      const cantidad = parseInt(document.getElementById('itemCantidad').value) || 1;
      const precioVentaCobrado = parseFloat(document.getElementById('itemPrecio').value);

      if (!perfumeId) return alert('Selecciona un perfume válido.');
      if (isNaN(precioVentaCobrado) || precioVentaCobrado <= 0) return alert('Ingresa un precio cobrado válido mayor a 0.');

      const perfumeObj = listaProductos.find(p => p.id == perfumeId);
      if (!perfumeObj) return alert('Producto no encontrado en inventario.');

      const unidadesIgualesEnCarrito = carritoVenta.filter(i => i.tipo === tipoVenta && String(i.producto_id) === String(perfumeObj.id)).reduce((total, i) => total + Number(i.cantidad || 0), 0);
      if (tipoVenta === 'Decant Vacío' && Number(perfumeObj.stock) < cantidad + unidadesIgualesEnCarrito) {
        return alert(`Stock insuficiente. Solo quedan ${perfumeObj.stock} unidades de ${perfumeObj.nombre}.`);
      }

      if (tipoVenta === 'Decant') {
        if (carritoVenta.some(i => i.tipo === 'Perfume Abierto' && String(i.producto_id) === String(perfumeObj.id))) {
          return alert('Ya agregaste este frasco entero al carrito; no puedes agregar decants del mismo frasco.');
        }
        const mlRestantes = Number(perfumeObj.ml_restantes ?? (perfumeObj.stock * (parseInt(perfumeObj.tamano) || 100)));
        const mlNecesarios = (parseInt(tamanoDecant) || 3) * cantidad;
        const enCarritoMismoFrasco = carritoVenta.filter(i => i.tipo === 'Decant' && String(i.producto_id) === String(perfumeObj.id)).reduce((s, i) => s + (parseInt(i.tamano) || 3) * Number(i.cantidad || 0), 0);
        if (mlRestantes < mlNecesarios + enCarritoMismoFrasco) return alert(`Este frasco de ${perfumeObj.nombre} tiene ${Math.max(0, mlRestantes - enCarritoMismoFrasco)} ml disponibles en ${perfumeObj.ubicacion_stock || 'Tienda Local'}.`);
        const envase = buscarEnvaseDecantDisponible(tamanoDecant);
        const cantidadEnCarrito = carritoVenta.reduce((total, item) =>
          item.tipo === 'Decant' && item.tamano === tamanoDecant ? total + Number(item.cantidad || 0) : total, 0);
        if (envase && cantidadEnCarrito + cantidad > Number(envase.stock)) {
          return alert('Stock insuficiente de envases de ' + tamanoDecant + '. Disponibles: ' + envase.stock + '.');
        }
      }
      if (tipoVenta === 'Perfume Sellado' && perfumeObj.stock < cantidad) {
        return alert(`Stock insuficiente. Solo quedan ${perfumeObj.stock} unidades de ${perfumeObj.nombre}.`);
      }
      let mlFrascoAbiertoVendido = 0;
      if (tipoVenta === 'Perfume Abierto') {
        if (cantidad !== 1) return alert('Cada frasco abierto se vende de uno en uno.');
        if (carritoVenta.some(i => i.tipo === 'Perfume Abierto' && String(i.producto_id) === String(perfumeObj.id))) {
          return alert('Este frasco abierto ya está agregado al carrito.');
        }
        const mlRestantes = Number(perfumeObj.ml_restantes ?? (perfumeObj.stock * (parseInt(perfumeObj.tamano) || 100)));
        const mlEnDecants = carritoVenta.filter(i => i.tipo === 'Decant' && String(i.producto_id) === String(perfumeObj.id))
          .reduce((suma, i) => suma + (parseInt(i.tamano) || 3) * Number(i.cantidad || 0), 0);
        mlFrascoAbiertoVendido = mlRestantes - mlEnDecants;
        if (mlFrascoAbiertoVendido <= 0) return alert('Este frasco ya no tiene perfume disponible para vender.');
      }

      let costoUnitarioFinal = 0;
      let costoPersonalizadoAbierto = null;

      if (tipoVenta === 'Perfume Abierto') {
        const valorCosto = String(document.getElementById('itemCostoAbierto')?.value ?? '').trim();
        if (valorCosto) {
          const costo = Number(valorCosto);
          if (!Number.isFinite(costo) || costo < 0) return alert('Ingresa un costo válido para el frasco abierto (0 o más).');
          costoPersonalizadoAbierto = costo;
        }
      }

      if (tipoVenta === 'Perfume Sellado') {
        costoUnitarioFinal = parseFloat(perfumeObj.precio || 0);
      } else if (tipoVenta === 'Perfume Abierto') {
        // El costo por defecto es el de los ml que quedan. Si el negocio ya
        // recuperó parte del costo con decants, puede poner aquí el costo real.
        costoUnitarioFinal = costoPersonalizadoAbierto !== null
          ? costoPersonalizadoAbierto
          : costoFrascoAbierto(perfumeObj, mlFrascoAbiertoVendido);
        const margen = precioVentaCobrado - costoUnitarioFinal;
        if (margen < 0) {
          const mensaje = esAdmin()
            ? `⚠️ Este frasco se venderá con pérdida.\n\n${perfumeObj.nombre}\nML vendidos: ${mlFrascoAbiertoVendido.toFixed(1)}\nPrecio cobrado: S/ ${precioVentaCobrado.toFixed(2)}\nCosto del líquido: S/ ${costoUnitarioFinal.toFixed(2)}\nMargen: S/ ${margen.toFixed(2)}\n\nPara no perder, cobra al menos S/ ${costoUnitarioFinal.toFixed(2)} (faltan S/ ${Math.abs(margen).toFixed(2)}).\n\n¿Deseas registrar la venta de todos modos?`
            : `⚠️ El precio ingresado está por debajo del mínimo permitido.\n\n${perfumeObj.nombre}\nPrecio cobrado: S/ ${precioVentaCobrado.toFixed(2)}\n\n¿Deseas registrar la venta de todos modos?`;
          if (!confirm(mensaje)) return;
        }
      } else if (tipoVenta === 'Decant Vacío') {
        costoUnitarioFinal = obtenerCostoUnitarioEnvase(perfumeObj.tamano);
      } else {
        const precioBotella = parseFloat(perfumeObj.precio || 0);
        const mlBotellaBase = parseInt(perfumeObj.tamano) || 100;
        const costoPorMl = precioBotella / mlBotellaBase;
        const mlVendido = parseInt(tamanoDecant) || 3;
        
        const costoLiquido = costoPorMl * mlVendido;

        const costoEnvaseVacio = obtenerCostoUnitarioEnvase(tamanoDecant);

        costoUnitarioFinal = costoLiquido + costoEnvaseVacio;
      }

      const item = {
        producto_id: perfumeObj.id,
        nombre: perfumeObj.nombre,
        tipo: tipoVenta,
        tamano: tipoVenta === 'Decant' ? tamanoDecant : tipoVenta === 'Perfume Abierto' ? `${mlFrascoAbiertoVendido.toFixed(1)}ml restantes` : (perfumeObj.tamano || 'Frasco Entero'),
        cantidad: cantidad,
        ...(tipoVenta === 'Perfume Abierto' ? { ml_vendido: mlFrascoAbiertoVendido } : {}),
        precio_unitario: precioVentaCobrado,
        costo_unitario: costoUnitarioFinal,
        subtotal: cantidad * precioVentaCobrado,
        costo_total: cantidad * costoUnitarioFinal,
        imagen_url: perfumeObj.imagen_url,
        es_regalo: false,
        ...(ultimoProductoEscaneado && ultimoProductoEscaneado.pendiente && ultimoProductoEscaneado.info
          ? { codigo: ultimoProductoEscaneado.info.codigo } : {}),
        ...(tipoVenta === 'Perfume Abierto' && costoPersonalizadoAbierto !== null ? { costo_es_personalizado: true } : {})
      };
      if (tipoVenta === 'Decant' || tipoVenta === 'Perfume Abierto') item.ubicacion_stock = perfumeObj.ubicacion_stock || 'Tienda Local';

      carritoVenta.push(item);
      if (ultimoProductoEscaneado) ultimoProductoEscaneado.pendiente = false;
      guardarBorradorVenta();

      document.getElementById('itemPrecio').value = '';
      document.getElementById('itemCantidad').value = '1';
      renderizarCarrito();

      // Al agregar un perfume sellado siempre se abre el modal para elegir el
      // decant de regalo de 3 ml. El trabajador puede confirmarlo o cerrarlo.
      if (tipoVenta === 'Perfume Sellado') ofrecerRegaloDecant3ml();
    }

    function ofrecerRegaloDecant3ml() {
      // El regalo se ofrece siempre que se agrega un perfume sellado, así que
      // cerramos la cámara para que el modal quede por encima de todo.
      cerrarEscanerVenta();
      const ubicacionRegalo = document.getElementById('vtaCanal').value;
      const perfumesAbiertos = listaProductos.filter(p => p.tipo === 'Perfume para Decant' && p.stock > 0 && (p.ubicacion_stock || 'Tienda Local') === ubicacionRegalo);
      if (!perfumesAbiertos.length) {
        mostrarAviso('No hay perfumes abiertos en este punto de venta para preparar el regalo.', 'error');
        return;
      }

      document.getElementById('regaloBuscador').value = '';
      document.getElementById('tamanoRegaloModal').value = '3ml';
      document.getElementById('tituloRegaloDecant').innerText = '🎁 Seleccionar Decant de Regalo (3 ml)';
      filtrarRegalosModal();
      document.getElementById('modalRegaloPerfume').classList.remove('hidden');
    }

    function filtrarRegalosModal() {
      const query = document.getElementById('regaloBuscador').value.toLowerCase().trim();
      const ubicacionRegalo = document.getElementById('vtaCanal').value;
      perfumesRegaloFiltrados = listaProductos.filter(p => p.tipo === 'Perfume para Decant' && p.stock > 0 && (p.ubicacion_stock || 'Tienda Local') === ubicacionRegalo && p.nombre.toLowerCase().includes(query));

      const selectRegalo = document.getElementById('selectRegaloModal');
      if (!perfumesRegaloFiltrados.length) {
        selectRegalo.innerHTML = '<option value="">-- Sin perfumes disponibles --</option>';
      } else {
        selectRegalo.innerHTML = perfumesRegaloFiltrados.map(p => `<option value="${escaparHTML(p.id)}">${escaparHTML(p.nombre)} [${escaparHTML(p.tamano || '100ml')}] (Stock: ${escaparHTML(p.stock)})</option>`).join('');
      }

      mostrarPreviewRegaloModal();
    }

    function mostrarPreviewRegaloModal() {
      const regaloId = document.getElementById('selectRegaloModal').value;
      const tamano = document.getElementById('tamanoRegaloModal').value;
      const cardPreview = document.getElementById('previewRegaloCard');
      document.getElementById('tituloRegaloDecant').innerText = `🎁 Seleccionar Decant de Regalo (${tamano.replace('ml', ' ml')})`;

      if (!regaloId) {
        cardPreview.classList.add('hidden');
        return;
      }

      const perfume = listaProductos.find(p => p.id == regaloId);
      if (perfume) {
        document.getElementById('nombreRegaloPreview').innerText = `${perfume.nombre} (Regalo Decant ${tamano})`;
        document.getElementById('stockRegaloPreview').innerText = `Stock disponible: ${perfume.stock} frascos`;
        const costoRegaloPreview = document.getElementById('costoRegaloPreview');
        if (esAdmin()) {
          const mlRegalo = parseInt(tamano, 10) || 3;
          const mlBase = parseInt(perfume.tamano) || 100;
          const costoLiquido = (Number(perfume.precio) || 0) / mlBase * mlRegalo;
          const costoEnvase = obtenerCostoUnitarioEnvase(tamano);
          costoRegaloPreview.innerText = `Costo estimado: S/ ${(costoLiquido + costoEnvase).toFixed(2)} (líquido S/ ${costoLiquido.toFixed(2)} + envase S/ ${costoEnvase.toFixed(2)})`;
          costoRegaloPreview.classList.remove('hidden');
        } else {
          costoRegaloPreview.innerText = '';
          costoRegaloPreview.classList.add('hidden');
        }
        document.getElementById('imgRegaloPreview').src = perfume.imagen_url || IMG_DEFAULT;
        cardPreview.classList.remove('hidden');
      } else {
        cardPreview.classList.add('hidden');
      }
    }

    function cerrarModalRegalo() {
      document.getElementById('modalRegaloPerfume').classList.add('hidden');
      cerrarEscanerVenta();
    }

    function confirmarRegaloDecant() {
      const regaloId = document.getElementById('selectRegaloModal').value;
      if (!regaloId) {
        alert('Por favor selecciona un perfume para el regalo.');
        return;
      }

      const perfumeRegalo = listaProductos.find(p => p.id == regaloId);
      if (!perfumeRegalo) return;

      const tamanoRegalo = document.getElementById('tamanoRegaloModal').value;
      const mlRegalo = parseInt(tamanoRegalo, 10);
      const vacioRegalo = buscarEnvaseDecantDisponible(tamanoRegalo);
      const costoVacio = obtenerCostoUnitarioEnvase(tamanoRegalo);
      if (vacioRegalo) {
        if (vacioRegalo.stock < 1) {
          alert(`⚠️ Nota: No quedan envases vacíos de ${tamanoRegalo} registrados en el inventario para el regalo.`);
        }
      }

      const mlBase = parseInt(perfumeRegalo.tamano) || 100;
      const costoLiquido = (parseFloat(perfumeRegalo.precio || 0) / mlBase) * mlRegalo;
      const costoRegaloTotal = costoLiquido + costoVacio;

      const regaloItem = {
        producto_id: perfumeRegalo.id,
        nombre: `🎁 REGALO: Decant ${tamanoRegalo} (${perfumeRegalo.nombre})`,
        tipo: 'Decant',
        tamano: tamanoRegalo,
        cantidad: 1,
        precio_unitario: 0.00,
        costo_unitario: costoRegaloTotal,
        subtotal: 0.00,
        costo_total: costoRegaloTotal,
        imagen_url: perfumeRegalo.imagen_url,
        es_regalo: true
      };

      carritoVenta.push(regaloItem);
      regaloItem.ubicacion_stock = perfumeRegalo.ubicacion_stock || 'Tienda Local';
      guardarBorradorVenta();
      cerrarModalRegalo();
      renderizarCarrito();
      alert(`¡Decant de ${tamanoRegalo} de "${perfumeRegalo.nombre}" agregado como REGALO (S/ 0.00)!`);
      cerrarEscanerVenta();
    }

    function ajustarCantidadCarrito(indice, cambio) {
      const item = carritoVenta[indice];
      if (!item) return;
      const nuevaCantidad = Number(item.cantidad) + cambio;
      if (nuevaCantidad < 1) return;
      if (item.tipo === 'Perfume Abierto' && nuevaCantidad > 1) return alert('Cada frasco abierto se vende de uno en uno.');

      if (item.tipo === 'Perfume Sellado' || item.tipo === 'Decant Vacío') {
        const producto = listaProductos.find(p => p.id == item.producto_id);
        const otrasUnidades = carritoVenta.reduce((total, otro, i) =>
          i !== indice && otro.tipo === item.tipo && otro.producto_id == item.producto_id
            ? total + Number(otro.cantidad || 0) : total, 0);
        if (producto && nuevaCantidad + otrasUnidades > Number(producto.stock)) {
          return alert('No hay suficiente stock para aumentar esta cantidad.');
        }
      } else if (item.tipo === 'Decant') {
        const envase = buscarEnvaseDecantDisponible(item.tamano);
        const otrosDecants = carritoVenta.reduce((total, otro, i) =>
          i !== indice && otro.tipo === 'Decant' && otro.tamano === item.tamano
            ? total + Number(otro.cantidad || 0) : total, 0);
        if (envase && nuevaCantidad + otrosDecants > Number(envase.stock)) {
          return alert('Solo quedan ' + envase.stock + ' envases de ' + item.tamano + '.');
        }
      }

      // Si el precio venía del sugerido (incluida la promo), se recalcula al
      // cambiar la cantidad. Si el trabajador lo editó a mano, se respeta.
      let precioSugeridoAnterior = null;
      if (item.tipo === 'Decant' && !item.es_regalo) {
        const productoDecant = listaProductos.find(p => String(p.id) === String(item.producto_id));
        if (productoDecant) precioSugeridoAnterior = obtenerPrecioSugeridoVenta(productoDecant, 'Decant', item.tamano, item.cantidad);
      }
      const precioEsSugerido = precioSugeridoAnterior !== null
        && Math.abs(Number(item.precio_unitario || 0) - precioSugeridoAnterior) < 0.005;

      item.cantidad = nuevaCantidad;
      if (precioEsSugerido) {
        const productoDecant = listaProductos.find(p => String(p.id) === String(item.producto_id));
        if (productoDecant) item.precio_unitario = obtenerPrecioSugeridoVenta(productoDecant, 'Decant', item.tamano, nuevaCantidad);
      }
      item.subtotal = item.cantidad * Number(item.precio_unitario || 0);
      item.costo_total = item.cantidad * Number(item.costo_unitario || 0);
      renderizarCarrito();
      guardarBorradorVenta();
    }

    function eliminarDelCarrito(index) {
      carritoVenta.splice(index, 1);
      renderizarCarrito();
      guardarBorradorVenta();
    }

    function abrirEtiquetaDecant(nombre, tamano, mlTexto) {
      const modal = document.getElementById('modalEtiquetaDecant');
      const contenido = document.getElementById('etiquetaDecantContenido');
      if (!modal || !contenido) return;
      contenido.innerHTML = `<div class="etiqueta-decant-label">
        <strong>${escaparHTML(nombre)}</strong>
        <span>${escaparHTML(tamano || '')}${mlTexto ? ' · ' + escaparHTML(mlTexto) : ''}</span>
      </div>`;
      modal.classList.remove('hidden');
    }

    function cerrarEtiquetaDecant() {
      document.getElementById('modalEtiquetaDecant')?.classList.add('hidden');
    }

    function imprimirEtiquetaDecant() {
      window.print();
    }

    function imprimirEtiquetaCarrito(indice) {
      const item = carritoVenta[indice];
      if (!item) return;
      const producto = listaProductos.find(p => String(p.id) === String(item.producto_id));
      // Solo se leen datos: imprimir no guarda ni modifica el carrito o el inventario.
      const nombre = item.es_regalo
        ? (producto?.nombre || item.nombre.replace(/^🎁 REGALO: Decant .+?ml \((.*)\)$/, '$1'))
        : item.nombre;
      const mlTexto = item.ml_vendido != null ? `${Number(item.ml_vendido).toFixed(1)} ml` : '';
      // iOS no tiene Web Bluetooth: se ofrece una etiqueta imprimible por AirPrint/PDF.
      if (!navigator.bluetooth || !window.AlphaP15) {
        return abrirEtiquetaDecant(nombre, item.tamano, mlTexto);
      }
      void window.AlphaP15.imprimir({
        nombre, tamano: item.tamano, ml_vendido: item.ml_vendido,
        ...(item.codigo ? { codigo: item.codigo, formato: 'qr' } : {})
      });
    }

    function renderizarCarrito() {
      const cont = document.getElementById('listaCarrito');
      const total = carritoVenta.reduce((suma, item) => suma + Number(item.subtotal || 0), 0);
      const totalTexto = `S/ ${total.toFixed(2)}`;
      const stickyTotal = document.getElementById('posTotalSticky');
      if (stickyTotal) stickyTotal.textContent = totalTexto;
      const contador = document.getElementById('posCartCount');
      if (contador) contador.textContent = String(carritoVenta.reduce((suma, item) => suma + Number(item.cantidad || 0), 0));
      const submit = document.getElementById('btnSubmitVenta');
      if (submit && !procesandoVenta) submit.textContent = `💳 Cobrar ${totalTexto}`;

      if (carritoVenta.length) document.getElementById('ticketVentaReciente').classList.add('hidden');
      if (!carritoVenta.length) {
        cont.innerHTML = '<p class="empty-msg">🛍️ El carrito está vacío. Toca un perfume de arriba o escanea una etiqueta.</p>';
        document.getElementById('txtTotalVenta').innerText = 'Total a cobrar: S/ 0.00';
        return;
      }

      cont.innerHTML = carritoVenta.map((item, idx) => {
        const precioUnitario = Number(item.precio_unitario || 0).toFixed(2);
        const detalleCosto = esAdmin() && !item.es_regalo
          ? (item.tipo === 'Perfume Abierto'
              ? `Mínimo S/ ${item.costo_unitario.toFixed(2)} · Margen S/ ${(item.precio_unitario - item.costo_unitario).toFixed(2)}`
              : `Costo S/ ${item.costo_unitario.toFixed(2)}`)
          : '';
        return `
          <div class="pos-item${item.es_regalo ? ' regalo' : ''}">
            <div class="pos-item-fila">
              <img src="${escaparHTML(datos.thumbnail(item.imagen_url) || IMG_DEFAULT)}" alt="" onerror="this.onerror=null;this.src='${IMG_DEFAULT}'">
              <div class="pos-item-info">
                <strong>${escaparHTML(item.cantidad)}× ${escaparHTML(item.nombre)}</strong>
                <span class="pos-item-meta">${item.es_regalo ? '🎁 GRATIS' : `${escaparHTML(item.tipo)} · ${escaparHTML(item.tamano)}`}${item.codigo ? ` · ${escaparHTML(item.codigo)}` : ''}</span>
                ${item.es_regalo ? '' : `<label class="pos-item-precio">S/ <input type="number" step="0.01" min="0.01" value="${precioUnitario}" inputmode="decimal" onchange="editarPrecioCarrito(${idx}, this.value)" aria-label="Precio unitario de ${escaparHTML(item.nombre)}"> c/u</label>`}
                ${detalleCosto ? `<small class="pos-item-costo">${detalleCosto}</small>` : ''}
              </div>
              <div class="pos-item-derecha">
                <strong>S/ ${Number(item.subtotal || 0).toFixed(2)}</strong>
                <button type="button" onclick="eliminarDelCarrito(${idx})" class="pos-item-borrar" aria-label="Quitar ${escaparHTML(item.nombre)} del carrito">✕</button>
              </div>
            </div>
            <div class="pos-item-acciones">
              <div class="cart-quantity-controls"><button type="button" onclick="ajustarCantidadCarrito(${idx}, -1)" aria-label="Restar una unidad">−</button><span>${item.cantidad}</span><button type="button" onclick="ajustarCantidadCarrito(${idx}, 1)" aria-label="Sumar una unidad">+</button></div>
              <button type="button" onclick="imprimirEtiquetaCarrito(${idx})" class="btn-sec pos-item-etiqueta" ${window.AlphaP15?.ocupada ? 'disabled' : ''}>🏷️ Imprimir etiqueta</button>
            </div>
          </div>
        `;
      }).join('');

      document.getElementById('txtTotalVenta').innerText = `Total a cobrar: ${totalTexto}`;
    }

    document.getElementById('formStock').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!esAdmin()) return alert('Acceso denegado: Solo los administradores pueden crear nuevos productos.');

      const tipo = document.getElementById('stkTipo').value;
      const nombreInput = document.getElementById('stkNombre').value.trim();
      const imagenInput = document.getElementById('stkImagen').value.trim();
      const audioFile = document.getElementById('stkAudio').files[0];
      const cantidadReg = parseInt(document.getElementById('stkCantidad').value) || 1;
      const precioMontoInput = parseFloat(document.getElementById('stkPrecio').value) || 0;
      const precioSugeridoInput = parseFloat(document.getElementById('stkPrecioSugerido').value) || 0;

      let tamanoValor = null;
      if (tipo === 'Decant Vacío') {
        tamanoValor = document.getElementById('stkTamanoVacios').value;
      } else {
        tamanoValor = document.getElementById('stkTamanoBotella').value;
      }

      let costoUnitarioCalculado = precioMontoInput;
      if (tipo === 'Decant Vacío' && cantidadReg > 0) {
        costoUnitarioCalculado = precioMontoInput / cantidadReg;
      }

      const nuevo = {
        nombre: nombreInput,
        tipo: tipo,
        tamano: tamanoValor,
        precio: costoUnitarioCalculado,
        precio_sugerido: precioSugeridoInput,
        precio_decant_3ml: tipo === 'Perfume Sellado' ? (document.getElementById('stkPrecioDecant3').value === '' ? null : parseFloat(document.getElementById('stkPrecioDecant3').value)) : null,
        precio_decant_5ml: tipo === 'Perfume Sellado' ? (document.getElementById('stkPrecioDecant5').value === '' ? null : parseFloat(document.getElementById('stkPrecioDecant5').value)) : null,
        precio_decant_10ml: tipo === 'Perfume Sellado' ? (document.getElementById('stkPrecioDecant10').value === '' ? null : parseFloat(document.getElementById('stkPrecioDecant10').value)) : null,
        precio_decant_30ml: tipo === 'Perfume Sellado' ? (document.getElementById('stkPrecioDecant30').value === '' ? null : parseFloat(document.getElementById('stkPrecioDecant30').value)) : null,
        stock: cantidadReg,
        ubicacion_stock: ['Perfume Sellado', 'Perfume para Decant'].includes(tipo) ? 'Tienda Local' : null,
        imagen_url: imagenInput || null,
        audio_url: null
      };

      if (audioFile) {
        if (!audioFile.type.startsWith('audio/')) return alert('Selecciona un archivo de audio válido.');
        if (audioFile.size > 20 * 1024 * 1024) return alert('El audio debe pesar menos de 20 MB.');
        const extension = (audioFile.name.split('.').pop() || 'audio').toLowerCase().replace(/[^a-z0-9]/g, '');
        const rutaAudio = `${crypto.randomUUID()}.${extension || 'audio'}`;
        const { error: errorAudio } = await client.storage.from('catalogo-audios').upload(rutaAudio, audioFile, {
          contentType: audioFile.type,
          cacheControl: '3600',
          upsert: false
        });
        if (errorAudio) return alert('No se pudo subir el audio. Revisa la configuración de almacenamiento: ' + errorAudio.message);
        nuevo.audio_url = client.storage.from('catalogo-audios').getPublicUrl(rutaAudio).data.publicUrl;
      }

      const { data: productoCreado, error } = await client.from('productos').insert([nuevo]).select('id').single();
      if (error) {
        if (nuevo.audio_url) {
          const rutaAudio = nuevo.audio_url.split('/catalogo-audios/').pop();
          if (rutaAudio) await client.storage.from('catalogo-audios').remove([decodeURIComponent(rutaAudio)]);
        }
        alert('Error: ' + error.message);
      }
      else {
        const errorMovimiento = await registrarMovimientoInventario({
          producto_id: String(productoCreado.id),
          producto_nombre: nuevo.nombre,
          producto_tipo: nuevo.tipo,
          producto_tamano: nuevo.tamano,
          tipo_movimiento: 'alta_inicial',
          cantidad: cantidadReg,
          ubicacion_destino: nuevo.ubicacion_stock,
          costo_unitario: costoUnitarioCalculado,
          costo_total: costoUnitarioCalculado * cantidadReg
        });
        const productoParaAbastecer = {
          id: productoCreado.id,
          nombre: nuevo.nombre,
          tipo: nuevo.tipo,
          tamano: nuevo.tamano,
          precio: nuevo.precio,
          precio_sugerido: nuevo.precio_sugerido,
          precio_decant_3ml: nuevo.precio_decant_3ml,
          precio_decant_5ml: nuevo.precio_decant_5ml,
          precio_decant_10ml: nuevo.precio_decant_10ml,
          precio_decant_30ml: nuevo.precio_decant_30ml,
          stock: cantidadReg,
          ml_restantes: nuevo.tipo === 'Perfume para Decant' ? cantidadReg * (parseInt(tamanoValor) || 100) : null,
          ubicacion_stock: nuevo.ubicacion_stock,
          imagen_url: nuevo.imagen_url,
          audio_url: nuevo.audio_url
        };
        if (errorMovimiento) alert('El producto se creó, pero no se pudo guardar su movimiento. Ejecuta la configuración SQL del historial y vuelve a registrar la compra si corresponde.');
        document.getElementById('formStock').reset();
        toggleCamposStock();
        cerrarModalCrearProducto();
        void cargarTodo();
        if (nuevo.ubicacion_stock) {
          mostrarAviso('Producto registrado en Tienda Local. Ahora puedes abastecer los carros.', 'success');
          abrirModalAbastecerProducto(productoParaAbastecer);
        } else {
          alert('Registrado correctamente');
        }
      }
    });

    // Evita que una petición de red sin respuesta deje la venta "procesando" para siempre.
    // Si el navegador lo permite, aborta la consulta y rechaza con un mensaje claro.
    function peticionConLimite(consulta, ms, mensaje) {
      const limite = ms || 20000;
      const controlador = typeof AbortController !== 'undefined' ? new AbortController() : null;
      let peticion = consulta;
      try {
        if (controlador && typeof consulta.abortSignal === 'function') peticion = consulta.abortSignal(controlador.signal);
      } catch (_) { peticion = consulta; }
      let temporizador;
      const tiempo = new Promise((_, rechazar) => {
        temporizador = setTimeout(() => {
          try { controlador?.abort(); } catch (_) {}
          const error = new Error(mensaje || 'La conexión tardó demasiado. Revisa tu internet e inténtalo de nuevo.');
          error.esTiempoDeEspera = true;
          rechazar(error);
        }, limite);
      });
      return Promise.race([peticion, tiempo]).finally(() => clearTimeout(temporizador));
    }

    async function restaurarReservaStock(reservas) {
      for (const reserva of [...reservas].reverse()) {
        try {
          if (reserva.mlAnterior !== undefined) {
            const { error } = await peticionConLimite(client.from('productos').update({ ml_restantes: reserva.mlAnterior, stock: reserva.stockAnterior }).eq('id', reserva.id).eq('ml_restantes', reserva.mlReservado), 20000, 'No se pudo devolver el líquido reservado a tiempo.');
            if (error) console.error('No se pudo devolver el líquido reservado.', reserva.id, error);
            continue;
          }
          const { data, error } = await peticionConLimite(client.from('productos')
            .update({ stock: reserva.stockAnterior })
            .eq('id', reserva.id)
            .eq('stock', reserva.stockReservado)
            .select('id')
            .maybeSingle(), 20000, 'No se pudo revertir la reserva a tiempo.');
          if (error || !data) console.error('No se pudo revertir una reserva de stock; requiere revisión manual.', reserva.id, error);
        } catch (error) {
          console.error('No se pudo revertir una reserva de stock; requiere revisión manual.', reserva.id, error);
        }
      }
    }

    async function reservarStockVenta(items) {
      const cantidades = new Map();
      const consumosMl = new Map();
      items.forEach(item => {
        let productoId = null;
        if (item.tipo === 'Perfume Sellado' || item.tipo === 'Decant Vacío') productoId = item.producto_id;
        else if (item.tipo === 'Decant') {
          const envase = buscarEnvaseDecantDisponible(item.tamano);
          if (envase) productoId = envase.id;
        }
        if (productoId !== null) cantidades.set(productoId, (cantidades.get(productoId) || 0) + Number(item.cantidad || 0));
        if (item.tipo === 'Decant') consumosMl.set(item.producto_id, (consumosMl.get(item.producto_id) || 0) + (parseInt(item.tamano) || 3) * Number(item.cantidad || 0));
        else if (item.tipo === 'Perfume Abierto') consumosMl.set(item.producto_id, (consumosMl.get(item.producto_id) || 0) + Number(item.ml_vendido || 0));
      });
      const reservas = [];
      try {
        for (const [id, ml] of [...consumosMl.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0])))) {
          const { data: perfume, error } = await peticionConLimite(
            client.from('productos').select('ml_restantes,stock,tamano').eq('id', id).single(),
            20000,
            'La conexión tardó demasiado al verificar el líquido del perfume. Revisa tu internet e inténtalo de nuevo.'
          );
          if (error || !perfume) throw new Error('No se pudo verificar el líquido del perfume abierto.');
          const mlAnterior = Number(perfume.ml_restantes ?? (Number(perfume.stock) * (parseInt(perfume.tamano) || 100)));
          if (mlAnterior < ml) throw new Error(`Quedan ${mlAnterior} ml en uno de los frascos abiertos; se necesitan ${ml} ml.`);
          const mlReservado = Math.max(0, mlAnterior - ml);
          // Verter un decant no elimina la botella: si en esta fila hay 2 frascos
          // abiertos deben seguir siendo 2. Solo se pone en 0 cuando no queda líquido.
          const stockReservado = mlReservado > 0 ? Math.max(1, Number(perfume.stock) || 1) : 0;
          const { data: actualizado, error: errUpdate } = await peticionConLimite(
            client.from('productos').update({ ml_restantes: mlReservado, stock: stockReservado })
              .eq('id', id).eq('ml_restantes', perfume.ml_restantes).select('id').maybeSingle(),
            20000,
            'La conexión tardó demasiado al descontar el líquido del perfume. Revisa tu internet e inténtalo de nuevo.'
          );
          if (errUpdate) throw new Error('No se pudo descontar el líquido: ' + errUpdate.message);
          // El valor NULL identifica frascos antiguos previos a la migración; reintentar una vez con su valor inicial inferido.
          if (!actualizado && perfume.ml_restantes == null) {
            const { data: actualizadoLegacy, error: errLegacy } = await peticionConLimite(
              client.from('productos').update({ ml_restantes: mlReservado, stock: stockReservado }).eq('id', id).is('ml_restantes', null).select('id').maybeSingle(),
              20000,
              'La conexión tardó demasiado al descontar el líquido del perfume. Revisa tu internet e inténtalo de nuevo.'
            );
            if (errLegacy || !actualizadoLegacy) throw new Error('El inventario del perfume cambió durante la venta; vuelve a intentarlo.');
          } else if (!actualizado) throw new Error('El inventario del perfume cambió durante la venta; vuelve a intentarlo.');
          reservas.push({ id, mlAnterior, mlReservado, stockAnterior: Number(perfume.stock) });
        }
        for (const [id, cantidad] of [...cantidades.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0])))) {
          const { data: producto, error: errorLectura } = await peticionConLimite(
            client.from('productos').select('stock').eq('id', id).single(),
            20000,
            'La conexión tardó demasiado al verificar el stock. Revisa tu internet e inténtalo de nuevo.'
          );
          if (errorLectura || !producto) throw new Error('No se pudo verificar el stock del producto ' + id + '.');
          const stockAnterior = Number(producto.stock);
          if (stockAnterior < cantidad) throw new Error('Stock insuficiente. Actualiza el inventario antes de registrar la venta.');
          const stockReservado = stockAnterior - cantidad;
          const { data: actualizado, error: errorActualizacion } = await peticionConLimite(
            client.from('productos')
              .update({ stock: stockReservado }).eq('id', id).eq('stock', stockAnterior).select('id').maybeSingle(),
            20000,
            'La conexión tardó demasiado al descontar el stock. Revisa tu internet e inténtalo de nuevo.'
          );
          if (errorActualizacion) throw new Error('No se pudo descontar el stock: ' + errorActualizacion.message);
          if (!actualizado) throw new Error('El inventario cambió mientras procesabas la venta. Revisa el carrito e inténtalo de nuevo.');
          reservas.push({ id, stockAnterior, stockReservado });
        }
        return reservas;
      } catch (error) {
        await restaurarReservaStock(reservas);
        throw error;
      }
    }

    document.getElementById('formVenta').addEventListener('submit', async (e) => {
      e.preventDefault();
      
      if (procesandoVenta) return;
      if (!carritoVenta.length) return alert('¡Agrega al menos un producto al carrito antes de procesar la venta!');
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return alert('Sin conexión a internet. La venta no se registró; vuelve a intentarlo cuando se restablezca la conexión.');
      }

      const btnSubmit = document.getElementById('btnSubmitVenta');
      let reservaStock = [];
      let ventaGuardada = false;
      let insertEnviado = false;
      
      try {
        procesandoVenta = true;
        btnSubmit.disabled = true;
        btnSubmit.innerText = '⏳ Procesando Venta...';

        const canal = document.getElementById('vtaCanal').value;
        const metodoPago = document.getElementById('vtaMetodoPago').value;
        const notasTexto = document.getElementById('vtaNotas').value.trim();
        const totalMonto = carritoVenta.reduce((acc, item) => acc + item.subtotal, 0);
        const totalCosto = carritoVenta.reduce((acc, item) => acc + item.costo_total, 0);
        
        const gananciaNetaVenta = totalMonto - totalCosto;

        const rutaComprobante = comprobanteBase64
          ? await guardarComprobanteEnStorage(comprobanteBase64)
          : null;

        reservaStock = await reservarStockVenta(carritoVenta);

        const resumenNombres = carritoVenta.map(i => `${i.cantidad}x ${i.nombre} (${i.tamano})`).join(', ');
        const primerTipo = carritoVenta[0] ? carritoVenta[0].tipo : 'Venta Mixta';

        const venta = {
          producto_nombre: resumenNombres,
          tipo_venta: primerTipo,
          monto_total: totalMonto,
          ganancia_neta: gananciaNetaVenta,
          vendedor_email: usuarioActual.email,
          ubicacion_venta: `${canal} (${metodoPago})`,
          detalles: carritoVenta,
          comprobante_url: rutaComprobante,
          notas: notasTexto || null
        };

        insertEnviado = true;
        const { data: ventaRegistrada, error } = await peticionConLimite(
          client.from('ventas').insert([venta]).select(VENTAS_COLUMNAS).single(),
          45000,
          'El servidor tardó demasiado en confirmar la venta.'
        );
        if (error) {
          await restaurarReservaStock(reservaStock);
          reservaStock = [];
          alert('Error al registrar la venta: ' + error.message);
        } else {
          ventaGuardada = true;
          ultimaVentaTicket = ventaRegistrada;
          document.getElementById('ticketVentaEstado').textContent = 'Venta #' + ventaRegistrada.id + ' registrada correctamente.';
          document.getElementById('ticketVentaReciente').classList.remove('hidden');

          // --- REPRODUCIR SONIDO AL TENER ÉXITO ---
          sonidoVenta.currentTime = 0; // Reinicia el audio si se presiona varias veces seguidas
          sonidoVenta.play().catch(err => {
              console.warn("El navegador bloqueó la reproducción automática del audio:", err);
          });

          const audioVentaFinalizado = new Promise(resolve => {
            if (sonidoVenta.paused || sonidoVenta.ended) return resolve();
            const terminar = () => resolve();
            sonidoVenta.addEventListener('ended', terminar, { once: true });
            sonidoVenta.addEventListener('error', terminar, { once: true });
            setTimeout(terminar, Number.isFinite(sonidoVenta.duration) ? sonidoVenta.duration * 1000 + 1500 : 20000);
          });

          const agotadosEnVenta = reservaStock.filter(r => r.mlAnterior !== undefined && Number(r.mlReservado) === 0);
          if (agotadosEnVenta.length) {
            const agotados = agotadosEnVenta.map(r => listaProductos.find(p => String(p.id) === String(r.id))?.nombre || 'Perfume').join(', ');
            alert(`⚠️ Se agotó el perfume abierto: ${agotados}. Abre un frasco sellado para reponerlo.`);
          }

          // La venta ya está guardada: marcamos como vendidos solo los códigos
          // que se escanearon para esta venta. Si la función SQL no existe,
          // la venta queda igual y solo se avisa en la consola.
          const codigosVendidos = [...new Set(carritoVenta.map(item => item.codigo).filter(Boolean))];
          if (codigosVendidos.length) {
            try {
              const { error: errorMarcado } = await client.rpc('alpha_marcar_codigos_vendidos', { p_codigos: codigosVendidos });
              if (errorMarcado) console.warn('No se pudieron marcar los códigos como vendidos:', errorMarcado.message || errorMarcado);
            } catch (errorMarcado) {
              console.warn('No se pudieron marcar los códigos como vendidos:', errorMarcado);
            }
          }

          // La venta ya está guardada: liberamos la interfaz de inmediato.
          // La meta diaria, el borrador y la caja corren aparte para que una
          // demora de red no vuelva a dejar el botón en "Procesando Venta...".
          carritoVenta = [];
          comprobanteBase64 = null;
          document.getElementById('vtaNotas').value = '';
          document.getElementById('vtaFotoComprobante').value = '';
          document.getElementById('previewComprobanteContainer').classList.add('hidden');
          renderizarCarrito();
          document.getElementById('itemBuscador').value = '';
          actualizarOpcionesVenta();
          refrescarCajaDelDia();
          mostrarAviso('Venta registrada correctamente. Puedes imprimir el ticket desde el Historial.', 'success');

          comprobarMetaVentasDiaria(audioVentaFinalizado).catch(err => console.warn('No se pudo comprobar la meta diaria de ventas:', err));
          borrarBorradorVenta().catch(err => console.warn('No se pudo borrar el borrador de venta:', err));
          cargarTodo();
        }
      } catch (err) {
        const noConfirmada = insertEnviado && err && err.esTiempoDeEspera;
        // Si la venta nunca llegó a guardarse, devolvemos el stock reservado.
        // Si el tiempo se agotó al confirmar la venta, no tocamos el stock:
        // el servidor pudo haberla guardado y hay que verificarlo manualmente.
        if (!ventaGuardada && reservaStock.length && !noConfirmada) await restaurarReservaStock(reservaStock);
        const detalleError = err?.name === 'AbortError'
          ? 'La conexión se interrumpió antes de confirmar la venta.'
          : (err?.message || 'Error desconocido.');
        if (noConfirmada) {
          alert('No se pudo confirmar la venta a tiempo.\n\n' + detalleError + '\n\nNO vuelvas a registrarla todavía: revisa el Historial y el inventario. Si la venta aparece allí, ya quedó guardada; si no aparece, puedes intentarlo de nuevo.');
        } else {
          alert('Ocurrió un error inesperado al procesar la venta: ' + detalleError + '\n\nAntes de volver a registrarla, revisa el Historial para evitar un cobro o descuento duplicado.');
        }
      } finally {
        procesandoVenta = false;
        if (sesionPendienteDeLimpiar) {
          sesionPendienteDeLimpiar = false; limpiarDatosPrivados(); usuarioActual = null;
        }
        btnSubmit.disabled = false;
        btnSubmit.textContent = `💳 Cobrar S/ ${carritoVenta.reduce((acc, item) => acc + Number(item.subtotal || 0), 0).toFixed(2)}`;
      }
    });

    ['vtaNotas', 'vtaCanal', 'vtaMetodoPago'].forEach(id => {
      const campo = document.getElementById(id);
      campo.addEventListener('input', guardarBorradorVenta);
      campo.addEventListener('change', () => {
        if (id === 'vtaCanal') {
          if (!carritoCompatibleConCanal(campo.value)) {
            const primerItem = carritoVenta[0];
            const producto = listaProductos.find(p => String(p.id) === String(primerItem.producto_id));
            campo.value = primerItem.ubicacion_stock || producto?.ubicacion_stock || 'Tienda Local';
            alert('Para cambiar la ubicación de la venta, primero retira del carrito los productos agregados desde la otra ubicación.');
          } else if (UBICACIONES_INVENTARIO.includes(campo.value) && campo.value !== ubicacionAsignada && usuarioActual) {
            ubicacionAsignada = campo.value;
            guardarPuntoTrabajoHoy(usuarioActual.email, campo.value);
            grupoSeleccionadoVenta = null;
            aplicarRestriccionUbicacion();
            filtrarPerfumesVenta();
            void sincronizarPuntoTrabajoConNube(campo.value);
          }
        }
        guardarBorradorVenta();
      });
    });

    function imprimirTicketVenta(indice) {
      const venta = listaVentasCache[indice];
      if (!venta) return alert('No se encontró la venta. Actualiza el historial e inténtalo nuevamente.');
      void imprimirTicket(venta);
    }

    async function cargarHistorial() {
      const revision = ++historialRevision;
      const fechaDesde = document.getElementById('fechaReporteDesde').value;
      const fechaHasta = document.getElementById('fechaReporteHasta').value;
      if (fechaDesde && fechaHasta && fechaDesde > fechaHasta) {
        document.getElementById('listaVentas').innerHTML = '<p class="empty-msg">La fecha inicial debe ser anterior a la fecha final.</p>';
        renderizarGraficoVentas({});
        actualizarGraficoVendedores();
        return;
      }
      const epoch = datos.privateCache.epoch;
      const [ventasCargadas, respuestaNotas] = await Promise.all([
        leerVentas(fechaDesde, fechaHasta),
        lecturaParcial(leerLista('notas:' + fechaDesde + ':' + fechaHasta, () => datos.dates(client.from('cierres_caja_notas').select('fecha,nota'), 'fecha', fechaDesde, fechaHasta, true).order('fecha', { ascending: false })))
      ]);
      if (revision !== historialRevision || epoch !== datos.privateCache.epoch || fechaDesde !== document.getElementById('fechaReporteDesde').value || fechaHasta !== document.getElementById('fechaReporteHasta').value) return;
      listaVentasCache = ventasCargadas;
      const notasCierre = respuestaNotas.data;
      const errorNotasCierre = respuestaNotas.error;
      if (errorNotasCierre) {
        notasCierreCache = {};
        console.warn('No se pudieron cargar las notas de cierre de caja:', errorNotasCierre.message);
      } else {
        notasCierreCache = Object.fromEntries((notasCierre || []).map(item => [item.fecha, item.nota || '']));
      }
      const ventasDelRango = listaVentasCache.filter(v => {
        const fecha = new Date(v.fecha);
        const clave = datos.dayInLima(fecha);
        return (!fechaDesde || clave >= fechaDesde) && (!fechaHasta || clave <= fechaHasta);
      });
      const ventas = historialBusqueda ? ventasDelRango.filter(v => {
        const textoBusqueda = normalizarTexto([
          v.producto_nombre, v.vendedor_email, v.ubicacion_venta, v.notas,
          ...(Array.isArray(v.detalles) ? v.detalles.map(detalle => detalle.nombre) : [])
        ].join(' '));
        return textoBusqueda.includes(historialBusqueda);
      }) : ventasDelRango;

      const resumenMasVendidos = document.getElementById('resumenMasVendidos');
      const conteoProductos = new Map();
      ventas.forEach(v => (Array.isArray(v.detalles) ? v.detalles : []).forEach(item => {
        if (item.es_regalo) return;
        const etiquetaTipo = item.tipo === 'Decant' ? `Decant ${item.tamano}` : item.tipo === 'Perfume Abierto' ? 'Perfume abierto entero' : item.tipo === 'Perfume Sellado' ? 'Perfume entero' : item.tipo === 'Decant Vacío' ? `Decant vacío ${item.tamano}` : null;
        if (!etiquetaTipo) return;
        const llave = `${item.nombre}|||${etiquetaTipo}`;
        const actual = conteoProductos.get(llave) || { nombre: item.nombre, tipo: etiquetaTipo, unidades: 0 };
        actual.unidades += Number(item.cantidad || 1);
        conteoProductos.set(llave, actual);
      }));
      if (resumenMasVendidos) {
        const mejores = [...conteoProductos.values()].sort((a, b) => b.unidades - a.unidades).slice(0, 10);
        resumenMasVendidos.innerHTML = `<h4 style="margin:0 0 8px;color:var(--gold-light)">🏆 Más vendidos en el período</h4>${mejores.length ? mejores.map((p, i) => `<p style="margin:5px 0">${i + 1}. ${escaparHTML(p.nombre)} · ${escaparHTML(p.tipo)}: <strong>${p.unidades} vendidos</strong></p>`).join('') : '<p class="empty-msg">Aún no hay detalle de productos para este período.</p>'}`;
      }
      
      const contenedor = document.getElementById('listaVentas');
      
      const pintarKpi = (id, texto) => { const elemento = document.getElementById(id); if (elemento) elemento.textContent = texto; };
      if (!ventas || !ventas.length) {
        pintarKpi('histTotal', 'S/ 0.00');
        pintarKpi('histVentas', '0');
        pintarKpi('histTicket', 'S/ 0.00');
        pintarKpi('histGanancia', 'S/ 0.00');
        contenedor.innerHTML = historialBusqueda
          ? '<p class="empty-msg">No hay ventas que coincidan con la búsqueda.</p>'
          : '<p class="empty-msg">No hay ventas registradas aún.</p>';
        renderizarGraficoVentas({});
        actualizarGraficoVendedores();
        return;
      }

      let catalogo = listaProductos;
      if (!catalogo || !catalogo.length) {
        const prods = await leerLista('productos', () => client.from('productos').select(PRODUCTOS_COLUMNAS).order('id', { ascending: false }));
        if (revision !== historialRevision) return;
        catalogo = (prods || []).map(producto => ({ ...producto, ubicacion_stock: normalizarUbicacion(producto.ubicacion_stock) }));
        listaProductos = catalogo;
      }

      const esUsuarioAdmin = esAdmin();
      const grupos = {};
      
      ventas.forEach((v, index) => {
        const fechaObj = new Date(v.fecha);
        const claveFechaLocal = datos.dayInLima(fechaObj);

        if (!grupos[claveFechaLocal]) {
          grupos[claveFechaLocal] = {
            fechaFormateada: fechaObj.toLocaleDateString('es-ES', { timeZone: 'America/Lima', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }),
            etiquetaCorta: fechaObj.toLocaleDateString('es-ES', { timeZone: 'America/Lima', day: '2-digit', month: 'short' }),
            ventas: [],
            totalGanado: 0,
            gananciaNetaTotal: 0,
            metodos: { Yape: 0, Efectivo: 0, Tarjeta: 0, Otros: 0 },
            efectivoPorCanal: {}
          };
        }
        
        let ganNeta = 0;
        const montoVenta = parseFloat(v.monto_total || 0);

        if (Array.isArray(v.detalles) && v.detalles.some(item => item.tipo === 'Decant' || item.tipo === 'Decant Vacío')) {
          const costoActualizado = v.detalles.reduce((total, item) => {
            const costo = item.tipo === 'Decant'
              ? recalcularCostoDecant(item, catalogo)
              : item.tipo === 'Decant Vacío'
                ? obtenerCostoUnitarioEnvase(item.tamano, catalogo)
                : (Number(item.costo_unitario) || 0);
            return total + costo * (parseInt(item.cantidad) || 1);
          }, 0);
          ganNeta = montoVenta - costoActualizado;
        } else if (v.ganancia_neta !== undefined && v.ganancia_neta !== null && Number.isFinite(parseFloat(v.ganancia_neta))) {
          ganNeta = parseFloat(v.ganancia_neta);
        } else if (Array.isArray(v.detalles) && v.detalles.length > 0) {
          let costoTotalCalculado = 0;

          v.detalles.forEach(item => {
            let cUnit = parseFloat(item.costo_unitario || 0);
            const cant = parseInt(item.cantidad) || 1;
            const pUnit = parseFloat(item.precio_unitario || 0);

            if (item.tipo === 'Decant Vacío') {
              cUnit = obtenerCostoUnitarioEnvase(item.tamano, catalogo);
            }
            
            if (item.tipo === 'Perfume Abierto') {
              // Si el costo se ajustó a mano en esa venta, se respeta. Si no, se
              // recalcula con el costo vigente del frasco y los ml vendidos, para
              // que una corrección de costo actualice también el historial.
              if (!item.costo_es_personalizado) {
                const prodObj = catalogo.find(p => String(p.id) === String(item.producto_id)) ||
                                catalogo.find(p => String(p.nombre || '').toLowerCase() === String(item.nombre || '').toLowerCase());
                if (prodObj) cUnit = costoFrascoAbierto(prodObj, Number(item.ml_vendido) || parseInt(item.tamano) || 0);
              }
            } else if (item.tipo !== 'Decant Vacío' && (cUnit === 0 || cUnit >= pUnit)) {
              const prodObj = catalogo.find(p => p.id === item.producto_id) || 
                              catalogo.find(p => p.nombre.toLowerCase() === (item.nombre || '').toLowerCase());
              
              if (prodObj) {
                const precioBotella = parseFloat(prodObj.precio || 0);
                cUnit = item.tipo === 'Decant' ? recalcularCostoDecant(item, catalogo) : precioBotella;
              }
            }
            costoTotalCalculado += (Number.isFinite(cUnit) ? cUnit : 0) * cant;
          });

          ganNeta = montoVenta - costoTotalCalculado;
        } else {
          ganNeta = montoVenta * 0.50;
        }

        v._gananciaCalculada = ganNeta;

        grupos[claveFechaLocal].ventas.push({ venta: v, indexGlobal: listaVentasCache.indexOf(v), gananciaNetaCalculada: ganNeta });
        grupos[claveFechaLocal].totalGanado += montoVenta;
        grupos[claveFechaLocal].gananciaNetaTotal += ganNeta;

        // Totales del día por método de pago (para el cierre de caja diario).
        const metodoVenta = metodoDePagoDeVenta(v.ubicacion_venta);
        const grupoDia = grupos[claveFechaLocal];
        grupoDia.metodos[metodoVenta] = (grupoDia.metodos[metodoVenta] || 0) + montoVenta;
        if (metodoVenta === 'Efectivo') {
          const canalVenta = canalDeVenta(v.ubicacion_venta);
          grupoDia.efectivoPorCanal[canalVenta] = (grupoDia.efectivoPorCanal[canalVenta] || 0) + montoVenta;
        }
      });

      const totalPeriodo = ventas.reduce((suma, v) => suma + (Number(v.monto_total) || 0), 0);
      const gananciaPeriodo = ventas.reduce((suma, v) => suma + (Number(v._gananciaCalculada) || 0), 0);
      pintarKpi('histTotal', `S/ ${totalPeriodo.toFixed(2)}`);
      pintarKpi('histVentas', String(ventas.length));
      pintarKpi('histTicket', `S/ ${(totalPeriodo / ventas.length).toFixed(2)}`);
      pintarKpi('histGanancia', `S/ ${gananciaPeriodo.toFixed(2)}`);

      renderizarGraficoVentas(grupos);
      actualizarGraficoVendedores();

      const clavesOrdenadas = Object.keys(grupos).sort().reverse();

      contenedor.innerHTML = clavesOrdenadas.map((clave, dayIdx) => {
        const grupo = grupos[clave];
        const numVentas = grupo.ventas.length;
        const totalVentaSoles = grupo.totalGanado.toFixed(2);
        const gananciaNetaSoles = grupo.gananciaNetaTotal.toFixed(2);
        const esPrimerDia = dayIdx === 0;
        const notaCierre = notasCierreCache[clave] || '';
        const efectivoDia = grupo.metodos.Efectivo || 0;
        const efectivoLocalDia = grupo.efectivoPorCanal['Tienda Local'] || 0;
        const efectivoMovil1Dia = grupo.efectivoPorCanal['Alpha Móvil 1'] || 0;
        const efectivoMovil2Dia = grupo.efectivoPorCanal['Alpha Móvil 2'] || 0;
        const efectivoBarberiaDia = grupo.efectivoPorCanal['Barbería'] || 0;
        const chipCierre = (etiqueta, monto) => `<span style="background:rgba(2,19,38,.6); border:1px solid var(--border); border-radius:6px; padding:6px 10px; font-size:.75rem; color:var(--muted);">${etiqueta} <strong style="color:var(--ivory);">S/ ${monto.toFixed(2)}</strong></span>`;
        const chipsMetodosDia = [
          chipCierre('📱 Yape / Plin', grupo.metodos.Yape || 0),
          chipCierre('💵 Efectivo', efectivoDia),
          chipCierre('💳 Tarjeta', grupo.metodos.Tarjeta || 0)
        ];
        if (grupo.metodos.Otros) chipsMetodosDia.push(chipCierre('🧾 Otros', grupo.metodos.Otros));
        const panelCajaDia = `
          <section style="background:rgba(2,19,38,.4); border:1px solid var(--border); border-radius:8px; padding:10px; margin-bottom:10px;" aria-label="Cierre de caja del día">
            <p style="margin:0 0 8px; font-size:.78rem; color:var(--gold-light); font-weight:700;">💰 Totales del día por método de pago</p>
            <div style="display:flex; flex-wrap:wrap; gap:8px;">${chipsMetodosDia.join('')}</div>
            <p style="margin:10px 0 6px; font-size:.75rem; color:var(--muted);">💵 Efectivo recibido por punto de venta</p>
            <div style="display:flex; flex-wrap:wrap; gap:8px;">
              ${chipCierre('🏪 Tienda Local', efectivoLocalDia)}
              ${chipCierre('🚐 Móvil 1', efectivoMovil1Dia)}
              ${chipCierre('🚐 Móvil 2', efectivoMovil2Dia)}
              ${chipCierre('💈 Barbería', efectivoBarberiaDia)}
            </div>
            <p style="margin:10px 0 0; font-size:.85rem;"><strong style="color:#a3e6af;">💵 Efectivo que debe haber en caja este día: S/ ${efectivoDia.toFixed(2)}</strong></p>
          </section>`;
        const panelNotaCierre = esUsuarioAdmin
          ? `<section class="cash-note-editor"><label for="notaCierre-${clave}">📝 Nota del cierre de caja</label><textarea id="notaCierre-${clave}" maxlength="2000" rows="3" placeholder="Ej.: Fue un buen día porque hubo un evento en el local.">${escaparHTML(notaCierre)}</textarea><button type="button" class="btn-add" id="btnNotaCierre-${clave}" onclick="guardarNotaCierre('${clave}')">Guardar nota</button></section>`
          : notaCierre.trim() ? `<div class="cash-note-readonly"><strong>📝 Nota del cierre:</strong> ${escaparHTML(notaCierre)}</div>` : '';

        const htmlVentas = grupo.ventas.map(item => {
          const v = item.venta;
          const idx = item.indexGlobal;
          const gNeta = item.gananciaNetaCalculada.toFixed(2);
          const detallesVenta = Array.isArray(v.detalles) ? v.detalles : [];
          const lineasDetalle = detallesVenta.map(detalle => {
            const cantidad = Number(detalle.cantidad) || 1;
            const precioUnitario = Number(detalle.precio_unitario) || 0;
            const cobrado = Number(detalle.subtotal ?? (precioUnitario * cantidad)) || 0;
            let productoImagen = catalogo.find(p => String(p.id) === String(detalle.producto_id)) ||
              catalogo.find(p => p.nombre?.toLowerCase() === (detalle.nombre || '').toLowerCase());
            let costoProductoUnitario = Number(detalle.costo_unitario) || 0;
            let costoEnvaseUnitario = 0;
            if (detalle.tipo === 'Decant') {
              const perfume = productoImagen;
              const ml = parseInt(detalle.tamano) || 3;
              const mlBase = parseInt(perfume?.tamano) || 100;
              costoProductoUnitario = perfume
                ? ((Number(perfume.precio) || 0) / mlBase) * ml
                : Math.max(0, costoProductoUnitario - 1);
              costoEnvaseUnitario = obtenerCostoUnitarioEnvase(detalle.tamano, catalogo);
            } else if (detalle.tipo === 'Decant Vacío') {
              costoProductoUnitario = obtenerCostoUnitarioEnvase(detalle.tamano, catalogo);
            }
            const costoProducto = costoProductoUnitario * cantidad;
            const costoEnvase = costoEnvaseUnitario * cantidad;
            return {
              nombre: detalle.nombre,
              tipo: detalle.tipo === 'Decant' ? `Decant ${detalle.tamano}` : detalle.tipo === 'Perfume Abierto' ? 'Perfume abierto (frasco entero)' : detalle.tipo === 'Decant Vacío' ? `Envase vacío ${detalle.tamano}` : 'Perfume',
              imagen: detalle.imagen_url || productoImagen?.imagen_url || IMG_DEFAULT,
              esDecant: detalle.tipo === 'Decant',
              cantidad, cobrado, costoProducto, costoEnvase,
              costoLinea: costoProducto + costoEnvase
            };
          });
          const costoTotalVenta = lineasDetalle.length
            ? lineasDetalle.reduce((total, linea) => total + linea.costoLinea, 0)
            : Number(v.monto_total || 0) - item.gananciaNetaCalculada;
          const desgloseHTML = lineasDetalle.length
            ? lineasDetalle.map(linea => `<div style="display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--border);"><img width="68" height="68" src="${escaparHTML(datos.thumbnail(linea.imagen))}" alt="${escaparHTML(linea.nombre)}" loading="lazy" onerror="this.onerror=null;this.src='${IMG_DEFAULT}'" style="width:68px;height:68px;object-fit:cover;border-radius:9px;border:1px solid var(--border);flex:0 0 auto;"><div style="min-width:0;"><strong>${linea.cantidad}× ${escaparHTML(linea.nombre)}</strong>${linea.esDecant ? `<div style="display:inline-block;margin:4px 0;padding:4px 9px;border-radius:5px;background:var(--gold-light);color:#16202b;font-size:.88rem;font-weight:900;letter-spacing:.05em;">DECANT ${escaparHTML(linea.tipo.replace(/^Decant\s*/i, ''))}</div>` : `<div style="font-size:.75rem;color:var(--muted);">${escaparHTML(linea.tipo)}</div>`}<div style="font-size:.76rem;margin-top:4px;">Cobrado: S/ ${linea.cobrado.toFixed(2)}${esUsuarioAdmin ? ` · Costo producto: S/ ${linea.costoProducto.toFixed(2)}${linea.costoEnvase ? ` · Envase: S/ ${linea.costoEnvase.toFixed(2)}` : ''} · Costo total: S/ ${linea.costoLinea.toFixed(2)}` : ''}</div></div></div>`).join('')
            : '<p style="margin:0;font-size:.78rem;color:var(--muted);">Esta venta no tiene productos desglosados.</p>';

          return `
            <div class="stock-item hist-venta">
              <div>
                <span class="hist-venta-hora">${new Date(v.fecha).toLocaleTimeString()}</span>
                <h4 class="hist-venta-nombre">${v.producto_nombre}</h4>
                <p class="hist-venta-total">Total Venta: <strong>S/ ${parseFloat(v.monto_total).toFixed(2)}</strong>
                  ${esUsuarioAdmin ? `<span class="hist-margen">Margen: S/ ${gNeta}</span>` : ''}
                </p>
                <p class="hist-venta-meta">Vendido por: <strong>${v.vendedor_email}</strong> vía <strong>${v.ubicacion_venta}</strong></p>
                
                ${v.notas ? `<div class="nota-box">📌 <strong>Nota:</strong> ${v.notas}</div>` : ''}

                <div class="hist-venta-acciones">
                  <button type="button" id="btn-detalles-venta-${v.id}" onclick="toggleDetallesVenta('${v.id}')" class="btn-sec" style="padding:4px 10px; font-size:0.75rem; width:auto; margin:0;">＋ Más detalles de esta venta</button>
                  <button type="button" onclick="imprimirTicketVenta(${idx})" class="btn-sec" style="padding:4px 10px; font-size:0.75rem; width:auto; margin:0;">Imprimir ticket</button>
                  ${v.tiene_comprobante ? `<button type="button" onclick="abrirModalComprobante(${idx})" class="btn-sec" style="padding:4px 10px; font-size:0.75rem; width:auto; margin:0;">📸 Ver Captura</button>` : ''}
                  ${esUsuarioAdmin ? `<button type="button" onclick="deshacerVenta(${v.id})" class="btn-undo">↩️ Deshacer Venta</button>` : ''}
                </div>
                <section id="detalles-venta-${v.id}" class="hidden hist-venta-detalles">
                  ${desgloseHTML}
                  <div style="padding-top:8px;font-size:.8rem;"><strong>Total cobrado: S/ ${parseFloat(v.monto_total || 0).toFixed(2)}</strong>${esUsuarioAdmin ? `<br>Costo total: S/ ${costoTotalVenta.toFixed(2)}<br><strong style="color:#a3e6af;">Margen: S/ ${gNeta}</strong>` : ''}</div>
                </section>
              </div>
            </div>
          `;
        }).join('');

        return `
          <div class="day-group">
            <button type="button" class="day-header" onclick="toggleDiaHistorial('${clave}')">
              <span class="day-header-title">📋 Cierre de Caja: ${grupo.fechaFormateada}</span>
              <span class="day-header-summary">
                <strong>${numVentas} ${numVentas === 1 ? 'venta' : 'ventas'}</strong><br>
                <span>Venta Total: <strong>S/ ${totalVentaSoles}</strong></span>
                ${esUsuarioAdmin ? ` | <span style="color:#a3e6af;">Margen: <strong>S/ ${gananciaNetaSoles}</strong></span>` : ''}
                <br><span>💵 Efectivo del día: <strong>S/ ${efectivoDia.toFixed(2)}</strong></span>
                <span id="arrow-${clave}">${esPrimerDia ? '▲' : '▼'}</span>
              </span>
            </button>
            <div id="content-${clave}" class="day-content ${esPrimerDia ? '' : 'hidden'}">
              ${panelCajaDia}
              ${panelNotaCierre}
              ${htmlVentas}
            </div>
          </div>
        `;
      }).join('');
    }

    async function deshacerVenta(idVenta) {
      if (!esAdmin()) return alert('Acceso denegado: Solo los administradores pueden deshacer o anular ventas.');

      const ventaObj = listaVentasCache.find(v => v.id === idVenta);
      if (!ventaObj) return alert('No se encontró el registro de la venta.');

      const confirmar = confirm(`⚠️ ¿Confirmas que deseas DESHACER y ANULAR la venta #${idVenta}?\n\n- Se eliminará del historial.\n- Se devolverá automáticamente el stock a los productos/envases correspondientes.`);
      if (!confirmar) return;

      if (Array.isArray(ventaObj.detalles)) {
        for (const item of ventaObj.detalles) {
          if (item.tipo === 'Decant' || item.tipo === 'Perfume Abierto') {
            const { data: perfume } = await client.from('productos').select('ml_restantes,stock,tamano').eq('id', item.producto_id).maybeSingle();
            if (perfume) {
              const mlActual = Number(perfume.ml_restantes ?? (Number(perfume.stock) * (parseInt(perfume.tamano) || 100)));
              const mlVendidos = item.tipo === 'Perfume Abierto' ? Number(item.ml_vendido || 0) : (parseInt(item.tamano) || 3) * Number(item.cantidad || 1);
              const mlDevueltos = mlActual + mlVendidos;
              // Al anular, la botella vuelve a existir: conservamos el número de
              // frascos de la fila en lugar de reducirlo siempre a 1.
              const stockDevuelto = mlDevueltos > 0 ? Math.max(1, Number(perfume.stock) || 1) : 0;
              await client.from('productos').update({ ml_restantes: mlDevueltos, stock: stockDevuelto }).eq('id', item.producto_id);
            }
            const envase = item.tipo === 'Decant' ? buscarEnvaseDecantDisponible(item.tamano) : null;
            if (envase) {
              const { data: envaseActual } = await client.from('productos').select('stock').eq('id', envase.id).maybeSingle();
              if (envaseActual) await client.from('productos').update({ stock: Number(envaseActual.stock) + Number(item.cantidad || 1) }).eq('id', envase.id);
            }
          } else if (item.tipo === 'Perfume Sellado' || item.tipo === 'Decant Vacío') {
            const perf = listaProductos.find(p => p.id === item.producto_id);
            if (perf) {
              await client.from('productos').update({ stock: perf.stock + item.cantidad }).eq('id', perf.id);
            }
          }
        }
      }

      const { error } = await client.from('ventas').delete().eq('id', idVenta);
      if (error) {
        alert('Error al deshacer la venta: ' + error.message);
      } else {
        alert('¡Venta anulada correctamente! Se devolvieron los mililitros y el stock de envases/productos.');
        refrescarCajaDelDia();
        cargarTodo();
      }
    }

    // Ubicaciones del gráfico de ventas, con su color fijo en las barras.
    const CANALES_GRAFICO = [
      { clave: 'Tienda Local', color: '#7fbf8e' },
      { clave: 'Alpha Móvil 1', color: '#7ea8d8' },
      { clave: 'Alpha Móvil 2', color: '#5f9bd6' },
      { clave: 'Barbería', color: '#e2b156' }
    ];
    let modoGrafico = 'ventas';
    let granularidadGrafico = 'dia';
    let ultimoDatosGrafico = null;
    let ultimasClavesGrafico = [];

    function colorEstadoDe(totales, metas, equilibrios) {
      return totales.map((valor, indice) => {
        if (valor >= metas[indice]) return '#85b88f';
        if (valor >= equilibrios[indice]) return '#f1c36d';
        return '#d99076';
      });
    }

    function canalSuperiorDe(resumenCanales) {
      return resumenCanales.map(r => {
        for (let k = CANALES_GRAFICO.length - 1; k >= 0; k--) {
          if ((r.porCanal[CANALES_GRAFICO[k].clave] || 0) > 0) return CANALES_GRAFICO[k].clave;
        }
        return null;
      });
    }

    // Semana ISO (lunes a domingo) a partir de una clave 'YYYY-MM-DD' local.
    function datosSemanaDe(claveFecha) {
      const fecha = new Date(claveFecha + 'T12:00:00Z');
      const dia = fecha.getUTCDay();
      const offset = dia === 0 ? -6 : 1 - dia;
      const lunes = new Date(fecha);
      lunes.setUTCDate(fecha.getUTCDate() + offset);
      const jueves = new Date(lunes);
      jueves.setUTCDate(lunes.getUTCDate() + 3);
      const inicioAno = Date.UTC(jueves.getUTCFullYear(), 0, 1);
      const numeroSemana = Math.floor(((jueves.getTime() - inicioAno) / 86400000 + new Date(inicioAno).getUTCDay() + 1) / 7) + 1;
      const domingo = new Date(lunes.getTime() + 6 * 86400000);
      const corto = d => d.getUTCDate() + '/' + (d.getUTCMonth() + 1);
      return {
        clave: jueves.getUTCFullYear() + '-S' + String(numeroSemana).padStart(2, '0'),
        etiqueta: 'S' + numeroSemana + ' · ' + corto(lunes) + '–' + corto(domingo),
        lunes
      };
    }

    const DIAS_CORTOS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

    function etiquetaDiaDe(claveFecha) {
      const fecha = new Date(claveFecha + 'T12:00:00Z');
      return DIAS_CORTOS[fecha.getUTCDay()] + ' ' + fecha.getUTCDate() + '/' + (fecha.getUTCMonth() + 1);
    }

    function construirDatosGrafico(grupos) {
      let clavesBase = Object.keys(grupos).sort();

      // Vista diaria: completa el calendario de lunes a domingo dentro del rango
      // elegido, dejando en 0 los días sin ventas para que se vean los 7 días.
      if (granularidadGrafico === 'dia' && clavesBase.length) {
        const campoDesde = document.getElementById('fechaReporteDesde');
        const campoHasta = document.getElementById('fechaReporteHasta');
        const desde = (campoDesde && campoDesde.value) || clavesBase[0];
        const hasta = (campoHasta && campoHasta.value) || clavesBase[clavesBase.length - 1];
        if (desde && hasta && desde <= hasta) {
          const llenado = [];
          const cursor = new Date(desde + 'T12:00:00Z');
          const fin = new Date(hasta + 'T12:00:00Z');
          while (cursor <= fin && llenado.length < 400) {
            llenado.push(cursor.toISOString().slice(0, 10));
            cursor.setUTCDate(cursor.getUTCDate() + 1);
          }
          if (llenado.length) clavesBase = llenado;
        }
      }

      const labels = clavesBase.map(etiquetaDiaDe);
      const dataTotales = clavesBase.map(clave => (grupos[clave] ? grupos[clave].totalGanado : 0));
      const metas = clavesBase.map(fecha => obtenerMetaDiaria(fecha));
      const puntosEquilibrio = clavesBase.map(fecha => obtenerPuntoEquilibrioDiario(fecha));
      const resumenCanales = clavesBase.map(clave => {
        const porCanal = {};
        const margenPorCanal = {};
        if (grupos[clave]) {
          (grupos[clave].ventas || []).forEach(item => {
            const venta = item.venta;
            const canal = canalDeVenta(venta.ubicacion_venta);
            const monto = Number(venta.monto_total || 0);
            porCanal[canal] = (porCanal[canal] || 0) + monto;
            margenPorCanal[canal] = (margenPorCanal[canal] || 0) + (item.gananciaNetaCalculada || 0);
          });
        }
        return { porCanal, margenPorCanal };
      });
      const colorEstado = colorEstadoDe(dataTotales, metas, puntosEquilibrio);
      const canalSuperiorPorDia = canalSuperiorDe(resumenCanales);
      const totalesPeriodo = { ventas: {}, margen: {} };
      resumenCanales.forEach(r => CANALES_GRAFICO.forEach(canal => {
        totalesPeriodo.ventas[canal.clave] = (totalesPeriodo.ventas[canal.clave] || 0) + (r.porCanal[canal.clave] || 0);
        totalesPeriodo.margen[canal.clave] = (totalesPeriodo.margen[canal.clave] || 0) + (r.margenPorCanal[canal.clave] || 0);
      }));

      let datos = {
        clavesOrdenadas: clavesBase, labels, dataTotales, metas, puntosEquilibrio,
        resumenCanales, colorEstado, canalSuperiorPorDia, totalesPeriodo,
        clavesDiaPorAgrupado: clavesBase
      };

      // Vista semanal: cada barra agrupa de lunes a domingo los días con ventas.
      if (granularidadGrafico === 'semana' && clavesBase.length) {
        const semanas = new Map();
        clavesBase.forEach((clave, indice) => {
          const semana = datosSemanaDe(clave);
          if (!semanas.has(semana.clave)) {
            semanas.set(semana.clave, {
              etiqueta: semana.etiqueta, lunes: semana.lunes, ultima: clave, total: 0, metas: 0, equilibrio: 0, porCanal: {}, margenPorCanal: {}, totalesPorDia: {}
            });
          }
          const grupo = semanas.get(semana.clave);
          grupo.total += dataTotales[indice];
          grupo.metas += metas[indice];
          grupo.equilibrio += puntosEquilibrio[indice];
          grupo.ultima = clave;
          grupo.totalesPorDia[clave] = dataTotales[indice];
          CANALES_GRAFICO.forEach(canal => {
            grupo.porCanal[canal.clave] = (grupo.porCanal[canal.clave] || 0) + (resumenCanales[indice].porCanal[canal.clave] || 0);
            grupo.margenPorCanal[canal.clave] = (grupo.margenPorCanal[canal.clave] || 0) + (resumenCanales[indice].margenPorCanal[canal.clave] || 0);
          });
        });
        const clavesSemana = [...semanas.keys()].sort();
        const resumenSemanal = clavesSemana.map(clave => semanas.get(clave));
        // Desglose lunes a domingo para el tooltip de cada barra semanal.
        const desgloseSemanas = resumenSemanal.map(semana => {
          const dias = [];
          for (let i = 0; i < 7; i++) {
            const d = new Date(semana.lunes);
            d.setUTCDate(semana.lunes.getUTCDate() + i);
            const claveDia = d.toISOString().slice(0, 10);
            dias.push({
              etiqueta: DIAS_CORTOS[d.getUTCDay()] + ' ' + d.getUTCDate() + '/' + (d.getUTCMonth() + 1),
              total: semana.totalesPorDia[claveDia] || 0
            });
          }
          return dias;
        });
        datos = {
          clavesOrdenadas: clavesSemana,
          labels: resumenSemanal.map(s => s.etiqueta),
          dataTotales: resumenSemanal.map(s => s.total),
          metas: resumenSemanal.map(s => s.metas),
          puntosEquilibrio: resumenSemanal.map(s => s.equilibrio),
          resumenCanales: resumenSemanal.map(s => ({ porCanal: s.porCanal, margenPorCanal: s.margenPorCanal })),
          colorEstado: null, canalSuperiorPorDia: null, totalesPeriodo,
          clavesDiaPorAgrupado: resumenSemanal.map(s => s.ultima),
          desgloseSemanas
        };
        datos.colorEstado = colorEstadoDe(datos.dataTotales, datos.metas, datos.puntosEquilibrio);
        datos.canalSuperiorPorDia = canalSuperiorDe(datos.resumenCanales);
      }
      return datos;
    }

    function actualizarControlesGrafico(datos) {
      const esUsuarioAdmin = esAdmin();
      if (modoGrafico === 'margen' && !esUsuarioAdmin) modoGrafico = 'ventas';
      // Un solo selector: sincroniza la opción con la vista actual y oculta
      // las opciones de margen a quien no es admin.
      const selector = document.getElementById('vistaGrafico');
      if (selector) {
        selector.querySelectorAll('option.opcion-admin').forEach(opcion => {
          opcion.hidden = !esUsuarioAdmin;
          opcion.disabled = !esUsuarioAdmin;
        });
        const claveVista = modoGrafico === 'ubicaciones' ? 'ubicaciones' : modoGrafico + '-' + granularidadGrafico;
        selector.value = claveVista;
        if (selector.value !== claveVista) selector.value = 'ventas-dia';
      }
      const aviso = document.getElementById('avisoClicGrafico');
      if (aviso) {
        aviso.classList.toggle('hidden', modoGrafico === 'ubicaciones');
        aviso.textContent = granularidadGrafico === 'semana'
          ? '👆 Toca una barra para ir al último día con ventas de esa semana'
          : '👆 Toca una barra para abrir el cierre de caja de ese día';
      }
      const resumen = document.getElementById('resumenCanalesGrafico');
      if (resumen) {
        const campo = modoGrafico === 'margen' ? 'margen' : 'ventas';
        const total = datos ? CANALES_GRAFICO.reduce((suma, canal) => suma + (datos.totalesPeriodo[campo][canal.clave] || 0), 0) : 0;
        resumen.innerHTML = (datos && total > 0)
          ? CANALES_GRAFICO.map(canal => {
              const valor = datos.totalesPeriodo[campo][canal.clave] || 0;
              const porcentaje = total > 0 ? Math.round(valor / total * 100) : 0;
              return `<span style="color:${canal.color};">■</span> ${canal.clave}: <strong style="color:var(--ivory);">S/ ${valor.toFixed(2)}</strong> (${porcentaje}%)`;
            }).join(' &nbsp;·&nbsp; ') + ` &nbsp;·&nbsp; <span style="color:var(--gold-light);">Total: <strong>S/ ${total.toFixed(2)}</strong></span>`
          : 'Sin ventas en el período seleccionado.';
      }
    }

    function dibujarGraficoVentas(datos) {
      const ctx = document.getElementById('chartVentasDiarias');
      if (!ctx || !datos) return;
      const esUsuarioAdmin = esAdmin();
      if (miGraficoVentas) { miGraficoVentas.destroy(); miGraficoVentas = null; }
      ultimasClavesGrafico = datos.clavesDiaPorAgrupado;

      const irADiaHistorial = (elementos) => {
        const elemento = elementos && elementos[0];
        if (!elemento) return;
        const clave = ultimasClavesGrafico[elemento.index];
        const contenido = clave && document.getElementById('content-' + clave);
        if (contenido) {
          contenido.classList.remove('hidden');
          const flecha = document.getElementById('arrow-' + clave);
          if (flecha) flecha.textContent = '▲';
          contenido.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      };

      if (modoGrafico === 'ubicaciones') {
        // Vista resumen del período: una barra horizontal por ubicación.
        miGraficoVentas = new Chart(ctx, {
          type: 'bar',
          data: {
            labels: CANALES_GRAFICO.map(canal => canal.clave),
            datasets: [{
              label: 'Total del período (S/)',
              data: CANALES_GRAFICO.map(canal => datos.totalesPeriodo.ventas[canal.clave] || 0),
              backgroundColor: CANALES_GRAFICO.map(canal => canal.color),
              borderRadius: 6,
              margenes: CANALES_GRAFICO.map(canal => datos.totalesPeriodo.margen[canal.clave] || 0)
            }]
          },
          options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: true,
            plugins: {
              legend: { display: false },
              tooltip: {
                callbacks: {
                  label: function(context) {
                    const monto = ` ${context.label}: S/ ${context.parsed.x.toFixed(2)}`;
                    const margen = (context.dataset.margenes || [])[context.dataIndex] || 0;
                    return esUsuarioAdmin ? `${monto} (margen: S/ ${margen.toFixed(2)})` : monto;
                  }
                }
              }
            },
            scales: {
              x: { beginAtZero: true, ticks: { color: '#b8c6d5' }, grid: { color: 'rgba(246,240,231,0.08)' } },
              y: { ticks: { color: '#b8c6d5' }, grid: { display: false } }
            }
          }
        });
        return;
      }

      const esMargen = modoGrafico === 'margen';
      const campoCanal = esMargen ? 'margenPorCanal' : 'porCanal';
      const datasets = CANALES_GRAFICO.map(canal => ({
        type: 'bar',
        label: canal.clave,
        data: datos.resumenCanales.map(r => r[campoCanal][canal.clave] || 0),
        backgroundColor: canal.color,
        borderColor: datos.resumenCanales.map((r, indice) =>
          datos.canalSuperiorPorDia[indice] === canal.clave ? datos.colorEstado[indice] : 'rgba(0,0,0,0)'),
        borderWidth: 2,
        borderRadius: 4,
        stack: 'ventas'
      }));
      if (!esMargen) {
        datasets.push({
          type: 'line',
          label: 'Punto de equilibrio (S/)',
          data: datos.puntosEquilibrio,
          borderColor: '#efc66e',
          backgroundColor: '#efc66e',
          borderWidth: 2,
          borderDash: [6, 6],
          pointRadius: 3,
          pointHoverRadius: 5,
          tension: 0,
          stack: 'equilibrio'
        }, {
          type: 'line',
          label: 'Meta diaria (S/)',
          data: datos.metas,
          borderColor: '#85b88f',
          backgroundColor: '#85b88f',
          borderWidth: 2,
          borderDash: [4, 4],
          pointRadius: 3,
          pointHoverRadius: 5,
          tension: 0,
          stack: 'meta'
        });
      }

      miGraficoVentas = new Chart(ctx, {
        type: 'bar',
        data: { labels: datos.labels, datasets },
        options: {
          responsive: true,
          maintainAspectRatio: true,
          onClick: (evento, elementos) => irADiaHistorial(elementos),
          plugins: {
            legend: {
              display: true,
              position: 'bottom',
              labels: { color: '#b8c6d5', boxWidth: 14, padding: 14 }
            },
            tooltip: {
              callbacks: {
                label: function(context) {
                  const d = context.dataset;
                  if (d.label === 'Meta diaria (S/)') return ` Meta: S/ ${context.parsed.y.toFixed(2)}`;
                  if (d.label === 'Punto de equilibrio (S/)') return ` Punto de equilibrio: S/ ${context.parsed.y.toFixed(2)}`;
                  const monto = ` ${d.label}: S/ ${context.parsed.y.toFixed(2)}`;
                  const margen = (d.margenes || [])[context.dataIndex] || 0;
                  return esUsuarioAdmin ? `${monto} (margen: S/ ${margen.toFixed(2)})` : monto;
                },
                afterBody: function(items) {
                  const indice = items[0]?.dataIndex;
                  if (indice === undefined || indice === null) return [];
                  if (granularidadGrafico === 'semana') {
                    // Desglose lunes a domingo de la semana tocada.
                    const desglose = (datos.desgloseSemanas || [])[indice] || [];
                    return ['', ...desglose.map(dia => `${dia.etiqueta}: ${dia.total > 0 ? 'S/ ' + dia.total.toFixed(2) : '—'}`)];
                  }
                  if (esMargen) {
                    const total = CANALES_GRAFICO.reduce((suma, canal) => suma + (datos.resumenCanales[indice].margenPorCanal[canal.clave] || 0), 0);
                    return ['', `Margen del día: S/ ${total.toFixed(2)}`];
                  }
                  const total = CANALES_GRAFICO.reduce((suma, canal) => suma + (datos.resumenCanales[indice].porCanal[canal.clave] || 0), 0);
                  const meta = datos.metas[indice];
                  const estado = total >= meta ? '✔ Meta alcanzada' : `Falta S/ ${(meta - total).toFixed(2)} para la meta`;
                  return ['', `Total del día: S/ ${total.toFixed(2)}`, estado];
                }
              }
            },
          },
          scales: {
            y: {
              beginAtZero: true,
              stacked: true,
              ticks: { color: '#b8c6d5' },
              grid: { color: 'rgba(246,240,231,0.08)' }
            },
            x: {
              stacked: true,
              ticks: { color: '#b8c6d5' },
              grid: { display: false }
            }
          }
        }
      });
    }

    function cambiarVistaGrafico(vista) {
      // vista: 'ventas-dia' | 'ventas-semana' | 'margen-dia' | 'margen-semana' | 'ubicaciones'
      const partes = String(vista || 'ventas-dia').split('-');
      let modo = partes[0];
      if (modo === 'margen' && !esAdmin()) modo = 'ventas';
      if (!['ventas', 'margen', 'ubicaciones'].includes(modo)) modo = 'ventas';
      modoGrafico = modo;
      granularidadGrafico = partes[1] === 'semana' && modo !== 'ubicaciones' ? 'semana' : 'dia';
      if (modo !== 'ubicaciones') {
        // Reagrupa siempre los datos del período y redibuja.
        ultimoDatosGrafico = construirDatosGrafico(ultimoGruposVentas);
      } else if (!ultimoDatosGrafico) {
        ultimoDatosGrafico = construirDatosGrafico(ultimoGruposVentas);
      }
      actualizarControlesGrafico(ultimoDatosGrafico);
      actualizarTituloGrafico();
      dibujarGraficoVentas(ultimoDatosGrafico);
    }

    function actualizarTituloGrafico() {
      const txtTitulo = document.getElementById('txtTituloGrafico');
      if (!txtTitulo) return;
      const semanal = granularidadGrafico === 'semana';
      txtTitulo.innerText = modoGrafico === 'margen'
        ? (semanal ? '📈 Margen Semanal por Ubicación' : '📈 Margen Diario por Ubicación')
        : modoGrafico === 'ubicaciones'
          ? '🏪 Totales del Período por Ubicación'
          : (semanal ? '📈 Ventas Semanales por Ubicación vs Meta' : '📈 Rendimiento Diario de Ventas vs Meta');
    }

    function renderizarGraficoVentas(grupos) {
      ultimoGruposVentas = grupos || {};
      const campoFechaMeta = document.getElementById('fechaMetaDiaria');
      if (campoFechaMeta && !campoFechaMeta.value) {
        campoFechaMeta.value = fechaLocalClave();
        cargarMetaEnFormulario();
      }
      const campoFechaEquilibrio = document.getElementById('fechaEquilibrioDiario');
      if (campoFechaEquilibrio && !campoFechaEquilibrio.value) {
        campoFechaEquilibrio.value = fechaLocalClave();
        cargarEquilibrioEnFormulario();
      }

      const esUsuarioAdmin = esAdmin();
      const controlesMetasAdmin = document.getElementById('controlesMetasAdmin');
      if (controlesMetasAdmin) controlesMetasAdmin.classList.toggle('hidden', !esUsuarioAdmin);

      actualizarTituloGrafico();

      ultimoDatosGrafico = construirDatosGrafico(ultimoGruposVentas);
      actualizarControlesGrafico(ultimoDatosGrafico);
      dibujarGraficoVentas(ultimoDatosGrafico);
    }

    function limpiarFiltroFechas() {
      document.getElementById('fechaReporteDesde').value = '';
      document.getElementById('fechaReporteHasta').value = '';
      marcarRangoHistorial('todo');
      cargarHistorial();
    }

    function marcarRangoHistorial(rango) {
      document.querySelectorAll('.hist-rangos button').forEach(boton => {
        const activo = boton.dataset.rango === rango;
        boton.classList.toggle('active', activo);
        boton.setAttribute('aria-pressed', String(activo));
      });
    }

    function aplicarRangoHistorial(rango, boton) {
      const hoy = new Date();
      const desde = document.getElementById('fechaReporteDesde');
      const hasta = document.getElementById('fechaReporteHasta');
      if (rango === 'todo') {
        desde.value = '';
        hasta.value = '';
      } else if (rango === 'hoy' || rango === 'ayer') {
        const dia = new Date(hoy);
        if (rango === 'ayer') dia.setDate(dia.getDate() - 1);
        desde.value = fechaLocalClave(dia);
        hasta.value = fechaLocalClave(dia);
      } else {
        const dias = Number(rango) || 7;
        const inicio = new Date(hoy);
        inicio.setDate(inicio.getDate() - (dias - 1));
        desde.value = fechaLocalClave(inicio);
        hasta.value = fechaLocalClave(hoy);
      }
      marcarRangoHistorial(rango);
      void cargarHistorial();
    }

    function filtrarHistorialTexto() {
      historialBusqueda = normalizarTexto(document.getElementById('histBuscador')?.value || '');
      void cargarHistorial();
    }

    function actualizarGraficoVendedores() {
      const ctx = document.getElementById('chartVentasVendedor');
      if (!ctx) return;

      const filtro = document.getElementById('selectFiltroVendedor').value;
      const esUsuarioAdmin = esAdmin();

      const ahora = new Date();
      const anoHoy = ahora.getFullYear();
      const mesHoy = String(ahora.getMonth() + 1).padStart(2, '0');
      const diaHoy = String(ahora.getDate()).padStart(2, '0');
      const fechaHoyStr = `${anoHoy}-${mesHoy}-${diaHoy}`;

      const inicioFiltro = document.getElementById('fechaReporteDesde').value;
      const finFiltro = document.getElementById('fechaReporteHasta').value;
      let ventasFiltradas = listaVentasCache.filter(v => {
        const fecha = new Date(v.fecha);
        const clave = fecha.getFullYear() + '-' + String(fecha.getMonth() + 1).padStart(2, '0') + '-' + String(fecha.getDate()).padStart(2, '0');
        return (!inicioFiltro || clave >= inicioFiltro) && (!finFiltro || clave <= finFiltro);
      });
      if (filtro === 'HOY') {
        ventasFiltradas = ventasFiltradas.filter(v => {
          const f = new Date(v.fecha);
          const fStr = `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`;
          return fStr === fechaHoyStr;
        });
      }

      const resumenVendedores = {};

      ventasFiltradas.forEach(v => {
        let vend = v.vendedor_email || 'Sin Asignar';
        vend = vend.split('@')[0];

        if (!resumenVendedores[vend]) {
          resumenVendedores[vend] = 0;
        }

        const monto = esUsuarioAdmin ? (v._gananciaCalculada || parseFloat(v.monto_total || 0) * 0.5) : parseFloat(v.monto_total || 0);
        resumenVendedores[vend] += monto;
      });

      const labels = Object.keys(resumenVendedores);
      const dataValores = Object.values(resumenVendedores);

      if (miGraficoVendedores) {
        miGraficoVendedores.destroy();
      }

      miGraficoVendedores = new Chart(ctx, {
        type: 'bar',
        data: {
          labels: labels.length ? labels : ['Sin Datos'],
          datasets: [{
            label: esUsuarioAdmin ? 'Margen Generado (S/)' : 'Total Vendido (S/)',
            data: dataValores.length ? dataValores : [0],
            backgroundColor: 'rgba(96, 165, 250, 0.75)',
            borderColor: '#60a5fa',
            borderWidth: 1,
            borderRadius: 6
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: true,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: function(context) {
                  return ` Total: S/ ${context.parsed.y.toFixed(2)}`;
                }
              }
            }
          },
          scales: {
            y: {
              beginAtZero: true,
              ticks: { color: '#b8c6d5' },
              grid: { color: 'rgba(246,240,231,0.08)' }
            },
            x: {
              ticks: { color: '#b8c6d5' },
              grid: { display: false }
            }
          }
        }
      });
    }

    async function guardarNotaCierre(claveFecha) {
      if (!esAdmin()) return alert('Acceso denegado: Solo los administradores pueden editar las notas de cierre.');
      const campo = document.getElementById(`notaCierre-${claveFecha}`);
      const boton = document.getElementById(`btnNotaCierre-${claveFecha}`);
      if (!campo || !boton) return;
      const nota = campo.value.trim();
      boton.disabled = true;
      boton.textContent = 'Guardando…';
      const { error } = await client.from('cierres_caja_notas').upsert([{
        fecha: claveFecha,
        nota,
        actualizado_por: usuarioActual?.email || null,
        actualizado_en: new Date().toISOString()
      }], { onConflict: 'fecha' });
      boton.disabled = false;
      boton.textContent = 'Guardar nota';
      if (error) return alert('No se pudo guardar la nota. Ejecuta database/cierres-caja-notas.sql en Supabase. ' + error.message);
      notasCierreCache[claveFecha] = nota;
      alert('Nota del cierre de caja guardada.');
    }

    function toggleDiaHistorial(claveFecha) {
      const el = document.getElementById(`content-${claveFecha}`);
      const arrow = document.getElementById(`arrow-${claveFecha}`);
      if (el) {
        const estaOculto = el.classList.toggle('hidden');
        if (arrow) arrow.innerText = estaOculto ? '▼' : '▲';
      }
    }

    function toggleDetallesVenta(idVenta) {
      const panel = document.getElementById(`detalles-venta-${idVenta}`);
      const boton = document.getElementById(`btn-detalles-venta-${idVenta}`);
      if (!panel || !boton) return;
      const oculto = panel.classList.toggle('hidden');
      boton.textContent = oculto ? '＋ Más detalles de esta venta' : '－ Ocultar detalles';
    }

    async function abrirModalComprobante(idx) {
      const venta = listaVentasCache[idx];
      if (venta && venta.tiene_comprobante) {
        const revision = ++comprobanteRevision;
        const epoch = datos.privateCache.epoch;
        try {
          const registro = await datos.privateCache.read('captura:' + venta.id, () => datos.result(client.from('ventas').select('comprobante_url').eq('id', venta.id).single()), 240000);
          if (!registro?.comprobante_url) throw new Error('La venta no tiene comprobante.');
          const url = await obtenerUrlComprobante(registro.comprobante_url);
          if (revision !== comprobanteRevision || epoch !== datos.privateCache.epoch || !usuarioActual) return;
          document.getElementById('modalImgComprobante').src = url;
          document.getElementById('modalComprobante').classList.remove('hidden');
        } catch (error) {
          if (!(error instanceof datos.StaleRead)) alert(error.message);
        }
      }
    }

    function cerrarModalComprobante() {
      comprobanteRevision++;
      document.getElementById('modalComprobante').classList.add('hidden');
      document.getElementById('modalImgComprobante').src = '';
    }

    async function exportarExcel() {
      if (!esAdmin()) return alert('Acceso denegado: Solo los administradores pueden descargar el archivo de ventas.');
      const desde = document.getElementById('fechaReporteDesde').value;
      const hasta = document.getElementById('fechaReporteHasta').value;
      const exportEpoch = datos.privateCache.epoch;
      const ventasParaExportar = (await leerVentas(desde, hasta)).filter(v => {
        const f = new Date(v.fecha);
        const fecha = datos.dayInLima(f);
        return (!desde || fecha >= desde) && (!hasta || fecha <= hasta);
      });
      if (typeof XLSX === 'undefined') return alert('Error: La librería de Excel aún se está cargando. Por favor reintenta en un momento.');
      const movimientos = await leerLista('excel-movimientos:' + desde + ':' + hasta, () => datos.dates(client.from('inventario_movimientos').select(MOVIMIENTOS_COLUMNAS), 'fecha', desde, hasta).order('fecha', { ascending: false }).order('id', { ascending: false }));
      const errorMovimientos = null;
      if (errorMovimientos) return alert('No se pudo cargar el historial de inventario. Ejecuta database/inventario-movimientos.sql en Supabase. ' + errorMovimientos.message);
      const movimientosParaExportar = (movimientos || []).filter(movimiento => {
        const f = new Date(movimiento.fecha);
        const fecha = datos.dayInLima(f);
        return (!desde || fecha >= desde) && (!hasta || fecha <= hasta);
      });
      const cierres = await leerLista('excel-cierres:' + desde + ':' + hasta, () => datos.dates(client.from('cierres_inventario_ubicaciones').select(CIERRES_COLUMNAS), 'fecha', desde, hasta, true).order('fecha', { ascending: false }).order('ubicacion'));
      if (exportEpoch !== datos.privateCache.epoch) throw new datos.StaleRead();
      const errorCierres = null;
      if (errorCierres) return alert('No se pudieron cargar los cierres de inventario. Ejecuta database/cierres-inventario.sql. ' + errorCierres.message);
      const cierresParaExportar = (cierres || []).filter(cierre => (!desde || cierre.fecha >= desde) && (!hasta || cierre.fecha <= hasta));
      if (!ventasParaExportar.length && !movimientosParaExportar.length && !cierresParaExportar.length) return alert('No hay ventas, movimientos ni cierres de inventario en el período seleccionado.');

      const datosExcel = [
        ["ID", "Fecha y Hora", "Productos Vendidos", "Venta Total (S/)", "Margen de Contribución (S/)", "Vendedor", "Canal / Pago", "Notas / Observaciones", "Tiene Comprobante"]
      ];

      ventasParaExportar.forEach(v => {
        let ganNeta = 0;
        if (Array.isArray(v.detalles) && v.detalles.some(item => item.tipo === 'Decant')) {
          const costoTotalDetalles = v.detalles.reduce((total, item) => {
            const costo = item.tipo === 'Decant' ? recalcularCostoDecant(item) : (Number(item.costo_unitario) || 0);
            return total + costo * (parseInt(item.cantidad) || 1);
          }, 0);
          ganNeta = Number(v.monto_total || 0) - costoTotalDetalles;
        } else if (v.ganancia_neta !== undefined && v.ganancia_neta !== null) {
          ganNeta = parseFloat(v.ganancia_neta);
        } else if (Array.isArray(v.detalles) && v.detalles.length > 0) {
          let costoTotalDetalles = 0;
          v.detalles.forEach(item => {
            let cUnit = parseFloat(item.costo_unitario || 0);
            if (item.tipo === 'Perfume Abierto' && !item.costo_es_personalizado) {
              const prod = listaProductos.find(p => String(p.id) === String(item.producto_id));
              if (prod) cUnit = costoFrascoAbierto(prod, Number(item.ml_vendido) || parseInt(item.tamano) || 0);
            } else if (!Number.isFinite(cUnit) || cUnit === 0) {
              const prod = listaProductos.find(p => String(p.id) === String(item.producto_id));
              if (prod) cUnit = parseFloat(prod.precio || 0);
            }
            if (!Number.isFinite(cUnit)) cUnit = 0;
            costoTotalDetalles += cUnit * (parseInt(item.cantidad) || 1);
          });
          ganNeta = parseFloat(v.monto_total || 0) - costoTotalDetalles;
        } else {
          ganNeta = parseFloat(v.monto_total || 0);
        }

        datosExcel.push([
          v.id || '',
          new Date(v.fecha).toLocaleString(),
          v.producto_nombre || '',
          parseFloat(v.monto_total || 0),
          ganNeta,
          v.vendedor_email || '',
          v.ubicacion_venta || '',
          v.notas || '',
          v.tiene_comprobante ? 'SÍ' : 'NO'
        ]);
      });

      const ws = XLSX.utils.aoa_to_sheet(datosExcel);
      const colWidths = datosExcel[0].map((col, colIdx) => {
        let maxLen = col.toString().length;
        datosExcel.forEach(row => {
          const val = row[colIdx] ? row[colIdx].toString() : '';
          if (val.length > maxLen) maxLen = val.length;
        });
        return { wch: Math.min(Math.max(maxLen + 3, 10), 60) };
      });
      ws['!cols'] = colWidths;

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Ventas");

      const datosInventario = [[
        'Fecha y hora', 'Movimiento', 'Producto', 'Tipo', 'Tamaño', 'Cantidad',
        'Ubicación origen', 'Ubicación destino', 'Costo unitario (S/)', 'Costo total (S/)', 'Registrado por'
      ]];
      movimientosParaExportar.forEach(movimiento => {
        const etiquetas = { compra: 'Compra', alta_inicial: 'Alta inicial', traslado: 'Cambio de ubicación', apertura: 'Apertura para decants', ajuste: 'Ajuste de medición' };
        datosInventario.push([
          new Date(movimiento.fecha).toLocaleString('es-PE'),
          etiquetas[movimiento.tipo_movimiento] || movimiento.tipo_movimiento,
          movimiento.producto_nombre || '',
          movimiento.producto_tipo || '',
          movimiento.producto_tamano || '',
          Number(movimiento.cantidad) || 0,
          movimiento.ubicacion_origen || '',
          movimiento.ubicacion_destino || '',
          movimiento.costo_unitario === null ? '' : Number(movimiento.costo_unitario),
          movimiento.costo_total === null ? '' : Number(movimiento.costo_total),
          movimiento.registrado_por || ''
        ]);
      });
      const wsInventario = XLSX.utils.aoa_to_sheet(datosInventario);
      wsInventario['!cols'] = datosInventario[0].map((titulo, indice) => {
        const largo = Math.max(String(titulo).length, ...datosInventario.slice(1).map(fila => String(fila[indice] ?? '').length));
        return { wch: Math.min(Math.max(largo + 2, 12), 38) };
      });
      XLSX.utils.book_append_sheet(wb, wsInventario, 'Inventario');

      const datosCierres = [['Fecha', 'Ubicación', 'Perfume', 'Tamaño', 'Cantidad al cierre', 'Observaciones', 'Actualizado por', 'Última actualización']];
      cierresParaExportar.forEach(cierre => {
        const items = Array.isArray(cierre.inventario) ? cierre.inventario : [];
        if (!items.length) datosCierres.push([cierre.fecha, cierre.ubicacion, '', '', 0, cierre.contenido || '', cierre.actualizado_por || '', cierre.actualizado_en ? new Date(cierre.actualizado_en).toLocaleString('es-PE') : '']);
        items.forEach(item => datosCierres.push([cierre.fecha, cierre.ubicacion, item.nombre || '', item.tamano || '', Number(item.cantidad) || 0, cierre.contenido || '', cierre.actualizado_por || '', cierre.actualizado_en ? new Date(cierre.actualizado_en).toLocaleString('es-PE') : '']));
      });
      const wsCierres = XLSX.utils.aoa_to_sheet(datosCierres);
      wsCierres['!cols'] = [{ wch: 14 }, { wch: 20 }, { wch: 38 }, { wch: 14 }, { wch: 18 }, { wch: 60 }, { wch: 30 }, { wch: 24 }];
      XLSX.utils.book_append_sheet(wb, wsCierres, 'Cierres inventario');

      const fechaHoy = new Date().toISOString().slice(0, 10);
      XLSX.writeFile(wb, `Reporte_ALPHA_${fechaHoy}.xlsx`);
    }

    async function cargarEstadoAsistencia() {
      if (!usuarioActual) return;

      const data = await datos.privateCache.read('asistencia-estado', () => datos.result(client.from('asistencia')
        .select(ASISTENCIA_COLUMNAS)
        .eq('vendedor_email', usuarioActual.email)
        .is('fecha_salida', null)
        .order('fecha_ingreso', { ascending: false })
        .limit(1)), 30000);

      const badgeJornada = document.getElementById('asisBadge');
      if (data && data.length > 0) {
        registroAsistenciaActivo = data[0];
        document.getElementById('txtEstadoJornada').innerText = `🟢 En jornada laboral desde: ${new Date(registroAsistenciaActivo.fecha_ingreso).toLocaleTimeString()}`;
        if (badgeJornada) { badgeJornada.textContent = 'EN TURNO'; badgeJornada.className = 'asis-badge dentro'; }
        document.getElementById('btnMarcarIngreso').classList.add('hidden');
        document.getElementById('btnMarcarSalida').classList.remove('hidden');
        iniciarCronometro(new Date(registroAsistenciaActivo.fecha_ingreso));
      } else {
        registroAsistenciaActivo = null;
        if (intervalTimer) clearInterval(intervalTimer);
        document.getElementById('txtEstadoJornada').innerText = '🔴 Fuera de turno de trabajo';
        if (badgeJornada) { badgeJornada.textContent = 'FUERA DE TURNO'; badgeJornada.className = 'asis-badge fuera'; }
        document.getElementById('timerDisplay').innerText = '00:00:00';
        document.getElementById('btnMarcarIngreso').classList.remove('hidden');
        document.getElementById('btnMarcarSalida').classList.add('hidden');
      }

      cargarHistorialAsistencia();
    }

    function iniciarCronometro(fechaIngreso) {
      if (intervalTimer) clearInterval(intervalTimer);
      
      function actualizar() {
        const ahora = new Date();
        const diffMs = ahora - fechaIngreso;
        const totalSegs = Math.floor(diffMs / 1000);
        
        const hrs = String(Math.floor(totalSegs / 3600)).padStart(2, '0');
        const mins = String(Math.floor((totalSegs % 3600) / 60)).padStart(2, '0');
        const segs = String(totalSegs % 60).padStart(2, '0');
        
        document.getElementById('timerDisplay').innerText = `${hrs}:${mins}:${segs}`;
        if (registroAsistenciaActivo && diffMs >= AVISO_FIN_JORNADA_MS) {
          avisarFinJornada(registroAsistenciaActivo.id);
        }
      }

      actualizar();
      intervalTimer = setInterval(actualizar, 1000);
    }

    function avisarFinJornada(registroId) {
      if (avisoJornadaMostradoId === registroId) return;
      avisoJornadaMostradoId = registroId;
      const mensaje = 'Fin de jornada: marca tu salida.';
      sonidoFinJornada.currentTime = 0;
      sonidoFinJornada.play().catch(error => console.warn('El navegador bloqueó el audio del aviso de jornada:', error));

      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification('ALPHA · Asistencia', {
          body: mensaje,
          icon: 'assets/alpha-logo.jpeg',
          tag: `fin-jornada-${registroId}`
        });
      }
      const aviso = document.getElementById('avisoApp');
      if (aviso) {
        aviso.textContent = mensaje;
        aviso.className = 'toast-region is-visible';
      }
      alert(mensaje);
    }

    async function marcarIngresoTrabajo() {
      if ('Notification' in window && Notification.permission === 'default') {
        try { await Notification.requestPermission(); }
        catch (error) { console.warn('No se pudo solicitar permiso de notificaciones:', error); }
      }
      // El gesto de iniciar jornada habilita el audio en navegadores móviles.
      sonidoFinJornada.play().then(() => {
        sonidoFinJornada.pause();
        sonidoFinJornada.currentTime = 0;
      }).catch(() => {});
      const confirmar = confirm(`¿Confirmas que estás INICIANDO tu jornada laboral como ${usuarioActual.email}?`);
      if (!confirmar) return;

      const nuevoRegistro = {
        vendedor_email: usuarioActual.email,
        fecha_ingreso: new Date().toISOString()
      };

      const { error } = await client.from('asistencia').insert([nuevoRegistro]);
      if (error) alert('Error al marcar ingreso: ' + error.message);
      else {
        alert('¡Jornada de trabajo iniciada con éxito!');
        cargarEstadoAsistencia();
      }
    }

    async function marcarSalidaTrabajo() {
      if (!registroAsistenciaActivo) return;

      const fechaIngreso = new Date(registroAsistenciaActivo.fecha_ingreso);
      const fechaSalida = new Date();
      const horasTrabajadas = ((fechaSalida - fechaIngreso) / (1000 * 60 * 60)).toFixed(2);

      const confirmar = confirm(`¿Confirmas que deseas MARCAR TU SALIDA?\n\nTiempo total aproximado: ${horasTrabajadas} horas.`);
      if (!confirmar) return;

      const { error } = await client.from('asistencia').update({
        fecha_salida: fechaSalida.toISOString(),
        horas_trabajadas: parseFloat(horasTrabajadas)
      }).eq('id', registroAsistenciaActivo.id);

      if (error) alert('Error al marcar salida: ' + error.message);
      else {
        alert(`¡Salida registrada! Trabajaste un total de ${horasTrabajadas} horas.`);
        if (intervalTimer) clearInterval(intervalTimer);
        cargarEstadoAsistencia();
      }
    }

    async function cargarHistorialAsistencia() {
      let query = client.from('asistencia').select(ASISTENCIA_COLUMNAS).order('fecha_ingreso', { ascending: false }).limit(20);

      if (!esAdmin()) {
        query = query.eq('vendedor_email', usuarioActual.email);
      }

      const registros = await datos.privateCache.read('asistencia-historial', () => datos.result(query), 30000);
      listaAsistenciaCache = registros || [];

      const hoyClave = fechaLocalClave();
      const limiteSemana = new Date();
      limiteSemana.setDate(limiteSemana.getDate() - 7);
      const registrosHoy = listaAsistenciaCache.filter(r => fechaLocalClave(new Date(r.fecha_ingreso)) === hoyClave).length;
      const horasSemana = listaAsistenciaCache.filter(r => new Date(r.fecha_ingreso) >= limiteSemana)
        .reduce((suma, r) => suma + (Number(r.horas_trabajadas) || 0), 0);
      const pintarKpi = (id, valor) => { const elemento = document.getElementById(id); if (elemento) elemento.textContent = valor; };
      pintarKpi('asisKpiHoy', String(registrosHoy));
      pintarKpi('asisKpiHoras', `${horasSemana.toFixed(1)} h`);
      pintarKpi('asisKpiTotal', String(listaAsistenciaCache.length));

      const cont = document.getElementById('listaAsistencia');
      if (!registros || !registros.length) {
        cont.innerHTML = '<p class="empty-msg">No hay registros de asistencia recientes.</p>';
        return;
      }

      cont.innerHTML = registros.map(r => {
        const ingreso = new Date(r.fecha_ingreso).toLocaleString();
        const salida = r.fecha_salida ? new Date(r.fecha_salida).toLocaleString() : 'En curso...';
        const horas = r.horas_trabajadas ? `${r.horas_trabajadas} hrs` : '--';

        return `
          <div class="stock-item asis-registro">
            <div class="asis-registro-info">
              <strong>👤 ${r.vendedor_email}</strong>
              <span>Entrada: ${ingreso} · Salida: ${salida}</span>
            </div>
            <span class="badge ${r.fecha_salida ? 'badge-ok' : 'badge-low'}">${horas}</span>
          </div>
        `;
      }).join('');
    }

    function exportarAsistenciaExcel() {
      if (!esAdmin()) return alert('Acceso denegado: Solo los administradores pueden exportar asistencia.');
      if (!listaAsistenciaCache || !listaAsistenciaCache.length) return alert('No hay registros de asistencia para exportar.');
      if (typeof XLSX === 'undefined') return alert('Error: La librería de Excel aún se está cargando. Por favor reintenta en un momento.');

      const datosExcel = [
        ["ID", "Vendedor / Trabajador", "Fecha de Ingreso", "Fecha de Salida", "Horas Trabajadas"]
      ];

      listaAsistenciaCache.forEach(r => {
        datosExcel.push([
          r.id || '',
          r.vendedor_email || '',
          r.fecha_ingreso ? new Date(r.fecha_ingreso).toLocaleString() : '',
          r.fecha_salida ? new Date(r.fecha_salida).toLocaleString() : 'En curso',
          r.horas_trabajadas || 0
        ]);
      });

      const ws = XLSX.utils.aoa_to_sheet(datosExcel);
      const colWidths = datosExcel[0].map((col, colIdx) => {
        let maxLen = col.toString().length;
        datosExcel.forEach(row => {
          const val = row[colIdx] ? row[colIdx].toString() : '';
          if (val.length > maxLen) maxLen = val.length;
        });
        return { wch: Math.min(Math.max(maxLen + 3, 12), 40) };
      });
      ws['!cols'] = colWidths;

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Asistencia");

      const fechaHoy = new Date().toISOString().slice(0, 10);
      XLSX.writeFile(wb, `Reporte_Asistencia_ALPHA_${fechaHoy}.xlsx`);
    }


    function telefonoContactoDigitos(valor) {
      return String(valor ?? '').replace(/\D/g, '');
    }

    function telefonoContactoTexto(valor) {
      const digitos = telefonoContactoDigitos(valor);
      if (digitos.length === 9) return `+51 ${digitos.slice(0, 3)} ${digitos.slice(3, 6)} ${digitos.slice(6)}`;
      return String(valor || '—');
    }

    function enlaceWhatsAppContacto(valor) {
      const digitos = telefonoContactoDigitos(valor);
      return digitos.length === 9 ? `https://wa.me/51${digitos}` : '';
    }

    function actualizarBadgePedidos() {
      const badge = document.getElementById('badgeContactos');
      if (!badge) return;
      badge.textContent = String(pedidosNuevosSinVer);
      badge.classList.toggle('hidden', pedidosNuevosSinVer <= 0);
    }

    function actualizarEstadoNotificaciones() {
      const aviso = document.getElementById('estadoNotificacionesPedidos');
      if (!aviso) return;
      if (!usuarioActual) {
        aviso.textContent = '🔔 Inicia sesión para recibir avisos de nuevos pedidos.';
      } else if (!pedidosInicializados) {
        aviso.textContent = '🔔 Avisos de nuevos pedidos: activándose…';
      } else {
        aviso.textContent = pedidosNuevosSinVer
          ? `🔔 Avisos activos. Hay ${pedidosNuevosSinVer} ${pedidosNuevosSinVer === 1 ? 'pedido nuevo sin revisar' : 'pedidos nuevos sin revisar'}.`
          : '🔔 Avisos activos. Te avisaremos cuando llegue un pedido por WhatsApp.';
      }
    }

    function sonarPedido() {
      try {
        const audio = new Audio('assets/alerta.mp3');
        audio.volume = 0.8;
        void audio.play().catch(() => { /* El navegador puede bloquear el audio. */ });
      } catch (_) { /* El aviso visual sigue funcionando. */ }
    }

    function registrarPedidoNuevo(contacto) {
      if (!contacto || !contacto.id) return;
      const id = String(contacto.id);
      if (pedidosVistosIds.has(id)) return;
      pedidosVistosIds.add(id);
      if (!pedidosInicializados) return;

      pedidosNuevosSinVer++;
      actualizarBadgePedidos();
      actualizarEstadoNotificaciones();
      const nombre = String(contacto.nombre || 'Cliente').trim();
      const telefono = esAdmin() ? telefonoContactoTexto(contacto.telefono) : '';
      mostrarAviso(`🛒 Nuevo pedido de ${nombre}${telefono ? ' · ' + telefono : ''}`, 'success');
      sonarPedido();
      if (tabActual === 'contactos') void cargarContactosMarketing();
    }

    async function inicializarPedidos() {
      pedidosInicializados = false;
      try {
        const { data, error } = await client.from('contactos')
          .select('id,nombre,telefono,created_at')
          .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(30);
        if (error) throw error;
        (data || []).forEach(contacto => pedidosVistosIds.add(String(contacto.id)));
        pedidosInicializados = true;
      } catch (_) {
        // Sin permiso de lectura no se pueden vigilar los pedidos; el panel sigue igual.
        pedidosInicializados = false;
      }
      actualizarEstadoNotificaciones();
    }

    async function consultarPedidosNuevos() {
      if (!usuarioActual || !pedidosInicializados) return;
      try {
        const { data, error } = await client.from('contactos')
          .select('id,nombre,telefono,created_at')
          .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(20);
        if (error || !data) return;
        data.forEach(registrarPedidoNuevo);
      } catch (_) { /* El sondeo es solo un respaldo. */ }
    }

    function iniciarNotificacionesPedidos() {
      if (!usuarioActual) return;
      void inicializarPedidos();
      if (!pedidosRealtime) {
        try {
          pedidosRealtime = client.channel('alpha-pedidos-' + String(usuarioActual.id || 'u'))
            .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'contactos' }, payload => registrarPedidoNuevo(payload.new))
            .subscribe();
        } catch (_) { pedidosRealtime = null; }
      }
      if (!pedidosPollTimer) pedidosPollTimer = setInterval(() => void consultarPedidosNuevos(), 20000);
    }

    function detenerNotificacionesPedidos() {
      if (pedidosRealtime) {
        try { void client.removeChannel(pedidosRealtime); } catch (_) { /* Ignore */ }
        pedidosRealtime = null;
      }
      if (pedidosPollTimer) { clearInterval(pedidosPollTimer); pedidosPollTimer = null; }
      pedidosVistosIds.clear();
      pedidosInicializados = false;
      pedidosNuevosSinVer = 0;
      actualizarBadgePedidos();
      actualizarEstadoNotificaciones();
    }

    async function cargarContactosMarketing() {
      const cont = document.getElementById('tablaContactos');
      if (!cont) return;
      cont.innerHTML = '<p class="empty-msg">Cargando contactos...</p>';
      try {
        const data = await leerLista('contactos', () => client.from('contactos').select(CONTACTOS_COLUMNAS).order('created_at', { ascending: false }).order('id', { ascending: false }));
        contactosMarketing = data || [];
        renderizarContactosMarketing();
      } catch (e) {
        if (e instanceof datos.StaleRead) return;
        contactosMarketing = [];
        cont.innerHTML = '<p class="contactos-error">' + escapeHtml(e && e.message ? e.message : String(e)) + '</p>';
      }
    }

    function renderizarContactosMarketing() {
      const cont = document.getElementById('tablaContactos');
      const stats = document.getElementById('statsContactos');
      const chips = document.getElementById('chipsContactos');
      if (!cont) return;

      const estados = [
        { clave: 'pendiente', texto: 'Pendientes', icono: '⏳' },
        { clave: 'exitosa', texto: 'Exitosas', icono: '✅' },
        { clave: 'descartada', texto: 'Descartadas', icono: '🚫' }
      ];
      const conteo = clave => contactosMarketing.filter(c => c.estado === clave).length;

      if (stats) {
        stats.innerHTML = [
          `<button type="button" class="contacto-stat${filtroEstadoContactos === 'todos' ? ' active' : ''}" onclick="filtrarContactosMarketing('todos')"><span>📋 Total</span><strong>${contactosMarketing.length}</strong></button>`,
          ...estados.map(e => `<button type="button" class="contacto-stat estado-${e.clave}${filtroEstadoContactos === e.clave ? ' active' : ''}" onclick="filtrarContactosMarketing('${e.clave}')"><span>${e.icono} ${e.texto}</span><strong>${conteo(e.clave)}</strong></button>`)
        ].join('');
      }
      if (chips) {
        chips.innerHTML = [
          `<button type="button" class="chip-btn${filtroEstadoContactos === 'todos' ? ' active' : ''}" onclick="filtrarContactosMarketing('todos')">Todos</button>`,
          ...estados.map(e => `<button type="button" class="chip-btn${filtroEstadoContactos === e.clave ? ' active' : ''}" onclick="filtrarContactosMarketing('${e.clave}')">${e.icono} ${e.texto} <b>${conteo(e.clave)}</b></button>`)
        ].join('');
      }

      const buscar = String(document.getElementById('buscarContactos')?.value || '').trim().toLowerCase();
      const filtrados = contactosMarketing.filter(c => {
        if (filtroEstadoContactos !== 'todos' && c.estado !== filtroEstadoContactos) return false;
        if (!buscar) return true;
        const telefono = telefonoContactoDigitos(c.telefono);
        return [c.nombre, c.telefono, telefono, c.forma_entrega].some(v => String(v || '').toLowerCase().includes(buscar));
      });

      if (!filtrados.length) {
        cont.innerHTML = `<p class="empty-msg">${contactosMarketing.length ? 'No hay contactos con este filtro.' : 'Sin contactos registrados todavía.'}</p>`;
        return;
      }

      cont.innerHTML = filtrados.map(c => {
        const estado = ['pendiente', 'exitosa', 'descartada'].includes(c.estado) ? c.estado : 'pendiente';
        const etiqueta = { pendiente: 'Pendiente', exitosa: 'Exitosa', descartada: 'Descartada' }[estado];
        const fecha = c.created_at ? new Date(c.created_at).toLocaleString('es-PE') : 'Sin fecha';
        const telefono = String(c.telefono || '');
        const wa = enlaceWhatsAppContacto(telefono);
        const resumen = String(c.pedido_resumen || '').trim();
        const lineas = resumen ? resumen.split('\n').filter(linea => linea.trim()).length : 0;
        return `<article class="contacto-card estado-${estado}">
          <header class="contacto-head">
            <div>
              <strong>${escapeHtml(c.nombre || 'Sin nombre')}</strong>
              <span class="contacto-badge ${estado}">${etiqueta}</span>
            </div>
            <time>${escapeHtml(fecha)}</time>
          </header>
          <div class="contacto-datos">
            <span>${wa ? `<a href="${wa}" target="_blank" rel="noopener noreferrer" title="Escribir por WhatsApp">📱 ${escapeHtml(telefonoContactoTexto(telefono))}</a>` : `📱 ${escapeHtml(telefono || '—')}`}</span>
            <span>📦 ${escapeHtml(c.forma_entrega || 'Entrega sin especificar')}</span>
          </div>
          ${resumen ? `<details class="contacto-pedido"><summary>Ver pedido (${lineas} ${lineas === 1 ? 'línea' : 'líneas'})</summary><pre>${escapeHtml(resumen)}</pre></details>` : ''}
          <div class="contacto-acciones">
            ${estado !== 'exitosa' ? `<button type="button" class="btn-add" onclick="marcarContactoMarketing('${c.id}','exitosa')">✅ Exitosa</button>` : ''}
            ${estado !== 'descartada' ? `<button type="button" class="btn-sec" onclick="marcarContactoMarketing('${c.id}','descartada')">🚫 Descartar</button>` : ''}
            ${wa ? `<button type="button" class="btn-sec" onclick="abrirWhatsAppContacto('${c.id}')">💬 WhatsApp</button>` : ''}
            <button type="button" class="btn-sec" onclick="copiarTelefonoContacto('${c.id}')">📋 Copiar teléfono</button>
            <button type="button" class="btn-del" onclick="eliminarContactoMarketing('${c.id}')">🗑️ Eliminar</button>
          </div>
        </article>`;
      }).join('');
    }

    function filtrarContactosMarketing(estado) {
      filtroEstadoContactos = estado;
      renderizarContactosMarketing();
    }

    function contactoPorId(id) {
      return contactosMarketing.find(c => String(c.id) === String(id));
    }

    function abrirWhatsAppContacto(id) {
      const contacto = contactoPorId(id);
      const enlace = contacto ? enlaceWhatsAppContacto(contacto.telefono) : '';
      if (!enlace) return alert('Este contacto no tiene un teléfono de 9 dígitos válido.');
      window.open(enlace, '_blank', 'noopener,noreferrer');
    }

    async function copiarTelefonoContacto(id) {
      const contacto = contactoPorId(id);
      if (!contacto) return;
      const texto = String(contacto.telefono || '');
      try {
        await navigator.clipboard.writeText(texto);
        mostrarAviso('Teléfono copiado.', 'success');
      } catch {
        const campo = document.createElement('textarea');
        campo.value = texto;
        campo.setAttribute('readonly', '');
        campo.style.position = 'fixed';
        campo.style.opacity = '0';
        document.body.appendChild(campo);
        campo.select();
        document.execCommand('copy');
        campo.remove();
        mostrarAviso('Teléfono copiado.', 'success');
      }
    }

    function exportarContactosMarketing() {
      if (!esAdmin()) return alert('Acceso denegado: Solo los administradores pueden exportar contactos.');
      if (!contactosMarketing.length) return alert('No hay contactos para exportar.');
      const filas = [['Fecha', 'Nombre', 'Teléfono', 'Entrega', 'Estado', 'Pedido']];
      contactosMarketing.forEach(c => filas.push([
        c.created_at ? new Date(c.created_at).toLocaleString('es-PE') : '',
        c.nombre || '',
        telefonoContactoTexto(c.telefono),
        c.forma_entrega || '',
        c.estado || '',
        c.pedido_resumen || ''
      ]));
      const hoja = XLSX.utils.aoa_to_sheet(filas);
      const libro = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(libro, hoja, 'Contactos');
      const fechaHoy = new Date().toISOString().slice(0, 10);
      XLSX.writeFile(libro, `Contactos_ALPHA_${fechaHoy}.xlsx`);
      mostrarAviso('Contactos exportados a Excel.', 'success');
    }

    async function marcarContactoMarketing(id, estado) {
      try {
        const { error } = await client.from('contactos').update({ estado: estado }).eq('id', id);
        if (error) { mostrarAviso('Error: ' + error.message, 'error'); return; }
        mostrarAviso('Contacto marcado como ' + estado + '.', 'success');
        await cargarContactosMarketing();
      } catch (e) {
        mostrarAviso('Error: ' + (e && e.message ? e.message : e), 'error');
      }
    }

    async function eliminarContactoMarketing(id) {
      if (!confirm('¿Eliminar este contacto?')) return;
      try {
        const { error } = await client.from('contactos').delete().eq('id', id);
        if (error) { mostrarAviso('Error: ' + error.message, 'error'); return; }
        mostrarAviso('Contacto eliminado.', 'success');
        await cargarContactosMarketing();
      } catch (e) {
        mostrarAviso('Error: ' + (e && e.message ? e.message : e), 'error');
      }
    }

    function escapeHtml(value) {
      return String(value ?? '').replace(/[&<>'"]/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
    }

    /* ===== Códigos de barras: escaneo rápido y etiquetas P15 ===== */
    let contextoEtiquetaActual = null;
    let sesionEscaner = null;

    function codigoDeProducto(producto) {
      return window.AlphaCodes ? window.AlphaCodes.codeFromId(producto && producto.id) : '';
    }

    let audioEscaner = null;
    function asegurarAudioEscaner() {
      try {
        if (!audioEscaner) {
          const Contexto = window.AudioContext || window.webkitAudioContext;
          if (!Contexto) return null;
          audioEscaner = new Contexto();
        }
        if (audioEscaner.state === 'suspended') void audioEscaner.resume();
      } catch (_) { return null; }
      return audioEscaner;
    }

    function pitido(frecuencia, duracion, tipo = 'sine') {
      const contexto = asegurarAudioEscaner();
      if (!contexto) return;
      try {
        const oscilador = contexto.createOscillator();
        const volumen = contexto.createGain();
        oscilador.type = tipo;
        oscilador.frequency.value = frecuencia;
        volumen.gain.setValueAtTime(0.0001, contexto.currentTime);
        volumen.gain.exponentialRampToValueAtTime(0.14, contexto.currentTime + 0.01);
        volumen.gain.exponentialRampToValueAtTime(0.0001, contexto.currentTime + duracion);
        oscilador.connect(volumen);
        volumen.connect(contexto.destination);
        oscilador.start();
        oscilador.stop(contexto.currentTime + duracion + 0.02);
      } catch (_) { /* el sonido es una confirmación, no bloquea la venta */ }
    }

    function pitidoLectura() {
      pitido(880, 0.09, 'square');
      setTimeout(() => pitido(1320, 0.09, 'square'), 110);
    }

    function pitidoError() {
      pitido(220, 0.18, 'sawtooth');
    }

    function detenerEscaner() {
      document.getElementById('escanerViewport')?.classList.remove('activo');
      if (!sesionEscaner) return;
      sesionEscaner.activo = false;
      if (sesionEscaner.frame) cancelAnimationFrame(sesionEscaner.frame);
      if (sesionEscaner.zxing && sesionEscaner.zxing.stop) {
        try { sesionEscaner.zxing.stop(); } catch (_) { /* ya detenido */ }
      }
      if (sesionEscaner.stream) sesionEscaner.stream.getTracks().forEach(track => track.stop());
      const video = document.getElementById('escanerVideo');
      if (video) video.srcObject = null;
      sesionEscaner = null;
    }

    async function configurarEnfoque(track, punto) {
      if (!track || !track.getCapabilities || !track.applyConstraints) return false;
      let capacidades;
      try { capacidades = track.getCapabilities(); } catch (_) { return false; }
      const avanzado = {};
      const modos = capacidades.focusMode;
      if (Array.isArray(modos) && modos.length) {
        avanzado.focusMode = modos.includes('continuous') ? 'continuous'
          : modos.includes('single-shot') ? 'single-shot' : modos[0];
      }
      if (punto && capacidades.pointsOfInterest) {
        avanzado.pointsOfInterest = [{ x: punto.x, y: punto.y }];
      }
      if (!Object.keys(avanzado).length) return false;
      try {
        await track.applyConstraints({ advanced: [avanzado] });
        return true;
      } catch (_) {
        try {
          for (const clave of Object.keys(avanzado)) {
            await track.applyConstraints({ advanced: [{ [clave]: avanzado[clave] }] });
          }
          return true;
        } catch (_) { return false; }
      }
    }

    function enfocarEnPunto(x, y) {
      const track = sesionEscaner && sesionEscaner.stream && sesionEscaner.stream.getVideoTracks()[0];
      void configurarEnfoque(track, { x, y });
      const foco = document.getElementById('escanerFoco');
      const viewport = document.getElementById('escanerViewport');
      if (foco && viewport) {
        foco.style.left = `${x * 100}%`;
        foco.style.top = `${y * 100}%`;
        foco.classList.remove('activo');
        void foco.offsetWidth;
        foco.classList.add('activo');
      }
    }

    function enfocarCentro() {
      enfocarEnPunto(0.5, 0.5);
    }

    function alternarLinterna() {
      const track = sesionEscaner && sesionEscaner.stream && sesionEscaner.stream.getVideoTracks()[0];
      if (!track) return mostrarAviso('Activa primero la cámara para usar la linterna.', 'error');
      const capacidades = track.getCapabilities ? track.getCapabilities() : {};
      if (!capacidades.torch) return mostrarAviso('Esta cámara no tiene linterna.', 'error');
      const encender = !(track.getSettings && track.getSettings().torch);
      track.applyConstraints({ advanced: [{ torch: encender }] }).then(() => {
        const boton = document.getElementById('btnEscanerLinterna');
        if (boton) boton.textContent = encender ? '🔦 Apagar linterna' : '🔦 Encender linterna';
      }).catch(() => mostrarAviso('No se pudo cambiar la linterna.', 'error'));
    }

    async function abrirEscanerVenta() {
      const modal = document.getElementById('modalEscaner');
      if (!modal || modal.open) return;
      const estado = document.getElementById('escanerEstado');
      if (estado) estado.textContent = 'Preparando cámara…';
      const manual = document.getElementById('escanerCodigoManual');
      if (manual) manual.value = '';
      limpiarInfoEscaneo();
      modal.showModal();
      asegurarAudioEscaner();
      await iniciarEscaner();
    }

    async function actualizarListaCamaras(activoId) {
      const select = document.getElementById('escanerCamara');
      if (!select || !navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
      try {
        const dispositivos = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
        const preferida = dispositivos.find(d => !/wide|ultra|gran angular|angular|frontal|front/i.test(d.label || ''));
        select.replaceChildren(new Option('Cámara del dispositivo', ''));
        dispositivos.forEach((d, i) => select.append(new Option(d.label || `Cámara ${i + 1}`, d.deviceId)));
        select.value = activoId || (preferida && preferida.deviceId) || (dispositivos[0] && dispositivos[0].deviceId) || '';
        return select.value;
      } catch (_) { return ''; }
    }

    async function iniciarEscaner(deviceId) {
      detenerEscaner();
      const estado = document.getElementById('escanerEstado');
      const manual = document.getElementById('escanerCodigoManual');
      const video = document.getElementById('escanerVideo');
      const sinCamara = mensaje => {
        if (estado) estado.textContent = mensaje;
        if (manual) manual.focus();
      };
      if (!window.isSecureContext) return sinCamara('Abre el panel por HTTPS para usar la cámara. Escribe el código abajo.');
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return sinCamara('Este dispositivo no permite usar la cámara. Escribe el código abajo.');
      const usaNativo = !!window.BarcodeDetector;
      if (!usaNativo && (!window.ZXingBrowser || !window.ZXingBrowser.BrowserMultiFormatReader)) {
        return sinCamara('Este navegador no lee códigos con cámara. Escribe el código abajo.');
      }
      try {
        if (usaNativo) {
          const soportados = window.BarcodeDetector.getSupportedFormats ? await window.BarcodeDetector.getSupportedFormats() : [];
          const utiles = soportados.filter(f => f === 'code_128' || f === 'qr_code');
          if (soportados.length && !utiles.length) return sinCamara('Este navegador no reconoce Code128 ni QR. Escribe el código abajo.');
        }
        const selectCamara = document.getElementById('escanerCamara');
        const elegido = deviceId || (selectCamara && selectCamara.value) || '';
        const configuraciones = [];
        if (elegido) configuraciones.push({ video: { deviceId: { exact: elegido } }, audio: false });
        configuraciones.push(
          { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24 } }, audio: false },
          { video: { facingMode: 'environment' }, audio: false },
          { video: true, audio: false }
        );
        let stream = null;
        for (const configuracion of configuraciones) {
          try { stream = await navigator.mediaDevices.getUserMedia(configuracion); break; }
          catch (_) { /* se prueba la siguiente opción */ }
        }
        if (!stream) throw new Error('No se pudo abrir ninguna cámara.');
        video.srcObject = stream;
        await video.play();
        const detector = usaNativo ? new window.BarcodeDetector({ formats: ['code_128', 'qr_code'] }) : null;
        const lienzo = document.getElementById('escanerCanvas');
        if (lienzo) { lienzo.width = 640; lienzo.height = 360; }
        const contexto = lienzo ? lienzo.getContext('2d', { willReadFrequently: true }) : null;
        sesionEscaner = { stream, detector, zxing: null, frame: 0, activo: true, proximo: 0, ocupado: false };
        document.getElementById('escanerViewport')?.classList.add('activo');
        const idActual = (stream.getVideoTracks()[0] && stream.getVideoTracks()[0].getSettings
          && stream.getVideoTracks()[0].getSettings().deviceId) || '';
        // Solo se llena el selector; NO se reinicia la cámara automáticamente
        // porque en algunos equipos eso cancelaba la lectura.
        await actualizarListaCamaras(idActual);

        if (!usaNativo) {
          // Firefox/Safari/iOS: ZXing lee el mismo stream con su propio bucle.
          const lector = new window.ZXingBrowser.BrowserMultiFormatReader();
          sesionEscaner.zxing = await lector.decodeFromStream(stream, video, resultado => {
            if (!sesionEscaner || !sesionEscaner.activo || !resultado) return;
            const texto = resultado.getText ? resultado.getText() : String(resultado);
            if (!window.AlphaCodes || !AlphaCodes.encontrarPorCodigo(texto, listaProductos)) return;
            if (estado) estado.textContent = `Código leído: ${texto}`;
            procesarCodigoEscaneado(texto);
          });
          if (estado) estado.textContent = 'Apunta la cámara al código de barras del perfume…';
          return;
        }
        if (estado) estado.textContent = 'Apunta la cámara al código de barras del perfume…';
        const barrido = async () => {
          const sesion = sesionEscaner;
          if (!sesion || !sesion.activo) return;
          const ahora = Date.now();
          if (ahora < sesion.proximo || sesion.ocupado || !video.videoWidth || !video.videoHeight) {
            sesion.frame = requestAnimationFrame(barrido);
            return;
          }
          sesion.ocupado = true;
          sesion.proximo = ahora + 100; // máximo ~10 intentos por segundo
          try {
            let resultados = [];
            if (lienzo && contexto) {
              // Analiza solo el marco central (el mismo que ve el usuario),
              // reducido a 640×360 para que la decodificación sea rápida.
              const margen = 0.02;
              const sx = Math.round(video.videoWidth * margen);
              const sy = Math.round(video.videoHeight * margen);
              const ancho = Math.max(1, Math.round(video.videoWidth * (1 - 2 * margen)));
              const alto = Math.max(1, Math.round(video.videoHeight * (1 - 2 * margen)));
              contexto.drawImage(video, sx, sy, ancho, alto, 0, 0, 640, 360);
              resultados = await detector.detect(lienzo);
            } else {
              resultados = await detector.detect(video);
            }
            if (resultados.length) {
              if (estado) estado.textContent = `Código leído: ${resultados[0].rawValue}`;
              procesarCodigoEscaneado(resultados[0].rawValue);
              return;
            }
          } catch (_) { /* un fotograma sin lectura no es un error */ }
          finally { if (sesion.activo) sesion.ocupado = false; }
          if (sesion.activo && sesionEscaner === sesion) sesion.frame = requestAnimationFrame(barrido);
        };
        sesionEscaner.frame = requestAnimationFrame(barrido);
      } catch (error) {
        sinCamara(`No se pudo abrir la cámara: ${error && error.message ? error.message : error}. Escribe el código abajo.`);
      }
    }

    function cerrarEscanerVenta() {
      detenerEscaner();
      const modal = document.getElementById('modalEscaner');
      if (modal && modal.open) modal.close();
    }

    let ultimoProductoEscaneado = null;

    function precioInicialScan(producto) {
      if (producto.tipo === 'Perfume para Decant') {
        const decant = Number(producto.precio_decant_3ml || 0);
        if (decant > 0) return decant.toFixed(2);
      }
      return Number(producto.precio_sugerido || 0).toFixed(2);
    }

    function mostrarInfoEscaneo(producto, info) {
      const contenedor = document.getElementById('escanerInfo');
      if (!contenedor) return;
      ultimoProductoEscaneado = { producto, info, pendiente: true };
      const esLiquido = producto.tipo === 'Perfume para Decant';
      const clave = claveInventarioVenta(producto);
      const filas = listaProductos.filter(p => claveInventarioVenta(p) === clave);
      const ubicaciones = UBICACIONES_INVENTARIO.map(u => {
        const delLugar = filas.filter(p => (p.ubicacion_stock || 'Tienda Local') === u);
        if (!delLugar.length) return '';
        const stock = delLugar.reduce((suma, p) => suma + (Number(p.stock) || 0), 0);
        const ml = delLugar.reduce((suma, p) => suma + mlVentaDisponible(p), 0);
        return `<span>${ICONOS_UBICACION[u]} ${escaparHTML(u)}: ${esLiquido ? `${Math.round(ml)} ml` : `${stock} uds`}</span>`;
      }).filter(Boolean).join('');
      const ml = mlVentaDisponible(producto);
      const stock = filas.reduce((suma, p) => suma + (Number(p.stock) || 0), 0);
      const tamanos = ['2ml', '3ml', '5ml', '10ml', '30ml'];
      const opcionesTamano = tamanos.map(t => `<option value="${t}"${t === '3ml' ? ' selected' : ''}>${t}</option>`).join('');
      contenedor.innerHTML = `
        <strong>${escaparHTML(producto.nombre)} · unidad ${String(info.indice).padStart(2, '0')}</strong>
        <dl>
          <dt>Precio sugerido</dt><dd>S/ ${Number(producto.precio_sugerido || 0).toFixed(2)}</dd>
          <dt>Presentación</dt><dd>${escaparHTML(producto.tipo)} · ${escaparHTML(producto.tamano || '')}</dd>
          <dt>Disponible</dt><dd>${esLiquido ? `${Math.round(ml)} ml` : `${stock} unidades`}</dd>
          <dt>Código</dt><dd>${escaparHTML(info.codigo)}</dd>
          <div class="escaner-ubicaciones"><dt>Ubicaciones</dt><dd>${ubicaciones || 'Sin stock registrado'}</dd></div>
        </dl>
        <div class="escaner-venta">
          ${esLiquido ? `<label class="ancho">Tamaño del decant
            <select id="scanTamano" onchange="actualizarPrecioScan()">${opcionesTamano}</select>
          </label>` : ''}
          <label>Cantidad
            <input type="number" id="scanCantidad" min="1" value="1" inputmode="numeric" oninput="actualizarPrecioScan()">
          </label>
          <label>Precio (S/)
            <input type="number" id="scanPrecio" step="0.01" min="0" value="${precioInicialScan(producto)}" inputmode="decimal">
          </label>
          <button type="button" class="btn-add ancho" onclick="agregarDesdeEscaner()">➕ Agregar a la venta</button>
          <button type="button" class="btn-sec ancho" onclick="escanearOtro()">📷 Escanear otro</button>
          <button type="button" class="btn-sec ancho" onclick="cerrarEscanerVenta()">Cerrar y usar el formulario</button>
        </div>
      `;
      contenedor.classList.remove('hidden');
    }

    function actualizarPrecioScan() {
      if (!ultimoProductoEscaneado) return;
      const campo = document.getElementById('scanPrecio');
      if (!campo) return;
      const selectorTamano = document.getElementById('scanTamano');
      if (!selectorTamano) return; // Los perfumes sellados no tienen promo de decant.
      const tamano = selectorTamano.value || '3ml';
      const cantidad = document.getElementById('scanCantidad')?.value || 1;
      const promo = precioDecantPromoUnitario(ultimoProductoEscaneado.producto.nombre, tamano, cantidad);
      if (promo !== null) { campo.value = promo.toFixed(2); return; }
      const columna = `precio_decant_${parseInt(tamano, 10)}ml`;
      const valor = ultimoProductoEscaneado.producto[columna];
      if (valor != null && Number(valor) > 0) campo.value = Number(valor).toFixed(2);
    }

    function limpiarInfoEscaneo() {
      const contenedor = document.getElementById('escanerInfo');
      if (contenedor) { contenedor.innerHTML = ''; contenedor.classList.add('hidden'); }
      ultimoProductoEscaneado = null;
    }

    function escanearOtro() {
      limpiarInfoEscaneo();
      const estado = document.getElementById('escanerEstado');
      if (estado) estado.textContent = 'Preparando cámara…';
      void iniciarEscaner();
    }

    function agregarDesdeEscaner() {
      if (!ultimoProductoEscaneado) return;
      const { producto } = ultimoProductoEscaneado;
      const cantidad = Math.max(1, Math.floor(Number(document.getElementById('scanCantidad')?.value) || 1));
      const precio = Math.max(0, Number(document.getElementById('scanPrecio')?.value) || 0);
      document.getElementById('itemTipo').value = producto.tipo === 'Perfume para Decant' ? 'Decant' : 'Perfume Sellado';
      document.getElementById('itemCantidad').value = String(cantidad);
      document.getElementById('itemPrecio').value = precio.toFixed(2);
      if (producto.tipo === 'Perfume para Decant') {
        const tamano = document.getElementById('scanTamano')?.value || '3ml';
        document.getElementById('itemTamano').value = tamano;
      }
      agregarAlCarrito();
      const regalo = document.getElementById('modalRegaloPerfume');
      // El escáner nunca se reabre solo: para seguir escaneando, el trabajador
      // pulsa "📷 Escanear otro" o el botón principal de la pantalla de ventas.
      if (!regalo || regalo.classList.contains('hidden')) cerrarEscanerVenta();
    }

    function procesarCodigoEscaneado(valor) {
      const info = window.AlphaCodes ? window.AlphaCodes.parsearCodigo(valor) : { codigo: String(valor || '').trim().toUpperCase(), indice: 1 };
      const producto = window.AlphaCodes ? window.AlphaCodes.encontrarPorCodigo(info.codigo, listaProductos) : null;
      if (!producto) {
        pitidoError();
        const estado = document.getElementById('escanerEstado');
        if (estado) estado.textContent = `Código ${info.codigo || '(vacío)'} no reconocido. Revisa la etiqueta o escribe el código.`;
        return;
      }
      pitidoLectura();
      const estado = document.getElementById('escanerEstado');
      if (estado) estado.textContent = `${producto.nombre} · unidad ${String(info.indice).padStart(2, '0')} · listo para vender`;
      mostrarInfoEscaneo(producto, info);
      detenerEscaner();
      aplicarProductoEscaneado(producto, info.indice);
    }

    function aplicarProductoEscaneado(producto, indice) {
      const campoTipo = document.getElementById('itemTipo');
      const campoBuscador = document.getElementById('itemBuscador');
      const modos = {
        'Perfume Sellado': 'Perfume Sellado',
        'Perfume para Decant': 'Decant',
        'Decant Vacío': 'Decant Vacío'
      };
      const modo = modos[producto.tipo];
      if (!modo) return mostrarAviso('Ese tipo de producto no se puede vender con escáner.', 'error');
      campoTipo.value = modo;
      if (campoBuscador) campoBuscador.value = producto.nombre;
      const ubicacion = producto.ubicacion_stock;
      if (UBICACIONES_INVENTARIO.includes(ubicacion) && document.getElementById('vtaCanal').value !== ubicacion && carritoCompatibleConCanal(ubicacion)) {
        elegirCanalVenta(ubicacion);
      }
      actualizarOpcionesVenta();
      const indiceGrupo = inventarioVentaGrupos.findIndex(grupo => grupo.filas.some(fila => String(fila.id) === String(producto.id)));
      if (indiceGrupo >= 0) seleccionarPerfumeVenta(indiceGrupo);
      document.getElementById('itemCantidad').value = '1';
      const siguiente = modo === 'Decant' ? document.getElementById('itemTamano') : document.getElementById('itemCantidad');
      if (siguiente && !document.getElementById('modalEscaner').open) siguiente.focus();
      const unidad = indice ? ` · unidad ${String(indice).padStart(2, '0')}` : '';
      mostrarAviso(`${producto.nombre}${unidad} listo. Revisa ml/cantidad y agrégalo a la venta.`, 'success');
    }

    function indiceGuardadoCodigo(id) {
      try { return Math.max(1, Number(localStorage.getItem(`alpha-codigo-unidad-${id}`)) || 1); }
      catch (_) { return 1; }
    }

    function guardarIndiceCodigo(id, indice) {
      try { localStorage.setItem(`alpha-codigo-unidad-${id}`, String(indice)); }
      catch (_) { /* el contador es solo comodidad local */ }
    }

    async function imprimirCodigoInventario() {
      const contexto = contextoEtiquetaActual;
      if (!contexto || contexto.esEnvase) return mostrarAviso('Abre un perfume sellado o abierto para imprimir su código.', 'error');
      const destino = document.getElementById('codigoDestino')?.value;
      const fila = (destino && listaProductos.find(p => String(p.id) === String(destino)))
        || contexto.filaReferencia
        || (contexto.esGrupo && contexto.producto.filas ? contexto.producto.filas[0] : contexto.producto);
      if (!fila) return mostrarAviso('No se encontró la fila de inventario de este perfume.', 'error');
      if (!codigoDeProducto(fila)) return mostrarAviso('Este producto no tiene un código asignado.', 'error');
      const esLiquidoFila = fila.tipo === 'Perfume para Decant';
      const ml = esLiquidoFila ? mlVentaDisponible(fila) : (parseInt(fila.tamano, 10) || 100);
      if (!(ml > 0)) return mostrarAviso('No hay ml válidos para imprimir la etiqueta.', 'error');
      const cantidad = Math.max(1, Math.min(50, Number(document.getElementById('cantidadEtiquetasCodigo') && document.getElementById('cantidadEtiquetasCodigo').value) || 1));
      if (!window.AlphaP15 || !window.AlphaP15.imprimirCodigo) return mostrarAviso('La impresora P15 no está disponible en este navegador.', 'error');

      let codigos = [];
      let origen = 'centralizado';
      const reserva = await client.rpc('alpha_reservar_codigos', {
        p_producto: fila.id,
        p_cantidad: cantidad,
        p_tipo: esLiquidoFila ? 'abierto' : 'sellado',
        p_ubicacion: fila.ubicacion_stock || 'Tienda Local'
      });
      const error = reserva && reserva.error;
      const funcionAusente = error && /alpha_reservar_codigos|Could not find the function|PGRST202/i.test(error.message || '');
      if (!error && reserva && Array.isArray(reserva.data) && reserva.data.length) {
        codigos = reserva.data.map(filaCodigo => filaCodigo.codigo);
      } else if (funcionAusente) {
        // Mientras no se ejecute 07-codigos-tipo-ubicacion.sql se mantiene el consecutivo local.
        origen = 'local';
        let indice = indiceGuardadoCodigo(fila.id);
        codigos = Array.from({ length: cantidad }, () => {
          const codigoUnidad = window.AlphaCodes.codigoUnidad(fila.id, indice);
          guardarIndiceCodigo(fila.id, indice + 1);
          indice++;
          return codigoUnidad;
        });
      } else {
        return mostrarAviso(`No se pudieron reservar los códigos: ${error ? (error.message || error) : 'respuesta vacía'}.`, 'error');
      }

      for (let i = 0; i < codigos.length; i++) {
        const impreso = await window.AlphaP15.imprimirCodigo({
          nombre: contexto.producto.nombre, tamano: `${ml} ml`, codigo: codigos[i],
          formato: document.getElementById('formatoCodigo')?.value || 'qr'
        });
        if (!impreso) return mostrarAviso('La P15 no confirmó la impresión. Revisa la etiqueta antes de reintentar.', 'error');
        if (i < codigos.length - 1) await new Promise(resolver => setTimeout(resolver, 350));
      }
      mostrarAviso(`${cantidad} ${cantidad === 1 ? 'etiqueta única impresa' : 'etiquetas únicas impresas'} (${origen}): ${codigos[0]}${codigos.length > 1 ? ` … ${codigos[codigos.length - 1]}` : ''}.`, 'success');
    }

    window.addEventListener('online', () => { if (!document.getElementById('modalTrasladoStock').classList.contains('hidden')) validarCantidadTraslado(); });
    window.addEventListener('offline', () => { if (!document.getElementById('modalTrasladoStock').classList.contains('hidden')) validarCantidadTraslado(); });

    // Los gráficos se dibujan cuando el análisis se abre, para que tengan el ancho real.
    document.getElementById('histAnalisis')?.addEventListener('toggle', evento => {
      if (evento.target.open) void cargarHistorial();
    });

    document.getElementById('btnCerrarEscaner')?.addEventListener('click', cerrarEscanerVenta);
    document.getElementById('btnEscanerManual')?.addEventListener('click', () => {
      asegurarAudioEscaner();
      procesarCodigoEscaneado(document.getElementById('escanerCodigoManual').value);
    });
    document.getElementById('escanerCodigoManual')?.addEventListener('keydown', evento => {
      if (evento.key === 'Enter') {
        evento.preventDefault();
        procesarCodigoEscaneado(evento.target.value);
      }
    });
    document.getElementById('escanerViewport')?.addEventListener('click', evento => {
      if (!sesionEscaner) return;
      const rect = evento.currentTarget.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (evento.clientX - rect.left) / rect.width));
      const y = Math.min(1, Math.max(0, (evento.clientY - rect.top) / rect.height));
      enfocarEnPunto(x, y);
    });
    document.getElementById('escanerCamara')?.addEventListener('change', evento => {
      if (!document.getElementById('modalEscaner').open) return;
      void iniciarEscaner(evento.target.value);
    });
    document.getElementById('modalEscaner')?.addEventListener('close', detenerEscaner);

// A loader failure must not become an unhandled rejection from an inline handler.
cargarProductos = protegerCarga('productos', cargarProductos);
cargarTodo = protegerCarga('actualizar', cargarTodo);
cargarHistorial = protegerCarga('historial', cargarHistorial);
cargarCierreInventario = protegerCarga('cierre', cargarCierreInventario);
cargarEstadoAsistencia = protegerCarga('asistencia', cargarEstadoAsistencia);
cargarHistorialAsistencia = protegerCarga('asistencia-lista', cargarHistorialAsistencia);
exportarExcel = protegerCarga('excel', exportarExcel);
