/**
 * Empresas, contactos y oportunidades.
 *
 * Las tres entidades comparten la misma forma de trabajo: leer lo que llega,
 * revisar que este completo, insertar o actualizar, y devolver la fila tal como
 * quedo. Se agrupan aqui para que las reglas de cada una se lean en un solo
 * archivo en vez de repartirse entre la capa HTTP y la base.
 *
 * Regla de negocio que atraviesa todo: una oportunidad pertenece a una empresa
 * y, si trae contacto, ese contacto tiene que ser de la misma empresa. Un
 * contacto de otra empresa en la oportunidad es un dato cruzado y se rechaza.
 */

import { ETAPAS } from './esquema.js';
import { ErrorDeNegocio, exigir } from './errores.js';
import { PROBABILIDAD_POR_ETAPA } from './embudo.js';
import {
  exigirObjeto,
  identificador,
  numeroNoNegativo,
  textoObligatorio,
  textoOpcional,
} from './validacion.js';

/* ------------------------------------------------------------------ empresa */

/** Crea una empresa. Acepta `{ nombre, nit, sector, ciudad }`. */
export function crearEmpresa(conexion, datos = {}) {
  exigirObjeto(datos, 'la empresa');

  const nombre = textoObligatorio(datos.nombre, 'nombre', 'nombre_requerido');
  const nit = textoOpcional(datos.nit, 'nit');
  const sector = textoOpcional(datos.sector, 'sector');
  const ciudad = textoOpcional(datos.ciudad, 'ciudad');

  if (nit !== null) {
    exigirNitLibre(conexion, nit, null);
  }

  return conexion
    .prepare(
      `INSERT INTO empresa (nombre, nit, sector, ciudad)
       VALUES (?, ?, ?, ?)
       RETURNING *`,
    )
    .get(nombre, nit, sector, ciudad);
}

/** El NIT es unico: dos empresas con el mismo NIT son la misma empresa. */
function exigirNitLibre(conexion, nit, exceptoId) {
  const existente = conexion
    .prepare('SELECT id FROM empresa WHERE nit = ? AND (? IS NULL OR id <> ?)')
    .get(nit, exceptoId, exceptoId);
  exigir(!existente, `Ya hay una empresa registrada con el NIT ${nit}.`, {
    codigo: 'nit_duplicado',
    estado: 409,
  });
}

/** Lee una empresa o lanza el 404 de negocio. */
export function leerEmpresa(conexion, empresaId) {
  const id = identificador(empresaId, 'id');
  const empresa = conexion.prepare('SELECT * FROM empresa WHERE id = ?').get(id);
  if (!empresa) {
    throw new ErrorDeNegocio(`La empresa ${id} no existe.`, {
      codigo: 'empresa_no_encontrada',
      estado: 404,
    });
  }
  return empresa;
}

/** Empresas registradas, de la mas reciente a la mas antigua. */
export function listarEmpresas(conexion, { limite } = {}) {
  const sql = 'SELECT * FROM empresa ORDER BY id DESC';
  if (limite === undefined) {
    return conexion.prepare(sql).all();
  }
  return conexion.prepare(`${sql} LIMIT ?`).all(limite);
}

/** Actualiza los campos que vengan de una empresa. */
export function actualizarEmpresa(conexion, empresaId, datos = {}) {
  exigirObjeto(datos, 'la empresa');
  const actual = leerEmpresa(conexion, empresaId);

  const nombre =
    datos.nombre === undefined ? actual.nombre : textoObligatorio(datos.nombre, 'nombre', 'nombre_requerido');
  const nit = datos.nit === undefined ? actual.nit : textoOpcional(datos.nit, 'nit');
  const sector = datos.sector === undefined ? actual.sector : textoOpcional(datos.sector, 'sector');
  const ciudad = datos.ciudad === undefined ? actual.ciudad : textoOpcional(datos.ciudad, 'ciudad');

  if (nit !== null && nit !== actual.nit) {
    exigirNitLibre(conexion, nit, actual.id);
  }

  return conexion
    .prepare(
      `UPDATE empresa SET nombre = ?, nit = ?, sector = ?, ciudad = ?
        WHERE id = ?
        RETURNING *`,
    )
    .get(nombre, nit, sector, ciudad, actual.id);
}

