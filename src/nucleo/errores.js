/**
 * Errores de negocio.
 *
 * Un error de negocio es una respuesta esperada del dominio (por ejemplo,
 * "la oportunidad no existe"), no una falla del programa. Lleva un codigo
 * estable para que la capa HTTP lo traduzca a un estado sin adivinar por el
 * texto del mensaje.
 */

export class ErrorDeNegocio extends Error {
  /**
   * @param {string} mensaje Texto para la persona que usa la API.
   * @param {object} [opciones]
   * @param {string} [opciones.codigo] Identificador estable del caso.
   * @param {number} [opciones.estado] Codigo HTTP sugerido.
   */
  constructor(mensaje, { codigo = 'error_de_negocio', estado = 400 } = {}) {
    super(mensaje);
    this.name = 'ErrorDeNegocio';
    this.codigo = codigo;
    this.estado = estado;
  }

  /** Representacion publica: nunca lleva el stack ni detalles internos. */
  aJson() {
    return { error: this.codigo, mensaje: this.message };
  }
}

/** Lanza un error de negocio si la condicion no se cumple. */
export function exigir(condicion, mensaje, opciones) {
  if (!condicion) {
    throw new ErrorDeNegocio(mensaje, opciones);
  }
}
