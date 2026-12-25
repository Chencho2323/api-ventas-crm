/**
 * Validacion de los datos que entran por la API.
 *
 * Todo lo que llega de afuera se revisa antes de tocar la base: un texto
 * obligatorio vacio, un numero que llega como texto o una fecha que no existe
 * en el calendario son errores de negocio con un mensaje que se puede leer, no
 * filas raras guardadas en silencio.
 *
 * Los ayudantes lanzan `ErrorDeNegocio` para que la capa HTTP los traduzca a su
 * estado sin mirar el texto del mensaje.
 */

import { ErrorDeNegocio, exigir } from './errores.js';

/** Fecha sin hora, en el formato que acepta la API. */
export const FECHA_CORTA = /^\d{4}-\d{2}-\d{2}$/;

/** Exige que los datos de entrada sean un objeto plano. */
export function exigirObjeto(datos, entidad) {
  exigir(
    datos !== null && typeof datos === 'object' && !Array.isArray(datos),
    `Los datos de ${entidad} deben venir como un objeto.`,
    { codigo: 'dato_invalido', estado: 400 },
  );
  return datos;
}

/** Texto obligatorio, recortado y sin espacios sobrantes. */
export function textoObligatorio(valor, campo, codigo = 'dato_invalido') {
  exigir(typeof valor === 'string' && valor.trim() !== '', `El campo ${campo} es obligatorio.`, {
    codigo,
    estado: 400,
  });
  return valor.trim();
}

/** Texto opcional: si no viene o viene vacio, queda en null. */
export function textoOpcional(valor, campo) {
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

/** Numero mayor o igual que cero, con un valor por defecto si no viene. */
export function numeroNoNegativo(valor, campo, { defecto = 0 } = {}) {
  if (valor === undefined || valor === null || valor === '') {
    return defecto;
  }
  exigir(typeof valor === 'number' && Number.isFinite(valor), `El campo ${campo} debe venir como numero.`, {
    codigo: 'dato_invalido',
    estado: 400,
  });
  exigir(valor >= 0, `El campo ${campo} no puede ser negativo.`, {
    codigo: 'dato_invalido',
    estado: 400,
  });
  return valor;
}

/** Identificador entero mayor que cero. */
export function identificador(valor, campo) {
  const numero = typeof valor === 'string' && valor.trim() !== '' ? Number(valor) : valor;
  exigir(
    typeof numero === 'number' && Number.isInteger(numero) && numero > 0,
    `El campo ${campo} debe ser un identificador entero mayor que cero.`,
    { codigo: 'identificador_invalido', estado: 400 },
  );
  return numero;
}

/**
 * Lee una fecha escrita por quien usa la API y la devuelve en ISO 8601.
 *
 * Se aceptan dos formas: la fecha sola (`2026-12-31`), que se guarda tal cual
 * para no inventarle una hora al vencimiento, y la fecha con hora en ISO 8601.
 * Cualquier otra cosa es un error de negocio, no una fecha silenciosa en NaN.
 */
export function normalizarFecha(valor, campo) {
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

/**
 * Entero positivo que llega por la cadena de consulta.
 *
 * La URL solo trae texto, asi que el limite llega como "25". Se convierte aqui
 * y se rechaza lo que no sea un entero positivo, en vez de pasarlo a SQL como
 * un valor que podria no significar nada.
 */
export function enteroDeConsulta(valor, campo) {
  if (valor === undefined || valor === null || valor === '') {
    return undefined;
  }
  const numero = Number(valor);
  exigir(Number.isInteger(numero) && numero > 0, `El parametro ${campo} debe ser un entero mayor que cero.`, {
    codigo: 'parametro_invalido',
    estado: 400,
  });
  return numero;
}

/** Booleano que llega por la cadena de consulta ("true", "1", "false", "0"). */
export function booleanoDeConsulta(valor, campo) {
  if (valor === undefined || valor === null || valor === '') {
    return undefined;
  }
  const texto = String(valor).trim().toLowerCase();
  exigir(['true', '1', 'false', '0'].includes(texto), `El parametro ${campo} debe ser true o false.`, {
    codigo: 'parametro_invalido',
    estado: 400,
  });
  return texto === 'true' || texto === '1';
}

export { ErrorDeNegocio };