/** Borra una empresa. Sus contactos y oportunidades se van con ella. */
export function borrarEmpresa(conexion, empresaId) {
  const actual = leerEmpresa(conexion, empresaId);
  conexion.prepare('DELETE FROM empresa WHERE id = ?').run(actual.id);
  return { borrado: true, id: actual.id };
}

/* ----------------------------------------------------------------- contacto */

/** Crea un contacto dentro de una empresa. */
export function crearContacto(conexion, empresaId, datos = {}) {
  exigirObjeto(datos, 'el contacto');
  const empresa = leerEmpresa(conexion, empresaId);

  const nombre = textoObligatorio(datos.nombre, 'nombre', 'nombre_requerido');
  const cargo = textoOpcional(datos.cargo, 'cargo');
  const correo = textoOpcional(datos.correo, 'correo');
  const telefono = textoOpcional(datos.telefono, 'telefono');

  if (correo !== null) {
    exigir(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo), `El correo "${correo}" no tiene forma valida.`, {
      codigo: 'correo_invalido',
      estado: 400,
    });
  }

  return conexion
    .prepare(
      `INSERT INTO contacto (empresa_id, nombre, cargo, correo, telefono)
       VALUES (?, ?, ?, ?, ?)
       RETURNING *`,
    )
    .get(empresa.id, nombre, cargo, correo, telefono);
}

/** Lee un contacto o lanza el 404 de negocio. */
export function leerContacto(conexion, contactoId) {
  const id = identificador(contactoId, 'id');
  const contacto = conexion.prepare('SELECT * FROM contacto WHERE id = ?').get(id);
  if (!contacto) {
    throw new ErrorDeNegocio(`El contacto ${id} no existe.`, {
      codigo: 'contacto_no_encontrado',
      estado: 404,
    });
  }
  return contacto;
}

/** Contactos de una empresa, del mas reciente al mas antiguo. */
export function listarContactos(conexion, empresaId) {
  const empresa = leerEmpresa(conexion, empresaId);
  return conexion
    .prepare('SELECT * FROM contacto WHERE empresa_id = ? ORDER BY id DESC')
    .all(empresa.id);
}

/* -------------------------------------------------------------- oportunidad */

/** Lee una oportunidad o lanza el 404 de negocio. */
export function leerOportunidad(conexion, oportunidadId) {
  const id = identificador(oportunidadId, 'id');
  const oportunidad = conexion.prepare('SELECT * FROM oportunidad WHERE id = ?').get(id);
  if (!oportunidad) {
    throw new ErrorDeNegocio(`La oportunidad ${id} no existe.`, {
      codigo: 'oportunidad_no_encontrada',
      estado: 404,
    });
  }
  return oportunidad;
}

/** La etapa tiene que ser una de las del embudo. */
function exigirEtapa(etapa) {
  exigir(ETAPAS.includes(etapa), `La etapa "${etapa}" no existe. Los validos son: ${ETAPAS.join(', ')}.`, {
    codigo: 'etapa_invalida',
    estado: 400,
  });
  return etapa;
}

/**
 * El contacto, si viene, tiene que existir y ser de la misma empresa que la
 * oportunidad. Se revisa aqui y no solo con la llave foranea porque la base
 * acepta cualquier contacto valido, aunque sea de otra empresa.
 */
function exigirContactoDeEmpresa(conexion, contactoId, empresaId) {
  if (contactoId === null) {
    return null;
  }
  const contacto = leerContacto(conexion, contactoId);
  exigir(
    contacto.empresa_id === empresaId,
    `El contacto ${contacto.id} no pertenece a la empresa ${empresaId}.`,
    { codigo: 'contacto_de_otra_empresa', estado: 409 },
  );
  return contacto.id;
}

