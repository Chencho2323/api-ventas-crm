/**
 * Aplicacion del CRM.
 *
 * Arma la instancia HTTP con las rutas ya montadas. La separacion entre
 * aplicacion y servidor permite probar los endpoints sin abrir un puerto, y
 * dejar el arranque real en src/servidor.js.
 */

import { crearAplicacion } from './nucleo/http.js';

export const NOMBRE = 'api-ventas-crm';
export const VERSION = '0.1.0';

/** Construye la aplicacion con sus rutas. */
export function crearApp() {
  return crearAplicacion({
    alMontar(app) {
      app.registrar('GET', '/salud', async () => ({
        estado: 'ok',
        servicio: NOMBRE,
        version: VERSION,
      }));
    },
  });
}
