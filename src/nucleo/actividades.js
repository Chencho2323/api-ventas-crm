/**
 * Actividades de una oportunidad.
 *
 * Cada llamada, reunion, correo, nota o tarea que se registra sobre una
 * oportunidad queda como una fila de `actividad`. La actividad mas reciente
 * puede traer el proximo paso con su fecha: eso es lo que el vendedor tiene
 * que hacer despues y cuando. El proximo paso vigente de una oportunidad es el
 * de su ultima actividad que lo traiga, porque cada actividad nueva reemplaza
 * al anterior.
 *
 * El modulo solo trabaja sobre la base; la capa HTTP se monta despues.
 */

import { TIPOS_ACTIVIDAD } from './esquema.js';
import { ErrorDeNegocio, exigir } from './errores.js';

const FECHA_CORTA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Lee una fecha escrita por quien usa la API y la devuelve en ISO 8601.
 *
 * Se aceptan dos formas: la fecha sola (`2026-12-31`), que se guarda tal cual
 * para no inventarle una hora al vencimiento, y la fecha con hora en ISO 8601.
 * Cualquier otra cosa es un error de negocio, no una fecha silenciosa en NaN.
 */
function normalizarFecha(valor, campo) {
  if (valor === undefined || valor === null || valor === '') {
    return undefined;
  }
  exigir(typeof valor === 'string', `El campo ${campo} debe venir como texto en formato de fecha.`, {
    codigo: 'fecha_invalida',
    estado: 400,
  });

  const texto = valor.trim();

  if (FECHA_CORTA.test(texto)) {
    const [anio, mes, dia] = texto.split('-').map(Number);
    const fecha = new Date(Date.UTC(anio, mes - 1, dia));
    const existe =
      fecha.getUTCFullYear() === anio && fecha.getUTCMonth() === mes - 1 && fecha.getUTCDate() === dia;
    exigir(existe, `La fecha "${texto}" del campo ${campo} no existe en el calendario.`, {
      codigo: 'fecha_invalida',
      estado: 400,
    });
    return texto;
  }

  const fecha = new Date(texto);
  exigir(!Number.isNaN(fecha.getTime()), `El campo ${campo} no es una fecha valida: "${texto}".`, {
    codigo: 'fecha_invalida',
    estado: 400,
  });
  return fecha.toISOString();
}

/** Texto obligatorio, recortado y sin espacios sobrantes. */
function textoObligatorio(valor, campo, codigo) {
  exigir(typeof valor === 'string' && valor.trim() !== '', `El campo ${campo} es obligatorio.`, {
    codigo,
    estado: 400,
  });
  return valor.trim();
}

/** Texto opcional: si no viene o viene vacio, queda en null. */
function textoOpcional(valor, campo) {
  if (valor === undefined || valor === null) {
    return null;
  }
  exigir(typeof valor === 'string', `El campo ${campo} debe venir como texto.`, {
    codigo: 'dato_invalido',
    estado: 400,
  });
  const texto = valor.trim();
  return texto === '' ? null : texto;
}

