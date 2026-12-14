# ALPHA Store

Prototipo público de comercio electrónico para ALPHA Perfumería, en Ica, Perú.

## Tecnología

El proyecto mantiene la tecnología que ya utilizaba el repositorio: HTML, CSS y JavaScript sin compilación. El catálogo se consulta en modo de solo lectura desde la vista pública `catalogo_publico` de Supabase. El panel interno anterior no forma parte de la nueva interfaz; su estado completo se conserva en `alpha-anterior-2026-10-28.zip`.

## Funciones implementadas

- Inicio, colección, guía de presentaciones, nosotros y contacto.
- Catálogo real desde Supabase, sin precios de respaldo.
- Búsqueda por nombre y por marca cuando esta esté registrada en los metadatos confirmados.
- Filtros por categoría y rango de precio.
- Ficha de producto con sus opciones de venta en decant (3, 5, 10 y 30 ml), con precio o cotización por WhatsApp.
- Carrito persistente con cantidades, subtotales, total y retiro de productos.
- Resumen de pedido copiable.
- Recolección de datos del cliente (nombre y celular) antes de enviar por WhatsApp.
- Registro de contactos para marketing, solo activos cuando la venta se marca como exitosa.
- Panel de administración (`panel/index.html`, pestaña "Contactos Marketing") para gestionar contactos.
- `admin.html` redirige al panel.
- Estados de carga, error, resultados vacíos y carrito vacío.
- Navegación por teclado, etiquetas accesibles y estilos responsivos.

## Datos pendientes de confirmación

- Dirección exacta, horario, condiciones de pago y entrega.
- Confirmar la identidad exacta y la marca de `LOVE POTION`, nombre compartido por varias fragancias.
- Tamaño y fragancia del decant de regalo.
- Historia institucional de ALPHA.

El WhatsApp oficial es el +51 927 025 595 y ya está configurado en `STORE_CONFIG.whatsappNumber`, dentro de `app.js`. El respaldo anterior no contiene un webhook ni una configuración de recordatorios por WhatsApp; para conectar la automatización existente hace falta su URL o configuración real.

Las marcas, categorías y notas olfativas investigadas se mantienen en `product-metadata.js`. Cada ficha enlaza la fuente consultada. La fotografía de decants del inicio es de Stefanie Berlin en Pexels y se usa conforme a su licencia gratuita.

## Contactos para marketing

La tienda recoge nombre y celular del cliente antes de enviar el pedido por WhatsApp. El contacto se crea como **pendiente** en la tabla `contactos`. Solo los contactos con estado **exitosa** deben usarse para envíos de recordatorios, promociones, combos o nuevos ingresos.

Para marcar una venta como exitosa:
- Ejecuta el SQL de contactos en Supabase (una sola vez).
- Abre `panel/index.html`, inicia sesión con tu cuenta de Supabase y ve a la pestaña "📱 Contactos Marketing".
- Pulsa "Marcar exitosa" en el contacto correspondiente. Solo esos contactos se usarán para marketing.

El panel usa **Supabase Auth** (correo y contraseña). La seguridad real no depende de ocultar el panel, sino de las políticas RLS de Supabase: la clave `anon` es pública por diseño y solo debe permitir leer la vista `catalogo_publico` y registrarse en `contactos`.

Sirve la carpeta con cualquier servidor HTTP estático y abre `index.html`. `catalogo.html` conserva compatibilidad con enlaces antiguos y redirige a la colección nueva.

## Estructura del repositorio

- **Raíz**: tienda pública (`index.html`, `app.js`, `styles.css`, `alpha-data.js`, `store-core.js`, `product-metadata.js`, `decant-pricing.js`, `ticket.js`, `sw.js`, `manifest.webmanifest`) y `assets/`.
- **`panel/`**: panel interno (ventas, inventario, asistencia, caja, reportes).
- **`panel/database/`**: scripts SQL que se ejecutan a mano en el SQL Editor de Supabase.
- **`panel/tests/`**: pruebas automatizadas de la impresora P15 (`npm test`).
- **`panel/docs/`**: documentación de la impresora Marklife P15.
- **`.github/workflows/pages.yml`**: publicación automática en GitHub Pages al hacer push a `main`.
- Los respaldos, ZIP y artefactos locales quedan fuera del repositorio mediante `.gitignore`.

