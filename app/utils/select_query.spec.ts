import { test } from '@japa/runner'
import { applyProfessionalRelation, applySelectSearch, escapeLikeValue } from './select_query.js'
import { createQueryBuilderMock, querySpy } from '../../tests/unit/helpers/mock_query_builder.js'
import { expectError } from '../../tests/unit/helpers/expect_error.js'

test.group('select-query', () => {
  test('escapeLikeValue escapa curingas do ilike', ({ assert }) => {
    assert.equal(escapeLikeValue('50%_\\x'), '50\\%\\_\\\\x')
  })

  test('applySelectSearch usa ilike em todas as colunas configuradas', ({ assert }) => {
    const builder = createQueryBuilderMock()

    applySelectSearch(builder as any, ' hem ', ['name', 'code'])

    assert.isTrue(querySpy(builder, 'where').calledTimes() === 1)
    assert.isTrue(querySpy(builder, 'whereILike').calledWith('name', '%hem%'))
    assert.isTrue(querySpy(builder, 'orWhereILike').calledWith('code', '%hem%'))
  })

  test('applySelectSearch ignora busca vazia', ({ assert }) => {
    const builder = createQueryBuilderMock()

    applySelectSearch(builder as any, '   ', ['name'])

    assert.equal(querySpy(builder, 'where').calls.length, 0)
    assert.equal(querySpy(builder, 'whereILike').calls.length, 0)
  })

  test('applyProfessionalRelation filtra profissional e clínica pela tabela de ligação', ({
    assert,
  }) => {
    const builder = createQueryBuilderMock()

    applyProfessionalRelation(
      builder as any,
      { table: 'professional_exams_clinics', entityForeignKey: 'exam_id' },
      'exams',
      'professional-1',
      'clinic-1'
    )

    assert.isTrue(querySpy(builder, 'from').calledWith('professional_exams_clinics'))
    assert.isTrue(
      querySpy(builder, 'whereColumn').calledWith('professional_exams_clinics.exam_id', 'exams.id')
    )
    assert.isTrue(
      builder.where.calls.some(
        (call) =>
          call.args[0] === 'professional_exams_clinics.professional_id' &&
          call.args[1] === 'professional-1'
      )
    )
    assert.isTrue(
      builder.where.calls.some(
        (call) =>
          call.args[0] === 'professional_exams_clinics.clinic_id' && call.args[1] === 'clinic-1'
      )
    )
  })

  test('applyProfessionalRelation exige contexto de clínica', async ({ assert }) => {
    await expectError(
      assert,
      async () =>
        applyProfessionalRelation(
          createQueryBuilderMock() as any,
          { table: 'professional_exams_clinics', entityForeignKey: 'exam_id' },
          'exams',
          'professional-1',
          undefined
        ),
      { status: 403, message: 'Clinic context required' }
    )
  })

  test('applyProfessionalRelation não filtra quando não há profissional', ({ assert }) => {
    const builder = createQueryBuilderMock()

    applyProfessionalRelation(
      builder as any,
      { table: 'professional_exams_clinics', entityForeignKey: 'exam_id' },
      'exams',
      undefined,
      'clinic-1'
    )

    assert.equal(querySpy(builder, 'whereExists').calls.length, 0)
  })
})
