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

## Estructura publicada y seguridad

Solo se publican los archivos necesarios para la tienda (`index.html`, `app.js`, estilos, módulos compartidos y `assets/`) y el panel (`panel/`). Los scripts SQL, las pruebas y la documentación interna se guardan **fuera de esta carpeta**, para que no se suban por accidente a GitHub Pages.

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
- Mientras ese SQL no se ejecute, el panel mantiene el consecutivo en el `localStorage` del dispositivo (`alpha-codigo-unidad-<id>`) como respaldo, para no dejar de imprimir etiquetas. El aviso indica si el origen fue “centralizado” o “local”.
- En **Vender**, el escáner es la vía principal: se abre automáticamente al entrar a la pestaña y vuelve a abrirse después de agregar cada producto. También puedes pulsar **«Escanear código y vender»** en cualquier momento. Con Chrome Android sobre HTTPS usa la cámara; el panel pide la trasera de forma estricta y muestra un selector de cámara para cambiar de lente si el dispositivo abre la gran angular. Si el navegador no tiene `BarcodeDetector` nativo (Firefox, Safari o iOS), se usa ZXing (`@zxing/browser@0.2.1`, cargado con SRI) sobre el mismo stream de cámara. Hay botón de linterna cuando el dispositivo la soporta. Al abrir la cámara se pide `focusMode: continuous` y, si el equipo lo permite, se puede **tocar la imagen del código** (o pulsar «🎯 Enfocar») para enfocar ese punto con `pointsOfInterest`. Para acelerar la lectura se limita la cámara a 1280×720 / 24 fps y se analiza solo el marco central reducido a 640×360, unas 10 veces por segundo. Es el mismo enfoque que usan html5-qrcode (`fps` + `qrbox`) y ZXing (`decodeFromStream`). Si el navegador no expone `BarcodeDetector`, escribe el código (por ejemplo `A00012345-01`) y pulsa Enter. El sufijo se ignora para buscar el perfume, pero se muestra en el aviso como “unidad 01”. El diálogo **permanece abierto**: muestra los datos y un formulario de venta rápida (tamaño de decant si aplica, cantidad y precio) con botones «Agregar a la venta», «Escanear otro» y «Cerrar y usar el formulario». No se cierra solo. Mientras la cámara está activa, una línea tipo láser recorre la imagen de arriba abajo; al leer un código suena un pitido doble (y un tono grave si el código no se reconoce). El sonido se genera con Web Audio, sin archivos extra. Los datos se toman del inventario vigente, así que al abrir un perfume sellado el nuevo frasco abierto aparece con su propio código y sus ml actualizados. La búsqueda manual por nombre sigue disponible debajo del botón de escáner.
- El código **no contiene precios**: el panel busca la fila en `listaProductos`, recalcula precio, ml y ubicación, y deja listo el perfume para confirmar la cantidad. Vender un producto escaneado sigue usando exactamente la misma validación de stock y la misma inserción en `ventas` que la venta manual.
- Las etiquetas se imprimen solo para perfumes sellados y abiertos, no para envases vacíos. El número de etiquetas se elige en el modal de inventario.