Los scripts cuyo nombre aparece como `ALPHA-SQL/NN-....sql` viven en una carpeta privada **fuera de este repositorio**; los que están versionados aquí se encuentran en `panel/database/`.

Antes de publicar, revisa en Supabase:

1. **Desactiva el registro público** (Authentication → Providers → Email → “Allow new users to sign up”) y crea las cuentas de trabajadores manualmente desde Authentication → Users.
2. Ejecuta `01-bloquear-anonimo.sql` (guardado fuera del proyecto, en el Escritorio, carpeta `ALPHA-SQL`) en el SQL Editor. Ese script bloquea todo el acceso anónimo, deja solo la lectura de `catalogo_publico` y el INSERT en `contactos`, y protege los precios del producto para que solo un administrador los cambie.
3. Usa **Supabase Auth** para el panel y exige contraseñas fuertes; activa MFA para los administradores si está disponible.
4. Verifica que RLS esté activo en todas las tablas y que las políticas de escritura comprueben el rol o correo del administrador, no solo `authenticated`.
5. La tabla `contactos` debe permitir **solo INSERT anónimo**; nunca SELECT, UPDATE ni DELETE para `anon`.
6. No publiques claves `service_role`, archivos `.env`, respaldos ni capturas con datos reales.

En el panel, las cuentas que no están en `ADMIN_EMAILS` solo ven las pestañas **Vender**, **Inventario**, **Solicitudes** y **Asistencia**. Las pestañas de historial, cierre de caja y contactos, y los costos/márgenes, quedan ocultos para ellas.

## Códigos de barras y venta rápida

