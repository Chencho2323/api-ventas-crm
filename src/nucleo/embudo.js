/**
 * Embudo comercial.
 *
 * Define que cambios de etapa son validos y los aplica sobre la base. Una
 * oportunidad avanza de una etapa a la siguiente, puede retroceder una etapa
 * si el cliente reabre la conversacion y puede perderse desde cualquier etapa
 * abierta. Ganada y perdida son finales: no se mueven.
 */

import { ETAPAS } from './esquema.js';
import { ErrorDeNegocio, exigir } from './errores.js';

/** Etapas a las que se puede pasar desde cada una. */
export const TRANSICIONES = Object.freeze({
  prospecto: ['calificado', 'perdida'],
  calificado: ['propuesta', 'prospecto', 'perdida'],
  propuesta: ['negociacion', 'calificado', 'perdida'],
  negociacion: ['ganada', 'propuesta', 'perdida'],
  ganada: [],
  perdida: [],
});

/** Probabilidad de cierre que se asigna al entrar en cada etapa. */
export const PROBABILIDAD_POR_ETAPA = Object.freeze({
  prospecto: 0.1,
  calificado: 0.25,
  propuesta: 0.5,
  negociacion: 0.75,
  ganada: 1,
  perdida: 0,
});

/** Etapas finales: una oportunidad en ellas ya no cambia. */
export function esEtapaFinal(etapa) {
  return etapa === 'ganada' || etapa === 'perdida';
}

/** Etapas a las que puede pasar una oportunidad que esta en `etapa`. */
export function transicionesDesde(etapa) {
  exigir(ETAPAS.includes(etapa), `La etapa "${etapa}" no existe.`, {
    codigo: 'etapa_invalida',
    estado: 400,
  });
  return [...TRANSICIONES[etapa]];
}

/** Indica si el paso de `origen` a `destino` esta permitido. */
export function puedeTransicionar(origen, destino) {
  return ETAPAS.includes(origen) && (TRANSICIONES[origen] ?? []).includes(destino);
}

/**
 * Mueve una oportunidad a otra etapa.
 *
 * Ajusta la probabilidad a la de la etapa nueva y renueva la fecha de
 * actualizacion. Devuelve la oportunidad ya actualizada.
 */
export function cambiarEtapa(conexion, oportunidadId, destino) {
  exigir(ETAPAS.includes(destino), `La etapa "${destino}" no existe.`, {
    codigo: 'etapa_invalida',
    estado: 400,
  });

  const actual = conexion.prepare('SELECT * FROM oportunidad WHERE id = ?').get(oportunidadId);
  if (!actual) {
    throw new ErrorDeNegocio(`La oportunidad ${oportunidadId} no existe.`, {
      codigo: 'oportunidad_no_encontrada',
      estado: 404,
    });
  }

  exigir(
    puedeTransicionar(actual.etapa, destino),
    esEtapaFinal(actual.etapa)
      ? `La oportunidad ya esta ${actual.etapa} y no admite mas cambios.`
      : `No se puede pasar de ${actual.etapa} a ${destino}.`,
    { codigo: 'transicion_no_permitida', estado: 409 },
  );

  return conexion
    .prepare(
      `UPDATE oportunidad
          SET etapa = ?,
              probabilidad = ?,
              fecha_actualizada = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE id = ?
        RETURNING *`,
    )
    .get(destino, PROBABILIDAD_POR_ETAPA[destino], oportunidadId);
}

/** Valor esperado de una oportunidad: valor por probabilidad de cierre. */
export function valorEsperado(oportunidad) {
  return Math.round(oportunidad.valor * oportunidad.probabilidad * 100) / 100;
}
