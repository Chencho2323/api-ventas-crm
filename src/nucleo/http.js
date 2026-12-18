/**
 * Servidor HTTP minimo, sin dependencias.
 *
 * Registra rutas por metodo y ruta exacta, lee el cuerpo JSON cuando lo hay y
 * traduce los errores de negocio a respuestas JSON. Es la base sobre la que se
 * montan los endpoints del CRM.
 */

import { createServer } from 'node:http';
import { ErrorDeNegocio } from './errores.js';

const LIMITE_CUERPO = 1024 * 1024;

/** Respuesta JSON con el estado indicado. */
export function responderJson(res, estado, datos) {
  const cuerpo = JSON.stringify(datos);
  res.writeHead(estado, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(cuerpo),
  });
  res.end(cuerpo);
}

/**
 * Consume y descarta el cuerpo de la peticion.
 *
 * Sin esto, responder antes de leer deja bytes en el socket y el cliente ve
 * que la conexion se cerro a media escritura, aunque la respuesta ya viajo.
 */
async function drenar(req) {
  try {
    for await (const trozo of req) {
      void trozo;
    }
  } catch {
    req.destroy();
  }
}

/** Lee el cuerpo de la peticion como JSON. Devuelve undefined si viene vacio. */
async function leerCuerpo(req) {
  const trozos = [];
  let tamano = 0;

  for await (const trozo of req) {
    tamano += trozo.length;
    if (tamano > LIMITE_CUERPO) {
      throw new ErrorDeNegocio('El cuerpo de la peticion es demasiado grande.', {
        codigo: 'cuerpo_demasiado_grande',
        estado: 413,
      });
    }
    trozos.push(trozo);
  }

  const texto = Buffer.concat(trozos).toString('utf8').trim();
  if (texto === '') {
    return undefined;
  }

  try {
    return JSON.parse(texto);
  } catch {
    throw new ErrorDeNegocio('El cuerpo no es JSON valido.', {
      codigo: 'json_invalido',
      estado: 400,
    });
  }
}

/**
 * Crea una aplicacion HTTP.
 *
 * @param {object} [opciones]
 * @param {(contexto: object) => void} [opciones.alMontar] Recibe la app para
 *   registrar rutas antes de que se empiece a escuchar.
 */
export function crearAplicacion({ alMontar } = {}) {
  /** @type {Map<string, (contexto: object) => Promise<object|undefined>>} */
  const rutas = new Map();

  /**
   * Registra una ruta.
   *
   * @param {string} metodo Verbo HTTP en mayusculas.
   * @param {string} ruta Ruta exacta, por ejemplo "/oportunidades".
   * @param {(contexto: object) => Promise<object|undefined>} manejador
   *   Devuelve el objeto a serializar, o undefined si ya respondio por su
   *   cuenta.
   */
  function registrar(metodo, ruta, manejador) {
    rutas.set(`${metodo.toUpperCase()} ${ruta}`, manejador);
    return aplicacion;
  }

  const aplicacion = {
    registrar,
    rutas,

    /** Devuelve los verbos registrados para una ruta. */
    metodosDe(ruta) {
      return [...rutas.keys()]
        .filter((clave) => clave.endsWith(` ${ruta}`))
        .map((clave) => clave.split(' ')[0]);
    },

    /** Servidor de node listo para escuchar. */
    servidor() {
      return createServer(async (req, res) => {
        try {
          const url = new URL(req.url, 'http://localhost');
          const clave = `${req.method} ${url.pathname}`;
          const manejador = rutas.get(clave);

          if (!manejador) {
            await drenar(req);
            const permitidos = aplicacion.metodosDe(url.pathname);
            if (permitidos.length > 0) {
              res.setHeader('allow', permitidos.join(', '));
              responderJson(res, 405, {
                error: 'metodo_no_permitido',
                mensaje: `El metodo ${req.method} no esta permitido en ${url.pathname}.`,
              });
              return;
            }
            responderJson(res, 404, {
              error: 'ruta_no_encontrada',
              mensaje: `No existe la ruta ${url.pathname}.`,
            });
            return;
          }

          const cuerpo = await leerCuerpo(req);
          const resultado = await manejador({
            req,
            res,
            url,
            parametros: Object.fromEntries(url.searchParams),
            cuerpo,
          });

          if (resultado !== undefined) {
            responderJson(res, 200, resultado);
          }
        } catch (error) {
          if (error instanceof ErrorDeNegocio) {
            responderJson(res, error.estado, error.aJson());
            return;
          }
          responderJson(res, 500, {
            error: 'error_interno',
            mensaje: 'Ocurrio un error inesperado en el servidor.',
          });
        }
      });
    },
  };

  if (typeof alMontar === 'function') {
    alMontar(aplicacion);
  }

  return aplicacion;
}