/**
 * Crea una oportunidad.
 *
 * Acepta `{ empresaId, contactoId, titulo, valor, etapa, probabilidad,
 * cierreEstimado }`. La etapa nace en prospecto si no se indica, y la
 * probabilidad la pone el paso por el embudo, no el cliente de la API: dejar
 * que llegue por el cuerpo permitiria declarar un 90% de cierre en prospecto.
 */
export function crearOportunidad(conexion, datos = {}) {
  exigirObjeto(datos, 'la oportunidad');

  const empresa = leerEmpresa(conexion, datos.empresaId ?? datos.empresa_id);
  const titulo = textoObligatorio(datos.titulo, 'titulo', 'titulo_requerido');
  const valor = numeroNoNegativo(datos.valor, 'valor');
  const etapa = datos.etapa === undefined ? 'prospecto' : exigirEtapa(datos.etapa);
  const contactoId = exigirContactoDeEmpresa(
    conexion,
    datos.contactoId === undefined ? null : datos.contactoId,
    empresa.id,
  );
  const cierreEstimado = textoOpcional(datos.cierreEstimado, 'cierreEstimado');

  return conexion
    .prepare(
      `INSERT INTO oportunidad (empresa_id, contacto_id, titulo, valor, etapa, probabilidad, cierre_estimado)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       RETURNING *`,
    )
    .get(empresa.id, contactoId, titulo, valor, etapa, PROBABILIDAD_POR_ETAPA[etapa], cierreEstimado);
}

/**
 * Oportunidades, con filtros.
 *
 * @param {object} [opciones]
 * @param {string} [opciones.etapa] Solo las de esa etapa.
 * @param {number} [opciones.empresaId] Solo las de esa empresa.
 * @param {boolean} [opciones.incluirCerradas] Incluir ganadas y perdidas.
 */
export function listarOportunidades(conexion, { etapa, empresaId, incluirCerradas = true, limite } = {}) {
  const condiciones = [];
  const valores = [];

  if (etapa !== undefined) {
    condiciones.push('etapa = ?');
    valores.push(exigirEtapa(etapa));
  }
  if (empresaId !== undefined) {
    condiciones.push('empresa_id = ?');
    valores.push(leerEmpresa(conexion, empresaId).id);
  }
  if (!incluirCerradas) {
    condiciones.push("etapa NOT IN ('ganada', 'perdida')");
  }

  const donde = condiciones.length > 0 ? ` WHERE ${condiciones.join(' AND ')}` : '';
  let sql = `SELECT * FROM oportunidad${donde} ORDER BY id DESC`;
  if (limite !== undefined) {
    sql += ' LIMIT ?';
    valores.push(limite);
  }
  return conexion.prepare(sql).all(...valores);
}

/** Actualiza los campos que vengan de una oportunidad. La etapa no se toca aqui. */
export function actualizarOportunidad(conexion, oportunidadId, datos = {}) {
  exigirObjeto(datos, 'la oportunidad');
  const actual = leerOportunidad(conexion, oportunidadId);

  exigir(
    datos.etapa === undefined,
    'La etapa se cambia por su propio endpoint, no en la actualizacion de la oportunidad.',
    { codigo: 'etapa_fuera_de_lugar', estado: 400 },
  );

  const titulo =
    datos.titulo === undefined ? actual.titulo : textoObligatorio(datos.titulo, 'titulo', 'titulo_requerido');
  const valor = datos.valor === undefined ? actual.valor : numeroNoNegativo(datos.valor, 'valor');
  const cierreEstimado =
    datos.cierreEstimado === undefined
      ? actual.cierre_estimado
      : textoOpcional(datos.cierreEstimado, 'cierreEstimado');

  let contactoId = actual.contacto_id;
  if (datos.contactoId !== undefined) {
    contactoId = exigirContactoDeEmpresa(conexion, datos.contactoId, actual.empresa_id);
  }

  return conexion
    .prepare(
      `UPDATE oportunidad
          SET titulo = ?, valor = ?, cierre_estimado = ?, contacto_id = ?,
              fecha_actualizada = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE id = ?
        RETURNING *`,
    )
    .get(titulo, valor, cierreEstimado, contactoId, actual.id);
}
