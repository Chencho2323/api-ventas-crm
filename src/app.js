/**
 * Aplicacion del CRM.
 *
 * Arma la instancia HTTP con las rutas ya montadas y una base de datos abierta.
 * La separacion entre aplicacion y servidor permite probar los endpoints sin
 * abrir un puerto, y dejar el arranque real en src/servidor.js.
 *
 * La base vive en un solo objeto por aplicacion y las rutas la reciben por
 * contexto: asi dos aplicaciones en la misma prueba no comparten estado.
 */

import { crearAplicacion } from './nucleo/http.js';
import { abrirBaseDatos } from './nucleo/esquema.js';
import { exigir } from './nucleo/errores.js';
import {
  actualizarEmpresa,
  actualizarOportunidad,
  borrarEmpresa,
  crearContacto,
  crearEmpresa,
  crearOportunidad,
  leerContacto,
  leerEmpresa,
  leerOportunidad,
  listarContactos,
  listarEmpresas,
  listarOportunidades,
} from './nucleo/negocio.js';
import {
  agenda,
  listarActividades,
  proximoPaso,
  registrarActividad,
} from './nucleo/actividades.js';
import { cambiarEtapa, transicionesDesde, valorEsperado } from './nucleo/embudo.js';
import { priorizar, scoreOportunidad } from './nucleo/score.js';
import {
  booleanoDeConsulta,
  enteroDeConsulta,
  exigirObjeto,
  identificador,
  normalizarFecha,
} from './nucleo/validacion.js';

export const NOMBRE = 'api-ventas-crm';
export const VERSION = '0.1.0';

/**
 * Construye la aplicacion con sus rutas.
 *
 * @param {object} [opciones]
 * @param {object} [opciones.conexion] Base ya abierta. Si no viene, se abre una
 *   en memoria, que es lo que quieren las pruebas.
 */