- En **Inventario**, abre un perfume sellado o abierto y usa **«Imprimir código»** para enviar etiquetas a la Marklife P15 (40 × 12 mm). Cada etiqueta muestra **solo el nombre del perfume** y un código único por unidad: `A00012345-01`, `A00012345-02`, … (`panel/barcodes.js`). El sufijo es el número de botella/unidad; el prefijo sale del `id` real de la fila. Antes de imprimir, el modal de inventario permite elegir **para qué es el código** (sellado o abierto, y su ubicación) y el **formato**: `Solo QR grande` (por defecto, recomendado para cámara; el QR cuadrado ocupa casi toda la altura de la etiqueta de 40 × 12 mm), `QR + código de barras` o `Solo código de barras`. El escáner lee ambos formatos, así que las etiquetas antiguas con Code128 siguen funcionando. Al escanear, el panel muestra nombre, precio, ml, presentación, código y existencias por ubicación.
- Si se ejecuta `ALPHA-SQL/07-codigos-tipo-ubicacion.sql`, los códigos los asigna Supabase con la función `alpha_reservar_codigos`: hay una fila por unidad en `codigos_unidad`, con `codigo` único, `tipo` (sellado/abierto) y `ubicacion`. El panel usa esa vía automáticamente. Ese script reemplaza al anterior `06-solo-codigos-centralizados.sql`.
- Si además se ejecuta `ALPHA-SQL/09-marcar-codigos-vendidos.sql`, al confirmar una venta el panel marca como `vendido` únicamente los códigos que se escanearon para esa venta. Si el carrito se anula, los códigos siguen `disponible`. Sin ese SQL la venta funciona igual; solo no cambia el estado del código.
- Si Supabase muestra `42883: function public.alpha_marcar_codigos_vendidos(text[]) does not exist`, ejecuta primero ese script 09 (lo crea) y luego vuelve a ejecutar el script que falló. La función detecta si la columna de estado se llama `estado` o `vendido`.
- Mientras ese SQL no se ejecute, el panel mantiene el consecutivo en el `localStorage` del dispositivo (`alpha-codigo-unidad-<id>`) como respaldo, para no dejar de imprimir etiquetas. El aviso indica si el origen fue “centralizado” o “local”.
- En **Vender**, el escáner **solo se abre cuando pulsas «📷 Escanear y vender»** (o el botón 📷 del buscador). No se abre al entrar a la pestaña ni después de agregar productos; para seguir escaneando, pulsa **«📷 Escanear otro»** dentro del escáner o vuelve a pulsar el botón principal. Con Chrome Android sobre HTTPS usa la cámara; el panel pide la trasera de forma estricta y muestra un selector de cámara para cambiar de lente si el dispositivo abre la gran angular. Si el navegador no tiene `BarcodeDetector` nativo (Firefox, Safari o iOS), se usa ZXing (`@zxing/browser@0.2.1`, cargado con SRI) sobre el mismo stream de cámara. Hay botón de linterna cuando el dispositivo la soporta. Al abrir la cámara se pide `focusMode: continuous` y, si el equipo lo permite, se puede **tocar la imagen del código** (o pulsar «🎯 Enfocar») para enfocar ese punto con `pointsOfInterest`. Para acelerar la lectura se limita la cámara a 1280×720 / 24 fps y se analiza solo el marco central reducido a 640×360, unas 10 veces por segundo. Es el mismo enfoque que usan html5-qrcode (`fps` + `qrbox`) y ZXing (`decodeFromStream`). Si el navegador no expone `BarcodeDetector`, escribe el código (por ejemplo `A00012345-01`) y pulsa Enter. El sufijo se ignora para buscar el perfume, pero se muestra en el aviso como “unidad 01”. El diálogo **permanece abierto**: muestra los datos y un formulario de venta rápida (tamaño de decant si aplica, cantidad y precio) con botones «Agregar a la venta», «Escanear otro» y «Cerrar y usar el formulario». No se cierra solo. Mientras la cámara está activa, una línea tipo láser recorre la imagen de arriba abajo; al leer un código suena un pitido doble (y un tono grave si el código no se reconoce). El sonido se genera con Web Audio, sin archivos extra. Los datos se toman del inventario vigente, así que al abrir un perfume sellado el nuevo frasco abierto aparece con su propio código y sus ml actualizados. La búsqueda manual por nombre sigue disponible debajo del botón de escáner.
- El código **no contiene precios**: el panel busca la fila en `listaProductos`, recalcula precio, ml y ubicación, y deja listo el perfume para confirmar la cantidad. Vender un producto escaneado sigue usando exactamente la misma validación de stock y la misma inserción en `ventas` que la venta manual.
- Las etiquetas se imprimen solo para perfumes sellados y abiertos, no para envases vacíos. El número de etiquetas se elige en el modal de inventario.
- **iOS no puede conectar con la P15**: la impresora usa Web Bluetooth y Safari/iOS no lo soporta. Para las etiquetas de los **decants vendidos** (nombre, tamaño y ml), si el dispositivo no tiene Web Bluetooth, el botón **«🏷️ Imprimir etiqueta»** abre una etiqueta en formato 40 × 12 mm que se puede enviar por **AirPrint** o guardar como PDF. En Android con Chrome se sigue imprimiendo directo en la P15.

## Pantalla de venta rápida

La pestaña **Vender** se rediseñó para venderse con el mínimo de pasos, pensada sobre todo para el celular:

- Barra superior con el total del día y un botón grande para escanear; el detalle completo de caja queda oculto hasta que se pulsa **«Ver caja»**.
- Tipo de producto y punto de venta se eligen con botones grandes, no con desplegables.
- Cada perfume se agrega con un solo toque en **«＋ Agregar»**, usando el precio sugerido. El botón **«✏️ Ajustar»** deja elegir cantidad y precio antes de agregar.
- Los decants se eligen con botones de tamaño (2, 3, 5, 10 y 30 ml).
- El carrito permite cambiar cantidades con **+ / −** y editar el precio unitario de cada línea sin volver al formulario.
- El total y el botón **«💳 Cobrar»** quedan fijos abajo durante toda la venta.
- El método de pago se elige con botones grandes; notas y comprobante se guardan dentro de **«📝 Notas y comprobante»**.
- Al agregar un perfume sellado se abre siempre el modal para elegir el decant de regalo de 3 ml (se puede confirmar o cerrar). Ya no hay casilla ni `confirm()` del navegador. Si no hay perfumes abiertos en ese punto de venta, se muestra un aviso y se continúa sin regalo.
- La cámara nunca se abre sola: solo se activa al pulsar el botón de escanear. Dentro del escáner se sigue pudiendo escribir el código manualmente.

