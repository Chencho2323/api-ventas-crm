/**
 * Pruebas de los endpoints REST.
 *
 * Se levanta la aplicacion en un puerto efimero y se la trata como la trataria
 * un cliente: crear una empresa, colgarle un contacto, abrir una oportunidad,
 * moverla por el embudo y leer la agenda. Cada caso usa su propio servidor y su
 * propia base en memoria, asi que el orden no importa.
 */

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { crearApp } from '../src/app.js';
import { cerrar, escuchar, peticion } from './ayuda.js';

/** Levanta una aplicacion limpia y devuelve el puerto y la funcion de cierre. */
async function levantar() {
  const app = crearApp();
  const servidor = app.servidor();
  const puerto = await escuchar(servidor);
  return { puerto, cerrar: () => cerrar(servidor) };
}

/** Arma empresa, contacto y oportunidad y devuelve los tres. */
async function sembrar(puerto) {
  const empresa = await peticion(puerto, '/empresas', {
    metodo: 'POST',
    cuerpo: { nombre: 'Textiles del Valle', nit: '900123456-7', ciudad: 'Medellin' },
  });
  const contacto = await peticion(puerto, `/empresas/${empresa.datos.id}/contactos`, {
    metodo: 'POST',
    cuerpo: { nombre: 'Ana Rojas', cargo: 'Jefa de compras', correo: 'ana@textiles.example' },
  });
  const oportunidad = await peticion(puerto, '/oportunidades', {
    metodo: 'POST',
    cuerpo: {
      empresaId: empresa.datos.id,
      contactoId: contacto.datos.id,
      titulo: 'Implementacion ERP',
      valor: 2000,
    },
  });

  return { empresa: empresa.datos, contacto: contacto.datos, oportunidad: oportunidad.datos };
}