/** Busca la oportunidad o lanza el error de negocio que corresponde. */
function exigirOportunidad(conexion, oportunidadId) {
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
 * Registra una actividad sobre una oportunidad.
 *
 * Acepta `{ tipo, resumen, proximoPaso, fechaProximoPaso, fecha }`. El tipo y
 * el resumen son obligatorios; el resto es opcional. El proximo paso y su
 * fecha van juntos: uno sin el otro no se puede priorizar ni recordar, asi que
 * se rechaza. Al guardar se renueva `fecha_actualizada` de la oportunidad,
 * porque una actividad es justamente eso: movimiento en el negocio.
 *
 * Una actividad se puede registrar aunque la oportunidad este ganada o
 * perdida; queda como constancia y no mueve la etapa.
 *
 * @returns {object} La actividad guardada, tal como quedo en la base.
 */
export function registrarActividad(conexion, oportunidadId, datos = {}) {
  exigir(datos !== null && typeof datos === 'object' && !Array.isArray(datos), 'Los datos de la actividad deben ser un objeto.', {
    codigo: 'dato_invalido',
    estado: 400,
  });

  const oportunidad = exigirOportunidad(conexion, oportunidadId);

  const tipo = textoObligatorio(datos.tipo, 'tipo', 'tipo_invalido');
  exigir(
    TIPOS_ACTIVIDAD.includes(tipo),
    `El tipo de actividad "${tipo}" no existe. Los validos son: ${TIPOS_ACTIVIDAD.join(', ')}.`,
    { codigo: 'tipo_invalido', estado: 400 },
  );

  const resumen = textoObligatorio(datos.resumen, 'resumen', 'resumen_requerido');
  const proximoPaso = textoOpcional(datos.proximoPaso, 'proximoPaso');
  const fechaProximoPaso = normalizarFecha(datos.fechaProximoPaso, 'fechaProximoPaso');
  const fecha = normalizarFecha(datos.fecha, 'fecha');

  exigir(
    (proximoPaso === null) === (fechaProximoPaso === undefined),
    proximoPaso === null
      ? 'La fecha del proximo paso necesita el texto del proximo paso.'
      : 'El proximo paso necesita una fecha para poder priorizarse.',
    { codigo: 'proximo_paso_incompleto', estado: 400 },
  );

  const actividad = conexion
    .prepare(
      `INSERT INTO actividad (oportunidad_id, tipo, resumen, proximo_paso, fecha_proximo_paso, fecha)
       VALUES (?, ?, ?, ?, ?, COALESCE(?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')))
       RETURNING *`,
    )
    .get(oportunidad.id, tipo, resumen, proximoPaso, fechaProximoPaso ?? null, fecha ?? null);

  conexion
    .prepare("UPDATE oportunidad SET fecha_actualizada = (SELECT fecha FROM actividad WHERE id = ?) WHERE id = ?")
    .run(actividad.id, oportunidad.id);

  return actividad;
}

/**
 * Actividades de una oportunidad, de la mas reciente a la mas vieja.
 *
 * @param {object} [opciones]
 * @param {string} [opciones.tipo] Filtra por tipo de actividad.
 * @param {number} [opciones.limite] Cuantas devolver como maximo.
 */
export function listarActividades(conexion, oportunidadId, { tipo, limite } = {}) {
  exigirOportunidad(conexion, oportunidadId);

  const condiciones = ['oportunidad_id = ?'];
  const valores = [oportunidadId];

  if (tipo !== undefined) {
    exigir(
      TIPOS_ACTIVIDAD.includes(tipo),
      `El tipo de actividad "${tipo}" no existe. Los validos son: ${TIPOS_ACTIVIDAD.join(', ')}.`,
      { codigo: 'tipo_invalido', estado: 400 },
    );
    condiciones.push('tipo = ?');
    valores.push(tipo);
  }

  let sql = `SELECT * FROM actividad WHERE ${condiciones.join(' AND ')} ORDER BY fecha DESC, id DESC`;

  if (limite !== undefined) {
    exigir(Number.isInteger(limite) && limite > 0, 'El limite debe ser un entero mayor que cero.', {
      codigo: 'limite_invalido',
      estado: 400,
    });
    sql += ' LIMIT ?';
    valores.push(limite);
  }

  return conexion.prepare(sql).all(...valores);
}

/** Ultima actividad registrada en una oportunidad, o undefined si no hay. */
export function ultimaActividad(conexion, oportunidadId) {
  exigirOportunidad(conexion, oportunidadId);
  return conexion
    .prepare('SELECT * FROM actividad WHERE oportunidad_id = ? ORDER BY fecha DESC, id DESC LIMIT 1')
    .get(oportunidadId);
}

/**
 * Proximo paso vigente de una oportunidad.
 *
 * Es el de su ultima actividad que traiga uno. Se devuelve con su fecha y con
 * `vencido`, que compara contra `ahora` (por defecto, el momento de la
 * consulta) para que quien consume no tenga que repetir la comparacion.
 *
 * @param {object} [opciones]
 * @param {string|Date} [opciones.ahora] Momento de referencia.
 * @returns {object|undefined}
 */
export function proximoPaso(conexion, oportunidadId, { ahora = new Date() } = {}) {
  exigirOportunidad(conexion, oportunidadId);

  const actividad = conexion
    .prepare(
      `SELECT id, tipo, resumen, proximo_paso, fecha_proximo_paso, fecha
         FROM actividad
        WHERE oportunidad_id = ? AND proximo_paso IS NOT NULL
        ORDER BY fecha DESC, id DESC
        LIMIT 1`,
    )
    .get(oportunidadId);

  if (!actividad) {
    return undefined;
  }

  const referencia = ahora instanceof Date ? ahora : new Date(ahora);
  exigir(!Number.isNaN(referencia.getTime()), 'El momento de referencia no es una fecha valida.', {
    codigo: 'fecha_invalida',
    estado: 400,
  });

  return {
    actividadId: actividad.id,
    proximoPaso: actividad.proximo_paso,
    fechaProximoPaso: actividad.fecha_proximo_paso,
    // Una fecha sin hora vence al final de ese dia, no a su medianoche.
    vencido: new Date(finDelDia(actividad.fecha_proximo_paso)) < referencia,
  };
}

/** Sube una fecha sin hora hasta el ultimo instante del dia. */
function finDelDia(fecha) {
  return FECHA_CORTA.test(fecha) ? `${fecha}T23:59:59.999Z` : fecha;
}

/**
 * Agenda de proximos pasos pendientes.
 *
 * Devuelve las actividades con proximo paso cuya fecha cae dentro del rango
 * pedido, de la mas urgente a la mas lejana. Sirve para armar el dia del
 * vendedor sin recorrer oportunidad por oportunidad.
 *
 * @param {object} [opciones]
 * @param {string} [opciones.desde] Fecha minima, inclusive.
 * @param {string} [opciones.hasta] Fecha maxima, inclusive.
 */
export function agenda(conexion, { desde, hasta } = {}) {
  const condiciones = ['a.proximo_paso IS NOT NULL', 'a.fecha_proximo_paso IS NOT NULL'];
  const valores = [];

  const inicio = normalizarFecha(desde, 'desde');
  if (inicio !== undefined) {
    condiciones.push('a.fecha_proximo_paso >= ?');
    valores.push(inicio);
  }

  const fin = normalizarFecha(hasta, 'hasta');
  if (fin !== undefined) {
    condiciones.push('a.fecha_proximo_paso <= ?');
    valores.push(FECHA_CORTA.test(fin) ? `${fin}T23:59:59.999Z` : fin);
  }

  return conexion
    .prepare(
      `SELECT a.id AS actividadId,
              a.oportunidad_id AS oportunidadId,
              o.titulo AS oportunidad,
              a.tipo,
              a.proximo_paso AS proximoPaso,
              a.fecha_proximo_paso AS fechaProximoPaso
         FROM actividad a
         JOIN oportunidad o ON o.id = a.oportunidad_id
        WHERE ${condiciones.join(' AND ')}
        ORDER BY a.fecha_proximo_paso ASC, a.id ASC`,
    )
    .all(...valores);
}
