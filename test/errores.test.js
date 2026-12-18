/**
 * Pruebas de los errores de negocio.
 *
 * Son la pieza que separa "el usuario hizo algo que no se puede" de "el
 * programa se rompio". El codigo tiene que ser estable y el mensaje legible.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ErrorDeNegocio, exigir } from '../src/nucleo/errores.js';

describe('ErrorDeNegocio', () => {
  it('trae valores por defecto utiles', () => {
    const error = new ErrorDeNegocio('La oportunidad no existe.');

    assert.equal(error.name, 'ErrorDeNegocio');
    assert.equal(error.message, 'La oportunidad no existe.');
    assert.equal(error.codigo, 'error_de_negocio');
    assert.equal(error.estado, 400);
    assert.ok(error instanceof Error);
  });

  it('respeta el codigo y el estado que se le pasan', () => {
    const error = new ErrorDeNegocio('No encontrado.', {
      codigo: 'no_encontrado',
      estado: 404,
    });

    assert.equal(error.codigo, 'no_encontrado');
    assert.equal(error.estado, 404);
  });

  it('serializa solo codigo y mensaje', () => {
    const error = new ErrorDeNegocio('Falta el nombre.', { codigo: 'dato_invalido' });
    const json = error.aJson();

    assert.deepEqual(json, { error: 'dato_invalido', mensaje: 'Falta el nombre.' });
    assert.equal('stack' in json, false);
  });
});

describe('exigir', () => {
  it('no hace nada cuando la condicion se cumple', () => {
    assert.doesNotThrow(() => exigir(true, 'esto no deberia lanzarse'));
  });

  it('lanza un ErrorDeNegocio cuando la condicion falla', () => {
    assert.throws(
      () => exigir(false, 'El valor es obligatorio.', { codigo: 'dato_invalido' }),
      (error) => {
        assert.ok(error instanceof ErrorDeNegocio);
        assert.equal(error.codigo, 'dato_invalido');
        assert.equal(error.message, 'El valor es obligatorio.');
        return true;
      },
    );
  });
});