describe('endpoints REST', () => {
  let puerto;
  let detener;

  before(async () => {
    ({ puerto, cerrar: detener } = await levantar());
  });

  after(async () => {
    await detener();
  });

  it('crea una empresa y la devuelve con 201', async () => {
    const respuesta = await peticion(puerto, '/empresas', {
      metodo: 'POST',
      cuerpo: { nombre: '  Ferreteria Central  ', sector: 'Comercio' },
    });

    assert.equal(respuesta.estado, 201);
    assert.equal(respuesta.datos.nombre, 'Ferreteria Central');
    assert.equal(respuesta.datos.sector, 'Comercio');
    assert.ok(respuesta.datos.id > 0);
  });

  it('lista las empresas de la mas reciente a la mas antigua', async () => {
    const propia = await levantar();
    try {
      await peticion(propia.puerto, '/empresas', { metodo: 'POST', cuerpo: { nombre: 'Primera' } });
      await peticion(propia.puerto, '/empresas', { metodo: 'POST', cuerpo: { nombre: 'Segunda' } });

      const respuesta = await peticion(propia.puerto, '/empresas');
      assert.equal(respuesta.estado, 200);
      assert.deepEqual(
        respuesta.datos.map((empresa) => empresa.nombre),
        ['Segunda', 'Primera'],
      );
    } finally {
      await propia.cerrar();
    }
  });

  it('rechaza una empresa sin nombre con un mensaje entendible', async () => {
    const respuesta = await peticion(puerto, '/empresas', {
      metodo: 'POST',
      cuerpo: { nombre: '   ' },
    });

    assert.equal(respuesta.estado, 400);
    assert.equal(respuesta.datos.error, 'nombre_requerido');
    assert.match(respuesta.datos.mensaje, /nombre/);
  });

  it('no deja dos empresas con el mismo NIT', async () => {
    const propia = await levantar();
    try {
      const primera = await peticion(propia.puerto, '/empresas', {
        metodo: 'POST',
        cuerpo: { nombre: 'Ferreteria Central', nit: '900555111-2' },
      });
      assert.equal(primera.estado, 201);

      const respuesta = await peticion(propia.puerto, '/empresas', {
        metodo: 'POST',
        cuerpo: { nombre: 'Otra con el mismo NIT', nit: '900555111-2' },
      });

      assert.equal(respuesta.estado, 409);
      assert.equal(respuesta.datos.error, 'nit_duplicado');
    } finally {
      await propia.cerrar();
    }
  });

  it('cuelga contactos de una empresa y los lista', async () => {
    const { empresa } = await sembrar(puerto);

    const respuesta = await peticion(puerto, `/empresas/${empresa.id}/contactos`);
    assert.equal(respuesta.estado, 200);
    assert.equal(respuesta.datos.length, 1);
    assert.equal(respuesta.datos[0].nombre, 'Ana Rojas');
    assert.equal(respuesta.datos[0].empresa_id, empresa.id);
  });

  it('exige que el contacto pertenezca a la empresa de la oportunidad', async () => {
    const propia = await levantar();
    try {
      const { empresa, contacto } = await sembrar(propia.puerto);
      const otra = await peticion(propia.puerto, '/empresas', {
        metodo: 'POST',
        cuerpo: { nombre: 'Comercializadora Sur' },
      });

      const respuesta = await peticion(propia.puerto, '/oportunidades', {
        metodo: 'POST',
        cuerpo: {
          empresaId: otra.datos.id,
          contactoId: contacto.id,
          titulo: 'Negocio cruzado',
        },
      });

      assert.equal(respuesta.estado, 409);
      assert.equal(respuesta.datos.error, 'contacto_de_otra_empresa');
      assert.ok(empresa.id > 0);
    } finally {
      await propia.cerrar();
    }
  });

  it('abre una oportunidad en prospecto con su valor esperado', async () => {
    const propia = await levantar();
    try {
      const { oportunidad } = await sembrar(propia.puerto);

      assert.equal(oportunidad.etapa, 'prospecto');
      assert.equal(oportunidad.probabilidad, 0.1);
      assert.equal(oportunidad.valorEsperado, 200);
    } finally {
      await propia.cerrar();
    }
  });

  it('rechaza un valor negativo y una etapa inventada', async () => {
    const propia = await levantar();
    try {
      const { empresa } = await sembrar(propia.puerto);

      const valor = await peticion(propia.puerto, '/oportunidades', {
        metodo: 'POST',
        cuerpo: { empresaId: empresa.id, titulo: 'Negocio', valor: -5 },
      });
      assert.equal(valor.estado, 400);
      assert.match(valor.datos.mensaje, /negativo/);

      const etapa = await peticion(propia.puerto, '/oportunidades', {
        metodo: 'POST',
        cuerpo: { empresaId: empresa.id, titulo: 'Negocio', etapa: 'cerrada' },
      });
      assert.equal(etapa.estado, 400);
      assert.equal(etapa.datos.error, 'etapa_invalida');
    } finally {
      await propia.cerrar();
    }
  });

  it('mueve la oportunidad por el embudo y rechaza saltarse una etapa', async () => {
    const propia = await levantar();
    try {
      const { oportunidad } = await sembrar(propia.puerto);

      const salto = await peticion(propia.puerto, `/oportunidades/${oportunidad.id}/etapa`, {
        metodo: 'POST',
        cuerpo: { etapa: 'negociacion' },
      });
      assert.equal(salto.estado, 409);
      assert.equal(salto.datos.error, 'transicion_no_permitida');

      const avance = await peticion(propia.puerto, `/oportunidades/${oportunidad.id}/etapa`, {
        metodo: 'POST',
        cuerpo: { etapa: 'calificado' },
      });
      assert.equal(avance.estado, 200);
      assert.equal(avance.datos.etapa, 'calificado');
      assert.equal(avance.datos.valorEsperado, 500);
    } finally {
      await propia.cerrar();
    }
  });

  it('publica las etapas siguientes de una oportunidad', async () => {
    const propia = await levantar();
    try {
      const { oportunidad } = await sembrar(propia.puerto);
      const respuesta = await peticion(propia.puerto, `/oportunidades/${oportunidad.id}/etapas`);

      assert.equal(respuesta.estado, 200);
      assert.equal(respuesta.datos.etapa, 'prospecto');
      assert.deepEqual(respuesta.datos.siguientes, ['calificado', 'perdida']);
    } finally {
      await propia.cerrar();
    }
  });

  it('registra una actividad y devuelve el proximo paso vigente', async () => {
    const propia = await levantar();
    try {
      const { oportunidad } = await sembrar(propia.puerto);

      const creada = await peticion(propia.puerto, `/oportunidades/${oportunidad.id}/actividades`, {
        metodo: 'POST',
        cuerpo: {
          tipo: 'llamada',
          resumen: 'Se confirmo el presupuesto del proyecto',
          proximoPaso: 'Enviar propuesta economica',
          fechaProximoPaso: '2026-12-30',
        },
      });

      assert.equal(creada.estado, 201);
      assert.equal(creada.datos.tipo, 'llamada');

      const listado = await peticion(propia.puerto, `/oportunidades/${oportunidad.id}/actividades`);
      assert.equal(listado.estado, 200);
      assert.equal(listado.datos.length, 1);

      const paso = await peticion(propia.puerto, `/oportunidades/${oportunidad.id}/proximo-paso`);
      assert.equal(paso.estado, 200);
      assert.equal(paso.datos.proximoPaso, 'Enviar propuesta economica');
      assert.equal(paso.datos.vencido, false);
    } finally {
      await propia.cerrar();
    }
  });

  it('responde 404 cuando la oportunidad no tiene proximo paso', async () => {
    const propia = await levantar();
    try {
      const { oportunidad } = await sembrar(propia.puerto);
      const respuesta = await peticion(propia.puerto, `/oportunidades/${oportunidad.id}/proximo-paso`);

      assert.equal(respuesta.estado, 404);
      assert.equal(respuesta.datos.error, 'sin_proximo_paso');
    } finally {
      await propia.cerrar();
    }
  });

  it('exige el texto y la fecha del proximo paso juntos', async () => {
    const propia = await levantar();
    try {
      const { oportunidad } = await sembrar(propia.puerto);
      const respuesta = await peticion(propia.puerto, `/oportunidades/${oportunidad.id}/actividades`, {
        metodo: 'POST',
        cuerpo: { tipo: 'nota', resumen: 'Sin fecha', proximoPaso: 'Llamar de nuevo' },
      });

      assert.equal(respuesta.estado, 400);
      assert.equal(respuesta.datos.error, 'proximo_paso_incompleto');
    } finally {
      await propia.cerrar();
    }
  });

  it('arma la agenda de proximos pasos dentro del rango pedido', async () => {
    const propia = await levantar();
    try {
      const { oportunidad } = await sembrar(propia.puerto);
      for (const [resumen, fecha] of [
        ['Llamar', '2026-12-28'],
        ['Visitar', '2027-01-15'],
      ]) {
        await peticion(propia.puerto, `/oportunidades/${oportunidad.id}/actividades`, {
          metodo: 'POST',
          cuerpo: { tipo: 'tarea', resumen, proximoPaso: resumen, fechaProximoPaso: fecha },
        });
      }

      const respuesta = await peticion(propia.puerto, '/agenda?desde=2026-12-01&hasta=2026-12-31');
      assert.equal(respuesta.estado, 200);
      assert.equal(respuesta.datos.length, 1);
      assert.equal(respuesta.datos[0].proximoPaso, 'Llamar');
      assert.equal(respuesta.datos[0].oportunidad, 'Implementacion ERP');
    } finally {
      await propia.cerrar();
    }
  });

  it('ordena las oportunidades abiertas por prioridad', async () => {
    const propia = await levantar();
    try {
      await sembrar(propia.puerto);

      const respuesta = await peticion(propia.puerto, '/prioridades?ahora=2026-12-25T15:00:00.000Z');
      assert.equal(respuesta.estado, 200);
      assert.equal(respuesta.datos.length, 1);

      const [primera] = respuesta.datos;
      assert.equal(primera.titulo, 'Implementacion ERP');
      assert.ok(primera.puntaje >= 0 && primera.puntaje <= 100);
      assert.deepEqual(Object.keys(primera.desglose).sort(), ['antiguedad', 'interaccion', 'valor']);
    } finally {
      await propia.cerrar();
    }
  });

  it('deja fuera las oportunidades cerradas del orden por prioridad', async () => {
    const propia = await levantar();
    try {
      const { oportunidad } = await sembrar(propia.puerto);
      await peticion(propia.puerto, `/oportunidades/${oportunidad.id}/etapa`, {
        metodo: 'POST',
        cuerpo: { etapa: 'perdida' },
      });

      const abiertas = await peticion(propia.puerto, '/prioridades');
      assert.equal(abiertas.datos.length, 0);

      const todas = await peticion(propia.puerto, '/prioridades?incluirCerradas=true');
      assert.equal(todas.datos.length, 1);
    } finally {
      await propia.cerrar();
    }
  });

  it('da el score de una oportunidad con su desglose', async () => {
    const propia = await levantar();
    try {
      const { oportunidad } = await sembrar(propia.puerto);
      const respuesta = await peticion(
        propia.puerto,
        `/oportunidades/${oportunidad.id}/score?ahora=2026-12-25T15:00:00.000Z`,
      );

      assert.equal(respuesta.estado, 200);
      assert.equal(respuesta.datos.oportunidadId, oportunidad.id);
      assert.equal(typeof respuesta.datos.detalle.diasAbierta, 'number');
    } finally {
      await propia.cerrar();
    }
  });

  it('actualiza una empresa y responde 404 si no existe', async () => {
    const propia = await levantar();
    try {
      const { empresa } = await sembrar(propia.puerto);

      const cambio = await peticion(propia.puerto, `/empresas/${empresa.id}`, {
        metodo: 'PATCH',
        cuerpo: { ciudad: 'Cali' },
      });
      assert.equal(cambio.estado, 200);
      assert.equal(cambio.datos.ciudad, 'Cali');
      assert.equal(cambio.datos.nombre, 'Textiles del Valle');

      const ausente = await peticion(propia.puerto, '/empresas/99999');
      assert.equal(ausente.estado, 404);
      assert.equal(ausente.datos.error, 'empresa_no_encontrada');
    } finally {
      await propia.cerrar();
    }
  });

  it('no permite cambiar la etapa por la actualizacion de la oportunidad', async () => {
    const propia = await levantar();
    try {
      const { oportunidad } = await sembrar(propia.puerto);
      const respuesta = await peticion(propia.puerto, `/oportunidades/${oportunidad.id}`, {
        metodo: 'PATCH',
        cuerpo: { etapa: 'ganada' },
      });

      assert.equal(respuesta.estado, 400);
      assert.equal(respuesta.datos.error, 'etapa_fuera_de_lugar');
    } finally {
      await propia.cerrar();
    }
  });

  it('borra una empresa con sus contactos y oportunidades', async () => {
    const propia = await levantar();
    try {
      const { empresa } = await sembrar(propia.puerto);

      const borrado = await peticion(propia.puerto, `/empresas/${empresa.id}`, { metodo: 'DELETE' });
      assert.equal(borrado.estado, 200);
      assert.equal(borrado.datos.borrado, true);

      const contactos = await peticion(propia.puerto, '/contactos/1');
      assert.equal(contactos.estado, 404);
    } finally {
      await propia.cerrar();
    }
  });

  it('rechaza un identificador que no es un entero positivo', async () => {
    const respuesta = await peticion(puerto, '/empresas/abc');
    assert.equal(respuesta.estado, 400);
    assert.equal(respuesta.datos.error, 'identificador_invalido');
  });

  it('rechaza un limite que no es entero positivo', async () => {
    const respuesta = await peticion(puerto, '/empresas?limite=0');
    assert.equal(respuesta.estado, 400);
    assert.equal(respuesta.datos.error, 'parametro_invalido');
  });

  it('responde 405 con los verbos permitidos cuando la ruta existe', async () => {
    const respuesta = await peticion(puerto, '/oportunidades', {
      metodo: 'DELETE',
    });

    assert.equal(respuesta.estado, 405);
    assert.match(respuesta.cabeceras.allow, /GET/);
    assert.match(respuesta.cabeceras.allow, /POST/);
  });
});
