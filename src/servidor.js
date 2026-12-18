/**
 * Arranque del servidor.
 *
 * El puerto sale de PORT y, si no esta, del 3000. Se escucha solo en 127.0.0.1
 * para no exponer la API sin que alguien lo decida.
 */

import { crearApp } from './app.js';

const puerto = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';

if (!Number.isInteger(puerto) || puerto <= 0 || puerto > 65535) {
  console.error('El puerto indicado en PORT no es valido.');
  process.exit(1);
}

const app = crearApp();
const servidor = app.servidor();

servidor.listen(puerto, host, () => {
  console.log(`CRM escuchando en http://${host}:${puerto}`);
});

/** Cierre ordenado: deja de aceptar conexiones y termina. */
function cerrar(senal) {
  console.log(`Recibida ${senal}, cerrando.`);
  servidor.close(() => process.exit(0));
}

process.on('SIGINT', () => cerrar('SIGINT'));
process.on('SIGTERM', () => cerrar('SIGTERM'));

export { app, servidor };
