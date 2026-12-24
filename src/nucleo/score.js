/**
 * Score automatico de prioridad.
 *
 * El vendedor no puede mirar cien oportunidades por manana: necesita un orden.
 * El score resume en un numero de 0 a 100 tres cosas que se pueden medir sin
 * preguntarle nada a nadie:
 *
 * - valor: cuanto vale el negocio, medido por su valor esperado (valor por
 *   probabilidad de cierre) contra el mayor del portafolio. Un negocio grande
 *   pesa mas que uno pequeno.
 * - antiguedad: cuanto tiempo lleva la oportunidad abierta. Lo que lleva meses
 *   en el embudo sin resolverse acumula presion; lo que se abrio ayer todavia
 *   no la tiene.
 * - interaccion: cuanto movimiento hay alrededor. Cuenta la ultima actividad
 *   (una llamada de ayer vale mas que un silencio de un mes) y el proximo paso
 *   (vencido resta, agendado suma, sin agendar queda a medias).
 *
 * Los pesos y los topes se declaran arriba y se pueden leer: un score que no
 * se explica no sirve para decidir.
 *
 * Ojo con una decision de diseno: el score mide **prioridad de atencion**, no
 * probabilidad de cierre. Una oportunidad estancada sube por antiguedad y baja
 * por interaccion. Las dos cosas juntas dicen "esto lleva tiempo quieto y toca
 * moverlo", que es justamente lo que el vendedor necesita ver.
 */

import { esEtapaFinal, valorEsperado } from './embudo.js';
import { proximoPaso, ultimaActividad } from './actividades.js';
import { ErrorDeNegocio, exigir } from './errores.js';

/** Peso de cada componente sobre el total. Suman 100. */
export const PESOS = Object.freeze({ valor: 45, antiguedad: 20, interaccion: 35 });

/** Dias abiertos a partir de los cuales la antiguedad ya puntua el maximo. */
export const DIAS_ANTIGUEDAD_TOPE = 90;

/** Dias sin actividad a partir de los cuales el impulso ya es cero. */
export const DIAS_SIN_ACTIVIDAD_TOPE = 30;

/** Lo que aporta el proximo paso al componente de interaccion. */
export const APORTE_PROXIMO_PASO = Object.freeze({
  agendado: 1,
  sinAgendar: 0.5,
  vencido: 0,
});

/** Reparte el componente de interaccion entre impulso y proximo paso. */
const PESO_IMPULSO = 0.6;
const PESO_PROXIMO_PASO = 0.4;

const MS_POR_DIA = 24 * 60 * 60 * 1000;

/** Convierte a fecha o lanza el error de negocio que corresponde. */
function aFecha(valor, campo) {
  const fecha = valor instanceof Date ? valor : new Date(valor);
  exigir(!Number.isNaN(fecha.getTime()), `El campo ${campo} no es una fecha valida: "${valor}".`, {
    codigo: 'fecha_invalida',
    estado: 400,
  });
  return fecha;
}

/** Dias completos y fraccion entre dos fechas. Nunca negativo. */
function diasEntre(desde, hasta) {
  return Math.max(0, (hasta.getTime() - desde.getTime()) / MS_POR_DIA);
}

/** Recorta a [0, 1] y redondea a dos decimales. */
function acotar(valor) {
  return Math.round(Math.min(Math.max(valor, 0), 1) * 100) / 100;
}

/**
 * Escalas del componente de valor: el valor esperado mas alto y el valor mas
 * alto del conjunto.
 *
 * Hacen falta las dos porque la probabilidad de una oportunidad puede estar en
 * cero: la columna nace en cero y solo la mueve el paso por el embudo. Si el
 * portafolio entero esta en cero, escalar por el valor esperado dejaria a todas
 * las oportunidades con el mismo componente y el score no ordenaria nada. En
 * ese caso se escala por el valor bruto, que al menos mide el tamano del negocio.
 */
function escalasDeValor(oportunidades) {
  return oportunidades.reduce(
    (escalas, oportunidad) => ({
      esperado: Math.max(escalas.esperado, valorEsperado(oportunidad)),
      bruto: Math.max(escalas.bruto, oportunidad.valor),
    }),
    { esperado: 0, bruto: 0 },
  );
}

/**
 * Puntua una oportunidad ya leida de la base.
 *
 * Se separa de `scoreOportunidad` para poder puntuar un lote entero sin volver
 * a consultar el maximo del portafolio en cada fila.
 */