La lógica de validación de stock, reservas, inserción en `ventas`, códigos escaneados, comprobantes e impresión de tickets no cambió.

### Inventario y reportes

- **Inventario**: los controles de búsqueda, orden, filtros y ubicación quedan fijos al desplazarte, se agregó un botón **«🔄 Actualizar»** y un selector **«▦ Tarjetas / ☰ Lista»**. La vista de lista muestra más productos por pantalla con el mismo stock por ubicación y el acceso a **Gestionar**. La preferencia se recuerda en el dispositivo.
- **Vista del inventario para trabajadores**: quien no es administrador ve una pantalla distinta con los **perfumes sellados** y una columna por cada ubicación (**Local, Móvil 1, Móvil 2 y Barbería**) con el stock de cada una. Cada perfume muestra su **foto**, su nombre, el botón **«🧴 Abrir para decantar»** y el botón **«↔️ Cambiar de ubicación»**. Al abrir un sellado se descuenta una unidad, se crea el registro como **Perfume para Decant** en la categoría de abiertos y aparece de inmediato en la sección **«🧪 Perfumes abiertos para decantar»** de la misma vista (con sus ml restantes y ubicación). Los controles de administrador (altas, costos, alertas, filtros avanzados y vista de tarjetas) quedan ocultos.
- **Cambio de ubicación**: cada perfume sellado o abierto del inventario tiene un botón **«↔️ Mover a otro carro / local»** que abre directamente el modal; no hay que entrar a Gestionar. El modal tiene tres pasos numerados, origen y destino se eligen con botones grandes, las ubicaciones sin stock aparecen desactivadas, hay controles **− / +** y **Todo**, y el botón muestra «Confirmar: N frascos → Destino». Después de confirmar aparece un aviso con **↩️ Deshacer** válido durante 5 minutos. **Sin internet el botón queda bloqueado** con el mensaje «Sin conexión: no se puede registrar»: el traslado no se guarda a medias ni se olvida.

## Dos carros Alpha Móvil

Los puntos de venta son ahora **Tienda Local, Alpha Móvil 1, Alpha Móvil 2 y Barbería**. El stock, las ventas, la caja del día, los cierres y los reportes distinguen ambos carros. Los registros antiguos que decían solo «Alpha Móvil» se leen como **Alpha Móvil 1**; las ventas nuevas ya se guardan con el carro elegido.

Si los traslados al carro 2 son rechazados por Supabase, ejecuta `ALPHA-SQL/11-permitir-alpha-movil-2.sql`: muestra los valores actuales, quita el CHECK antiguo, **normaliza primero** los datos («Alpha Móvil» → «Alpha Móvil 1», variantes sin tilde, etc.) y recién después crea la restricción con las cuatro ubicaciones. Si sale `23514: check constraint ... violated by some row`, significa que había filas con un valor no reconocido: el script ya las mueve a Tienda Local antes de crear el CHECK. La parte de `codigos_unidad` se omite sola si la tabla no existe o si no tiene una columna de ubicación reconocida (`ubicacion` o `ubicacion_stock`), para no dar error 42703. El panel mostrará el error exacto de la base de datos si aún falla algo; también revisa si la función `alpha_reservar_codigos` valida el parámetro `p_ubicacion` y amplíala si es necesario.

## Punto de trabajo elegido por el trabajador

Cada persona elige dónde trabaja ese día desde su propia cuenta, sin que un administrador tenga que asignarlo. La elección está disponible en:

- **Vender → 📍 Mi punto de trabajo de hoy**, sobre la lista de perfumes.
- **⏱️ Asistencia → 📍 Mi punto de trabajo de hoy**, antes de marcar la entrada.

Al tocar **Tienda Local, Alpha Móvil 1, Alpha Móvil 2 o Barbería**, la elección se guarda para la fecha actual en el dispositivo y se publica en `vendedores_ubicacion` para que administración vea el último punto de cada persona. Al día siguiente se sugiere el último punto usado y se puede cambiar con un toque.

Cuando un trabajador elige su punto:

