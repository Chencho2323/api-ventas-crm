/**
 * Arranque del servidor.
 *
 * El puerto sale de PORT y, si no esta, del 3000. Se escucha solo en 127.0.0.1
 * para no exponer la API sin que alguien lo decida.
 *
 * La base sale de `BASE_DATOS`. Sin esa variable se abre en memoria, que sirve
 * para probar el arranque pero pierde todo al cerrar; para trabajar de verdad
 * hay que apuntarla a un archivo, por ejemplo `datos/crm.sqlite`.
 */

import { crearApp } from './app.js';
import { abrirBaseDatos } from './nucleo/esquema.js';

const puerto = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
const rutaBase = process.env.BASE_DATOS || ':memory:';

if (!Number.isInteger(puerto) || puerto <= 0 || puerto > 65535) {
  console.error('El puerto indicado en PORT no es valido.');
  process.exit(1);
}

const conexion = abrirBaseDatos(rutaBase);
const app = crearApp({ conexion });
const servidor = app.servidor();

servidor.listen(puerto, host, () => {
  console.log(`CRM escuchando en http://${host}:${puerto}`);
  if (rutaBase === ':memory:') {
    console.log('Base en memoria: lo que se registre se pierde al cerrar. Use BASE_DATOS para conservarlo.');
  }
});

/** Cierre ordenado: deja de aceptar conexiones, suelta la base y termina. */
function cerrar(senal) {
  console.log(`Recibida ${senal}, cerrando.`);
  servidor.close(() => {
    conexion.close();
    process.exit(0);
  });
}

process.on('SIGINT', () => cerrar('SIGINT'));
process.on('SIGTERM', () => cerrar('SIGTERM'));

export { app, conexion, servidor };
