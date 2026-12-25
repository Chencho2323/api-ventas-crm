# API de CRM comercial

Embudo de oportunidades con etapas, actividades, score automatico de prioridad y valor esperado. Base para el seguimiento comercial que hoy vive en una hoja de calculo.

![CI](https://github.com/Chencho2323/api-ventas-crm/actions/workflows/ci.yml/badge.svg)
![Licencia](https://img.shields.io/badge/licencia-MIT-03A8FA?style=flat-square)

**Stack:** Node.js 24 · SQLite · node --test

## Que resuelve

Este repositorio es parte del portafolio publico de
[InheritDevs](https://inheritdevs.com/): software empresarial que funciona en
produccion. El codigo esta aqui para que se pueda leer, ejecutar y auditar.

- Codigo completo, no un ejemplo recortado.
- Pruebas que corren en cada push (`npm test`) y en cada pull request.
- Sin dependencias ocultas: lo que dice el README es lo que hace falta. Ni
  siquiera hay paquetes que instalar; la base la trae Node.

## Instalacion

```bash
git clone https://github.com/Chencho2323/api-ventas-crm.git
cd api-ventas-crm
```

No hay dependencias externas. Node 24 trae el servidor HTTP y el modulo SQLite
que este proyecto usa.

## Uso

```bash
BASE_DATOS=datos/crm.sqlite npm start
curl localhost:3000/salud
```

El puerto se cambia con `PORT` y la interfaz con `HOST` (por defecto solo
escucha en 127.0.0.1). Si `BASE_DATOS` no se indica, la base vive en memoria y
lo que se registre se pierde al cerrar: sirve para probar, no para trabajar.

Todas las rutas responden JSON, incluidos los errores. Un error siempre trae
`error` (codigo estable, para el programa) y `mensaje` (texto en espanol, para
la persona).

## Endpoints

### Empresas

| Metodo | Ruta | Que hace |
|---|---|---|
| GET | `/empresas` | Lista las empresas, de la mas reciente a la mas antigua |
| POST | `/empresas` | Crea una empresa |
| GET | `/empresas/:id` | Lee una empresa |
| PATCH | `/empresas/:id` | Actualiza los campos que vengan |
| DELETE | `/empresas/:id` | Borra la empresa con sus contactos y oportunidades |
| GET | `/empresas/:id/contactos` | Contactos de la empresa |
| POST | `/empresas/:id/contactos` | Crea un contacto en la empresa |

Campos de empresa: `nombre` (obligatorio), `nit` (unico), `sector`, `ciudad`.
Campos de contacto: `nombre` (obligatorio), `cargo`, `correo`, `telefono`.

### Oportunidades

| Metodo | Ruta | Que hace |
|---|---|---|
| GET | `/oportunidades` | Lista con filtros `etapa`, `empresa`, `incluirCerradas`, `limite` |
| POST | `/oportunidades` | Crea una oportunidad en prospecto |
| GET | `/oportunidades/:id` | Lee la oportunidad con su valor esperado |
| PATCH | `/oportunidades/:id` | Actualiza titulo, valor, cierre o contacto |
| POST | `/oportunidades/:id/etapa` | Cambia la etapa, validando el salto |
| GET | `/oportunidades/:id/etapas` | Etapas a las que puede pasar ahora |

Campos de oportunidad: `empresaId` (obligatorio), `titulo` (obligatorio),
`valor`, `contactoId`, `cierreEstimado`. La probabilidad no se recibe: la pone
el paso por el embudo, para que nadie declare un 90% de cierre en prospecto. La
etapa tampoco se cambia por `PATCH`; tiene su propia ruta para que el salto se
valide.

### Actividades y proximo paso

| Metodo | Ruta | Que hace |
|---|---|---|
| GET | `/oportunidades/:id/actividades` | Actividades, de la mas reciente a la mas antigua |
| POST | `/oportunidades/:id/actividades` | Registra una llamada, reunion, correo, nota o tarea |
| GET | `/oportunidades/:id/proximo-paso` | Proximo paso vigente y si esta vencido |
| GET | `/agenda?desde=&hasta=` | Proximos pasos dentro del rango, del mas urgente al mas lejano |

Una actividad lleva `tipo`, `resumen`, y opcionalmente `proximoPaso` con su
`fechaProximoPaso`. Van juntos o no van: un proximo paso sin fecha no se puede
priorizar y una fecha sin texto no dice que hacer.

### Prioridad

| Metodo | Ruta | Que hace |
|---|---|---|
| GET | `/prioridades` | Oportunidades abiertas ordenadas por score, con su desglose |
| GET | `/oportunidades/:id/score` | Score de una oportunidad |

El score va de 0 a 100 y suma tres partes: valor esperado contra el mayor del
portafolio (45), dias abiertos (20) e interaccion reciente con el proximo paso
(35). Mide prioridad de atencion, no probabilidad de cierre.

## Ejemplo

```bash
# una empresa
curl -X POST localhost:3000/empresas \
  -H 'content-type: application/json' \
  -d '{"nombre":"Textiles del Valle","nit":"900123456-7","ciudad":"Medellin"}'

# un contacto dentro de esa empresa
curl -X POST localhost:3000/empresas/1/contactos \
  -H 'content-type: application/json' \
  -d '{"nombre":"Ana Rojas","cargo":"Jefa de compras"}'

# una oportunidad y su primer movimiento
curl -X POST localhost:3000/oportunidades \
  -H 'content-type: application/json' \
  -d '{"empresaId":1,"contactoId":1,"titulo":"Implementacion ERP","valor":24000000}'

curl -X POST localhost:3000/oportunidades/1/etapa \
  -H 'content-type: application/json' \
  -d '{"etapa":"calificado"}'

curl -X POST localhost:3000/oportunidades/1/actividades \
  -H 'content-type: application/json' \
  -d '{"tipo":"llamada","resumen":"Confirmo presupuesto","proximoPaso":"Enviar propuesta","fechaProximoPaso":"2026-12-30"}'

# que atender primero
curl 'localhost:3000/prioridades?limite=10'
```

## Codigos de error

| Estado | Cuando |
|---|---|
| 400 | Falta un campo, un numero no es numero, una fecha no existe, un filtro es invalido |
| 404 | La empresa, el contacto o la oportunidad no existe |
| 405 | La ruta existe pero no con ese verbo; la cabecera `allow` dice cuales sirven |
| 409 | Se rompe una regla del negocio: NIT repetido, salto de etapa, contacto de otra empresa |
| 413 | El cuerpo de la peticion pasa de 1 MB |
| 500 | Falla inesperada, sin detalles internos en la respuesta |

## Pruebas

```bash
./verificar.sh
```

El verificador corre `npm test` sobre una base en memoria y exige que la suite
tenga pruebas y que todas pasen. Una suite vacia cuenta como fallo.

## Estructura

```
src/
  servidor.js         arranque: puerto, host y base
  app.js              rutas montadas sobre el nucleo HTTP
  nucleo/
    http.js           servidor minimo, ruteo con parametros, cuerpo JSON
    esquema.js        tablas, etapas y tipos de actividad
    negocio.js        empresas, contactos y oportunidades
    embudo.js         transiciones permitidas y valor esperado
    actividades.js    registro de actividades, proximo paso y agenda
    score.js          prioridad de atencion
    validacion.js     lectura y revision de los datos de entrada
    errores.js        error de negocio con codigo y estado
test/                 pruebas de cada modulo y de los endpoints
```

## Licencia

MIT. Ver `LICENSE`.