- El punto de venta se fija en esa ubicación: el stock, las ventas y la caja se registran desde ahí.
- Si busca un perfume que no tiene en su punto pero sí en otro, la lista muestra «Sí en Móvil 2 · tócalo para traerlo». Al tocarlo se ofrece mover **1 unidad sellada** desde ese carro al suyo y el perfume queda listo para vender.
- Si toca una ubicación con stock de otro punto, su punto de trabajo del día cambia a esa ubicación y se guarda la nueva elección.
- Si el carrito ya tiene productos de otra ubicación, primero debe retirarlos para poder cambiar de punto (misma validación de siempre).

En **⏱️ Asistencia**, los administradores ven la tarjeta **🗺️ Puntos de trabajo del equipo** con el último punto elegido por cada persona y la hora del cambio. Ya no existe un formulario para asignar ubicaciones.

Para habilitar la publicación del punto de trabajo en Supabase hay que ejecutar una sola vez `panel/database/vendedores-ubicacion.sql`. Crea `vendedores_ubicacion`, activa RLS y permite que cada usuario autenticado lea los puntos del equipo y escriba únicamente su propia fila. Si no se ejecuta, la elección sigue funcionando en el dispositivo, pero administración no verá el cambio. Si la tabla ya existía con la política anterior, el script reemplaza las políticas y permite la escritura propia.


### Perfil de vendedor y usuarios registrados

Cada persona puede personalizar su identidad en el panel con el botón **«✏️ Mi perfil»** del encabezado: nombre visible, teléfono, avatar (emoji), color y una biografía corta. El avatar y el nombre se muestran arriba de todo; los datos se guardan por correo en Supabase.

Los administradores ven en **⏱️ Asistencia → 👥 Usuarios registrados** la lista de usuarios del equipo (perfiles creados, más los correos que aparecen en ventas y asistencia), con su avatar, nombre, teléfono, biografía y el último punto de trabajo elegido. Desde cada fila pueden pulsar **«✏️ Perfil»** para editar el perfil de ese usuario.

Antes de usar los perfiles hay que ejecutar una vez `ALPHA-SQL/12-perfiles-vendedor.sql` en el mismo proyecto de Supabase. Crea `perfiles_vendedor` con RLS: cada usuario crea y edita su propio perfil, todos pueden leerlos y los administradores pueden editar cualquiera. Si el SQL no se ejecuta, el panel sigue funcionando con el nombre por defecto.

Si no aparece la tabla, verifica en el SQL Editor con:
`select table_schema, table_name from information_schema.tables where table_name = 'vendedores_ubicacion';`

Debe estar en el esquema `public` y en el mismo proyecto de Supabase que usa el panel. El script termina con esa misma comprobación para confirmarlo.
- **Historial y Reportes**: arriba aparece un resumen del período (total cobrado, cantidad de ventas, ticket promedio y ganancia neta para administradores), botones rápidos de fecha (**Hoy, Ayer, 7 días, 30 días, Todo**) y un buscador por producto, vendedor o nota. El listado diario va primero; los gráficos, comparativa por vendedor y más vendidos se agrupan en **«📈 Ver análisis y reportes»**, que se abre cuando se necesita. Las cifras y los permisos de administrador son los mismos de siempre.

## Menú de secciones, cierre y asistencia

- El menú con **Vender, Inventario, Solicitudes, Cierre de inventario, Historial y Reportes, Asistencia y Contactos Marketing**ahora se abre y se cierra con el botón **«☰ Menú de secciones»** (tres rayitas). Al elegir una sección el menú se cierra solo.
- **Cierre de inventario**: encabezado con fecha, botones **Hoy** y **Actualizar**, estado «✅ Cierre completo / ⏳ pendiente», buscador de perfumes dentro del conteo y tarjetas por ubicación con distintivo **Guardado / Pendiente** y su botón grande para guardar.
- **Asistencia**: tarjeta de jornada con distintivo **EN TURNO / FUERA DE TURNO**, temporizador grande y botones de entrada y salida, más cifras de hoy, horas de los últimos 7 días y total de jornadas. El historial se muestra en filas más claras.
- `habibi@alpha.com` tiene los mismos permisos de administrador que `diego@alpha.com`, `luis@alpha.com` y `mau@alpha.com`, por lo que puede ver historial de ventas y el resto de secciones de administrador.

