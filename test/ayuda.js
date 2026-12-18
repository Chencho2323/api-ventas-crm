/**
 * Ayuda para las pruebas HTTP.
 *
 * Se usa el modulo http de node y no fetch: fetch respeta las variables de
 * proxy del entorno y, en esta maquina, las peticiones a 127.0.0.1 se irian
 * por un proxy externo. Con http.request la prueba habla directo al servidor.
 */

import http from 'node:http';

/**
 * Hace una peticion y devuelve estado, cabeceras y cuerpo ya interpretado.
 *
 * @param {number} puerto
 * @param {string} ruta
 * @param {object} [opciones]
 * @param {string} [opciones.metodo]
 * @param {string|object} [opciones.cuerpo] Si es objeto, se serializa a JSON.
 */
export function peticion(puerto, ruta, { metodo = 'GET', cuerpo } = {}) {
  const texto =
    cuerpo === undefined || typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo);

  return new Promise((resolver, rechazar) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: puerto,
        path: ruta,
        method: metodo,
        headers:
          texto === undefined
            ? {}
            : {
                'content-type': 'application/json',
                'content-length': Buffer.byteLength(texto),
              },
      },
      (res) => {
        const trozos = [];
        res.on('data', (trozo) => trozos.push(trozo));
        res.on('end', () => {
          const crudo = Buffer.concat(trozos).toString('utf8');
          let datos;
          try {
            datos = crudo === '' ? undefined : JSON.parse(crudo);
          } catch {
            datos = crudo;
          }
          resolver({ estado: res.statusCode, cabeceras: res.headers, datos, crudo });
        });
      },
    );

    req.on('error', rechazar);
    if (texto !== undefined) {
      req.write(texto);
    }
    req.end();
  });
}

/** Levanta un servidor en un puerto libre y devuelve el puerto. */
export function escuchar(servidor) {
  return new Promise((resolver) => {
    servidor.listen(0, '127.0.0.1', () => resolver(servidor.address().port));
  });
}

/** Cierra un servidor y espera a que suelten las conexiones. */
export function cerrar(servidor) {
  return new Promise((resolver) => servidor.close(resolver));
}
