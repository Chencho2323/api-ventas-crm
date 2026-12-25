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
 * Parte una ruta en segmentos, sin las barras sobrantes.
 *
 * `/oportunidades/12/` y `/oportunidades/12` dan los mismos segmentos, para
 * que una barra final no cambie la respuesta.
 */
function segmentosDe(ruta) {
  return ruta.split('/').filter((segmento) => segmento !== '');
}

/** Indica si un segmento declarado en la ruta es un parametro (`:id`). */
function esParametro(segmento) {
  return segmento.startsWith(':');
}

/**
 * Compara una ruta registrada con la pedida.
 *
 * Devuelve los parametros de la ruta si coincide, o `undefined` si no. Un
 * segmento `:nombre` casa con cualquier valor no vacio; el resto tiene que ser
 * igual. Los parametros se buscan solo entre los registrados, nunca en el
 * texto que mando el cliente.
 */
function casar(patron, pedida) {
  const esperados = segmentosDe(patron);
  const recibidos = segmentosDe(pedida);
  if (esperados.length !== recibidos.length) {
    return undefined;
  }

  const params = {};
  for (let i = 0; i < esperados.length; i += 1) {
    const esperado = esperados[i];
    if (esParametro(esperado)) {
      params[esperado.slice(1)] = decodeURIComponent(recibidos[i]);
      continue;
    }
    if (esperado !== recibidos[i]) {
      return undefined;
    }
  }
  return params;
}

/**
 * Crea una aplicacion HTTP.
 *
 * @param {object} [opciones]
 * @param {(contexto: object) => void} [opciones.alMontar] Recibe la app para
 *   registrar rutas antes de que se empiece a escuchar.
 */
export function crearAplicacion({ alMontar } = {}) {
  /**
   * @type {Array<{metodo: string, ruta: string, manejador: (contexto: object) => Promise<object|undefined>}>}
   */
  const rutas = [];

  /**
   * Registra una ruta.
   *
   * Un segmento que empieza con dos puntos es un parametro: `/oportunidades/:id`
   * casa con `/oportunidades/7` y deja `params.id` en "7".
   *
   * @param {string} metodo Verbo HTTP en mayusculas.
   * @param {string} ruta Ruta, por ejemplo "/oportunidades/:id".
   * @param {(contexto: object) => Promise<object|undefined>} manejador
   *   Devuelve el objeto a serializar, o undefined si ya respondio por su
   *   cuenta.
   */
  function registrar(metodo, ruta, manejador) {
    rutas.push({ metodo: metodo.toUpperCase(), ruta, manejador });
    return aplicacion;
  }

  /** Busca la ruta que atiende el metodo y la direccion pedidos. */
  function buscar(metodo, direccion) {
    for (const candidata of rutas) {
      if (candidata.metodo !== metodo) {
        continue;
      }
      const params = casar(candidata.ruta, direccion);
      if (params !== undefined) {
        return { manejador: candidata.manejador, params };
      }
    }
    return undefined;
  }

  /**
   * Verbos que atienden una direccion, sea cual sea el metodo pedido.
   *
   * Se usa para la cabecera `allow` del 405: el cliente necesita saber que si
   * puede hacer con esa ruta, no solo que su verbo no sirve.
   */
  function metodosDe(direccion) {
    return [...new Set(rutas.filter((r) => casar(r.ruta, direccion) !== undefined).map((r) => r.metodo))];
  }

  const aplicacion = {
    registrar,
    rutas,
    metodosDe,

    /** Servidor de node listo para escuchar. */
    servidor() {
      return createServer(async (req, res) => {
        try {
          const url = new URL(req.url, 'http://localhost');
          const encontrada = buscar(req.method, url.pathname);

          if (!encontrada) {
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
          const resultado = await encontrada.manejador({
            req,
            res,
            url,
            // Parametros de la ruta (`/oportunidades/:id`) y de la cadena de
            // consulta comparten forma de objeto, pero viven separados: uno es
            // parte de la direccion y el otro son filtros.
            params: encontrada.params,
            parametros: Object.fromEntries(url.searchParams),
            cuerpo,
            responder: (estado, datos) => responderJson(res, estado, datos),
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