export function crearApp({ conexion = abrirBaseDatos() } = {}) {
  return crearAplicacion({
    alMontar(app) {
      /* ------------------------------------------------------------ salud */

      app.registrar('GET', '/salud', async () => ({
        estado: 'ok',
        servicio: NOMBRE,
        version: VERSION,
      }));

      /* ---------------------------------------------------------- empresa */

      app.registrar('GET', '/empresas', async ({ parametros }) =>
        listarEmpresas(conexion, { limite: enteroDeConsulta(parametros.limite, 'limite') }),
      );

      app.registrar('POST', '/empresas', async ({ cuerpo, responder }) => {
        const empresa = crearEmpresa(conexion, cuerpo);
        responder(201, empresa);
        return undefined;
      });

      app.registrar('GET', '/empresas/:id', async ({ params }) => leerEmpresa(conexion, params.id));

      app.registrar('PATCH', '/empresas/:id', async ({ params, cuerpo }) =>
        actualizarEmpresa(conexion, params.id, cuerpo),
      );

      app.registrar('DELETE', '/empresas/:id', async ({ params }) =>
        borrarEmpresa(conexion, params.id),
      );

      app.registrar('GET', '/empresas/:id/contactos', async ({ params }) =>
        listarContactos(conexion, params.id),
      );

      app.registrar('POST', '/empresas/:id/contactos', async ({ params, cuerpo, responder }) => {
        const contacto = crearContacto(conexion, params.id, cuerpo);
        responder(201, contacto);
        return undefined;
      });

      /* --------------------------------------------------------- contacto */

      app.registrar('GET', '/contactos/:id', async ({ params }) => leerContacto(conexion, params.id));

      /* ------------------------------------------------------ oportunidad */

      app.registrar('GET', '/oportunidades', async ({ parametros }) =>
        listarOportunidades(conexion, {
          etapa: parametros.etapa,
          empresaId: enteroDeConsulta(parametros.empresa, 'empresa'),
          incluirCerradas: booleanoDeConsulta(parametros.incluirCerradas, 'incluirCerradas') ?? true,
          limite: enteroDeConsulta(parametros.limite, 'limite'),
        }),
      );

      app.registrar('POST', '/oportunidades', async ({ cuerpo, responder }) => {
        const oportunidad = crearOportunidad(conexion, cuerpo);
        responder(201, { ...oportunidad, valorEsperado: valorEsperado(oportunidad) });
        return undefined;
      });

      app.registrar('GET', '/oportunidades/:id', async ({ params }) => {
        const oportunidad = leerOportunidad(conexion, params.id);
        return { ...oportunidad, valorEsperado: valorEsperado(oportunidad) };
      });

      app.registrar('PATCH', '/oportunidades/:id', async ({ params, cuerpo }) => {
        const oportunidad = actualizarOportunidad(conexion, params.id, cuerpo);
        return { ...oportunidad, valorEsperado: valorEsperado(oportunidad) };
      });

      /**
       * Cambia la etapa de una oportunidad.
       *
       * La etapa destino viaja como `{ etapa }` en el cuerpo. El paso se valida
       * contra el embudo: saltarse una etapa devuelve 409 y no toca la fila.
       */
      app.registrar('POST', '/oportunidades/:id/etapa', async ({ params, cuerpo }) => {
        exigirObjeto(cuerpo, 'el cambio de etapa');
        const oportunidad = cambiarEtapa(conexion, identificador(params.id, 'id'), cuerpo.etapa);
        return { ...oportunidad, valorEsperado: valorEsperado(oportunidad) };
      });

      /** Etapas a las que puede pasar la oportunidad en este momento. */
      app.registrar('GET', '/oportunidades/:id/etapas', async ({ params }) => {
        const oportunidad = leerOportunidad(conexion, params.id);
        return { etapa: oportunidad.etapa, siguientes: transicionesDesde(oportunidad.etapa) };
      });

      /* -------------------------------------------------------- actividades */

      app.registrar('GET', '/oportunidades/:id/actividades', async ({ params, parametros }) =>
        listarActividades(conexion, identificador(params.id, 'id'), {
          tipo: parametros.tipo,
          limite: enteroDeConsulta(parametros.limite, 'limite'),
        }),
      );

      app.registrar('POST', '/oportunidades/:id/actividades', async ({ params, cuerpo, responder }) => {
        const actividad = registrarActividad(conexion, identificador(params.id, 'id'), cuerpo);
        responder(201, actividad);
        return undefined;
      });

      /** Proximo paso vigente de la oportunidad. */
      app.registrar('GET', '/oportunidades/:id/proximo-paso', async ({ params, responder }) => {
        const paso = proximoPaso(conexion, identificador(params.id, 'id'));
        if (!paso) {
          responder(404, {
            error: 'sin_proximo_paso',
            mensaje: `La oportunidad ${identificador(params.id, 'id')} no tiene proximo paso registrado.`,
          });
          return undefined;
        }
        return paso;
      });

      /* ------------------------------------------------------------- agenda */

      app.registrar('GET', '/agenda', async ({ parametros }) =>
        agenda(conexion, { desde: parametros.desde, hasta: parametros.hasta }),
      );

      /* ------------------------------------------------------- prioridades */

      app.registrar('GET', '/prioridades', async ({ parametros }) =>
        priorizar(conexion, {
          ahora: normalizarFecha(parametros.ahora, 'ahora') ?? new Date(),
          limite: enteroDeConsulta(parametros.limite, 'limite'),
          incluirCerradas: booleanoDeConsulta(parametros.incluirCerradas, 'incluirCerradas') ?? false,
        }),
      );

      app.registrar('GET', '/oportunidades/:id/score', async ({ params, parametros }) =>
        scoreOportunidad(conexion, identificador(params.id, 'id'), {
          ahora: normalizarFecha(parametros.ahora, 'ahora') ?? new Date(),
        }),
      );
    },
  });
}

export { leerContacto };