## Promo de decants 2x

En la pantalla **Vender**, los decants de **3 ml, 5 ml y 10 ml** tienen descuento cuando se venden **2 o más unidades** de la misma fragancia:

- 3 ml: 2 × S/ 25 = **S/ 12.50 por decant**.
- 5 ml: 2 × S/ 45 = **S/ 22.50 por decant**.
- 10 ml: 2 × S/ 60 = **S/ 30.00 por decant**.

Desde la segunda unidad, **todas** las unidades de esa fragancia llevan el precio promo (por ejemplo, 3 decants de 3 ml = S/ 37.50). Aplica a **todos los perfumes excepto** `9PM Night Out`, `Liquid Brun`, `Al Haramain Amber Oud / Gold Edition` y `Bharara`. No aplica a 2 ml ni a 30 ml.

El precio sugerido se actualiza solo al cambiar la cantidad o el tamaño, tanto en el formulario como en el escáner y en el carrito. Si el trabajador edita el precio manualmente, se respeta. La promo también se muestra como aviso «🎉 Promo 2x… aplicada».

## Avisos de nuevos pedidos

Cuando la tienda pública registra un contacto nuevo en la tabla `contactos`, el panel avisa sin necesidad de estar en la pestaña de marketing:

- Aviso en pantalla con el nombre y teléfono (solo para administradores), sonido y un contador en la pestaña **📱 Contactos Marketing**. El contador se limpia al abrir esa pestaña.
- Se usa **Supabase Realtime** sobre `INSERT` en `contactos`, con un respaldo que consulta la tabla cada 20 segundos por si Realtime no está publicado o se pierde la conexión.
- Estado visible en **Contactos Marketing** («🔔 Avisos activos…»). Para que funcione, la tabla `contactos` debe estar en la publicación `supabase_realtime` y la política RLS debe permitir `SELECT` a los usuarios autenticados que deban recibir el aviso. Si un usuario no tiene permiso de lectura, no se le notifica, pero el resto del panel funciona igual.

## Publicar en GitHub y GitHub Pages

El proyecto es estático (HTML, CSS y JavaScript, sin compilación ni dependencias que instalar). La clave `SUPABASE_ANON_KEY` incluida en `supabaseClient.js` y `panel/supabaseClient.js` es la clave **anon**, pública por diseño; la seguridad depende de las políticas RLS de Supabase. Nunca subas la clave `service_role` ni archivos `.env`.

### Primera subida

```bash
git init -b main
git add .
git commit -m "Initial commit"
git remote add origin https://github.com/<tu-usuario>/<tu-repo>.git
git push -u origin main
```

También puedes crear el repositorio vacío en GitHub y subir el ZIP del proyecto con **Add file → Upload files** (o usar GitHub Desktop).

### Activar GitHub Pages

1. En el repositorio: **Settings → Pages → Build and deployment → Source: GitHub Actions**. El flujo incluido (`.github/workflows/pages.yml`) publica el sitio en cada push a `main`; también puedes ejecutarlo a mano desde **Actions → Publicar en GitHub Pages → Run workflow**.
2. Si prefieres no usar Actions, elige **Deploy from a branch → `main` / `(root)`**; el archivo `.nojekyll` ya está incluido.
3. Direcciones resultantes:
   - Tienda: `https://<tu-usuario>.github.io/<tu-repo>/`
   - Panel: `https://<tu-usuario>.github.io/<tu-repo>/panel/index.html`
4. En **Supabase → Authentication → URL Configuration**, agrega la dirección de GitHub Pages en *Site URL* y *Redirect URLs* (necesario para enlaces de recuperación de contraseña o confirmación por correo).
5. En **Supabase → SQL Editor**, ejecuta los scripts de `panel/database/` que correspondan a tu proyecto (por ejemplo `vendedores-ubicacion.sql`, `inventario-movimientos.sql`, `catalogo-audios.sql`, `cierres-caja-notas.sql`, etc.). Son idempotentes y se pueden volver a ejecutar.

### Comprobación local

```bash
npm test                       # pruebas de la impresora P15
python -m http.server 8080     # abre http://localhost:8080/
```

El panel queda en `http://localhost:8080/panel/index.html`.