function puntuar(oportunidad, contexto) {
  const { conexion, ahora, escala } = contexto;

  const esperado = valorEsperado(oportunidad);
  const componenteValor =
    escala.esperado > 0
      ? acotar(esperado / escala.esperado)
      : escala.bruto > 0
        ? acotar(oportunidad.valor / escala.bruto)
        : 0;

  const diasAbierta = diasEntre(aFecha(oportunidad.fecha_creacion, 'fecha_creacion'), ahora);
  const componenteAntiguedad = acotar(diasAbierta / DIAS_ANTIGUEDAD_TOPE);

  const actividad = ultimaActividad(conexion, oportunidad.id);
  const diasSinActividad = actividad
    ? diasEntre(aFecha(actividad.fecha, 'fecha'), ahora)
    : diasAbierta;
  const impulso = actividad ? acotar(1 - diasSinActividad / DIAS_SIN_ACTIVIDAD_TOPE) : 0;

  const paso = proximoPaso(conexion, oportunidad.id, { ahora });
  const aportePaso = !paso
    ? APORTE_PROXIMO_PASO.sinAgendar
    : paso.vencido
      ? APORTE_PROXIMO_PASO.vencido
      : APORTE_PROXIMO_PASO.agendado;
  const componenteInteraccion = acotar(PESO_IMPULSO * impulso + PESO_PROXIMO_PASO * aportePaso);

  const desglose = {
    valor: Math.round(componenteValor * PESOS.valor * 100) / 100,
    antiguedad: Math.round(componenteAntiguedad * PESOS.antiguedad * 100) / 100,
    interaccion: Math.round(componenteInteraccion * PESOS.interaccion * 100) / 100,
  };

  return {
    oportunidadId: oportunidad.id,
    titulo: oportunidad.titulo,
    etapa: oportunidad.etapa,
    valor: oportunidad.valor,
    valorEsperado: esperado,
    puntaje: Math.round(desglose.valor + desglose.antiguedad + desglose.interaccion),
    desglose,
    detalle: {
      diasAbierta: Math.floor(diasAbierta),
      diasSinActividad: Math.floor(diasSinActividad),
      proximoPaso: paso ? paso.proximoPaso : null,
      fechaProximoPaso: paso ? paso.fechaProximoPaso : null,
      vencido: paso ? paso.vencido : false,
    },
  };
}

/** Lee una oportunidad de la base o lanza el 404 de negocio. */
function leerOportunidad(conexion, oportunidadId) {
  const oportunidad = conexion.prepare('SELECT * FROM oportunidad WHERE id = ?').get(oportunidadId);
  if (!oportunidad) {
    throw new ErrorDeNegocio(`La oportunidad ${oportunidadId} no existe.`, {
      codigo: 'oportunidad_no_encontrada',
      estado: 404,
    });
  }
  return oportunidad;
}

/**
 * Score de una oportunidad, con su desglose.
 *
 * La escala del componente de valor sale de todo el portafolio abierto, no de
 * la oportunidad sola: asi dos scores se pueden comparar entre si.
 *
 * @param {object} [opciones]
 * @param {string|Date} [opciones.ahora] Momento de referencia.
 */
export function scoreOportunidad(conexion, oportunidadId, { ahora = new Date() } = {}) {
  const referencia = aFecha(ahora, 'ahora');
  const oportunidad = leerOportunidad(conexion, oportunidadId);
  const abiertas = conexion
    .prepare("SELECT * FROM oportunidad WHERE etapa NOT IN ('ganada', 'perdida')")
    .all();

  const escala = escalasDeValor([...abiertas, oportunidad]);
  return puntuar(oportunidad, { conexion, ahora: referencia, escala });
}

/**
 * Oportunidades ordenadas por score, de mayor a menor.
 *
 * Las etapas finales quedan fuera por defecto: una oportunidad ganada o
 * perdida ya no pide atencion. El desempate es por valor esperado y despues por
 * id, para que el orden sea estable entre dos consultas iguales.
 *
 * @param {object} [opciones]
 * @param {string|Date} [opciones.ahora] Momento de referencia.
 * @param {number} [opciones.limite] Cuantas devolver como maximo.
 * @param {boolean} [opciones.incluirCerradas] Incluir ganadas y perdidas.
 */
export function priorizar(conexion, { ahora = new Date(), limite, incluirCerradas = false } = {}) {
  const referencia = aFecha(ahora, 'ahora');

  const oportunidades = conexion.prepare('SELECT * FROM oportunidad').all();
  const enJuego = incluirCerradas
    ? oportunidades
    : oportunidades.filter((oportunidad) => !esEtapaFinal(oportunidad.etapa));

  const contexto = { conexion, ahora: referencia, escala: escalasDeValor(oportunidades) };
  const puntuadas = enJuego
    .map((oportunidad) => puntuar(oportunidad, contexto))
    .sort(
      (a, b) =>
        b.puntaje - a.puntaje || b.valorEsperado - a.valorEsperado || a.oportunidadId - b.oportunidadId,
    );

  if (limite !== undefined) {
    exigir(Number.isInteger(limite) && limite > 0, 'El limite debe ser un entero mayor que cero.', {
      codigo: 'limite_invalido',
      estado: 400,
    });
    return puntuadas.slice(0, limite);
  }

  return puntuadas;
}
