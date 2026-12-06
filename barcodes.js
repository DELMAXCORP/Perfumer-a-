/* Códigos internos ALPHA para las etiquetas P15.
 * Cada botella/unidad física recibe un código único:
 *   A000012345-01  ->  perfume de id 12345, unidad 01
 * El código NO contiene precios: solo identifica la fila y la unidad.
 * El panel busca la fila en Supabase y recalcula precio, ml y stock. */
(() => {
  'use strict';

  const SEPARADOR = '-';

  function baseFromId(id, caracteres = 8) {
    const texto = String(id == null ? '' : id).trim();
    // Los ids del panel son numéricos: se rellenan con ceros para que el código
    // tenga siempre la misma longitud y sea estable entre productos. Si el id
    // fuera más largo, se conserva completo antes que recortarlo y repetirlo.
    if (/^\d+$/.test(texto)) return `A${texto.length > caracteres ? texto : texto.padStart(caracteres, '0')}`;
    const hex = texto.replace(/[^0-9a-f]/gi, '').toUpperCase();
    if (hex.length < caracteres) return '';
    return `A${hex.slice(0, caracteres)}`;
  }

  // Compatible con código de producto y con código de unidad (base-01).
  function codeFromId(id, caracteres = 8) {
    return baseFromId(id, caracteres);
  }

  function codigoUnidad(id, indice) {
    const base = baseFromId(id);
    if (!base) return '';
    const numero = Math.max(1, Math.floor(Number(indice) || 1));
    return `${base}${SEPARADOR}${String(numero).padStart(2, '0')}`;
  }

  function normalizarCodigo(valor) {
    return String(valor || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  }

  function parsearCodigo(valor) {
    const codigo = normalizarCodigo(valor);
    const corte = codigo.indexOf(SEPARADOR);
    const base = corte >= 0 ? codigo.slice(0, corte) : codigo;
    const textoIndice = corte >= 0 ? codigo.slice(corte + 1) : '';
    return { codigo, base, indice: /^\d+$/.test(textoIndice) ? Number(textoIndice) : 1 };
  }

  function encontrarPorCodigo(codigo, productos) {
    const { base } = parsearCodigo(codigo);
    if (!base || !Array.isArray(productos)) return null;
    return productos.find(producto => baseFromId(producto.id) === base) || null;
  }

  window.AlphaCodes = Object.freeze({
    codeFromId, codigoUnidad, normalizarCodigo, parsearCodigo, encontrarPorCodigo
  });
})();
