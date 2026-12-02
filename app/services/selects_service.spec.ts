import { test } from '@japa/runner'
import BaseCrudService from './base-crud-service.js'
import SelectsService from './selects_service.js'
import { createQueryBuilderMock, querySpy } from '../../tests/unit/helpers/mock_query_builder.js'
import { createRecordMock } from '../../tests/unit/helpers/mock_record.js'
import { createModelMock, asLucidModel, ModelMock } from '../../tests/unit/helpers/model_mocks.js'
import { createSpy } from '../../tests/unit/helpers/spy.js'
import { serializedPatient } from '../../tests/unit/fixtures/patients.js'

test.group('SelectsService', (group) => {
  let model: ModelMock

  group.each.setup(() => {
    model = createModelMock()
  })

  test('despacha o resource para o serviço correspondente', async ({ assert }) => {
    const serialized = { id: 'exam-1', name: 'Hemograma' }
    const listForSelect = createSpy(async () => [serialized])
    const service = new SelectsService({ exams: { listForSelect } as any })

    const result = await service.list(
      {
        resource: 'exams',
        q: 'hem',
        professional_id: 'professional-1',
        ids: ['exam-1'],
        order: 'name',
        page: 1,
        limit: 20,
      },
      'clinic-1'
    )

    assert.deepEqual(result, [serialized])
    assert.isTrue(
      listForSelect.calledWith(
        {
          q: 'hem',
          professionalId: 'professional-1',
          ids: ['exam-1'],
          order: 'name',
          page: 1,
          limit: 20,
        },
        'clinic-1'
      )
    )
  })

  test('listForSelect aplica escopo tenant, busca, ordem padrão e limite', async ({ assert }) => {
    const serialized = serializedPatient()
    const builder = createQueryBuilderMock({
      result: [createRecordMock({ serialized })],
    })
    model.query.mockImplementation(() => builder)
    const service = new BaseCrudService({
      model: asLucidModel(model),
      notFoundMessage: 'Patient not found',
      softDeleteColumn: 'deleted_at',
      tenant: { table: 'patients_clinics', entityForeignKey: 'patient_id' },
      select: { searchableColumns: ['name', 'document'] },
    })

    const result = await service.listForSelect({ q: 'maria', page: 2, limit: 10 }, 'clinic-1')

    assert.deepEqual(result, [serialized])
    assert.isTrue(querySpy(builder, 'orderBy').calledWith('created_at', 'desc'))
    assert.isTrue(querySpy(builder, 'limit').calledWith(10))
    assert.isTrue(querySpy(builder, 'offset').calledWith(10))
    assert.isTrue(querySpy(builder, 'whereILike').calledWith('name', '%maria%'))
    assert.isTrue(
      builder.where.calls.some(
        (call) => call.args[0] === 'patients_clinics.clinic_id' && call.args[1] === 'clinic-1'
      )
    )
  })

  test('listForSelect ordena por nome quando solicitado', async ({ assert }) => {
    const builder = createQueryBuilderMock({ result: [] })
    model.query.mockImplementation(() => builder)
    const service = new BaseCrudService({
      model: asLucidModel(model),
      notFoundMessage: 'Exam not found',
      select: { searchableColumns: ['name', 'code'] },
    })

    await service.listForSelect({ q: 'hem', order: 'name', page: 1, limit: 20 })

    assert.isTrue(querySpy(builder, 'orderBy').calledWith('name', 'asc'))
    assert.isTrue(querySpy(builder, 'whereILike').calledWith('name', '%hem%'))
  })

  test('listForSelect filtra exames do profissional sem escopo de clínica global', async ({
    assert,
  }) => {
    const serialized = { id: 'exam-1', name: 'Hemograma' }
    const builder = createQueryBuilderMock({ result: [createRecordMock({ serialized })] })
    model.query.mockImplementation(() => builder)
    const service = new BaseCrudService({
      model: asLucidModel(model),
      notFoundMessage: 'Exam not found',
      select: {
        searchableColumns: ['name', 'code'],
        professionalRelation: {
          table: 'professional_exams_clinics',
          entityForeignKey: 'exam_id',
        },
      },
    })

    const result = await service.listForSelect(
      { professionalId: 'professional-1', page: 1, limit: 20 },
      'clinic-1'
    )

    assert.deepEqual(result, [serialized])
    assert.isTrue(
      builder.where.calls.some(
        (call) =>
          call.args[0] === 'professional_exams_clinics.clinic_id' && call.args[1] === 'clinic-1'
      )
    )
  })
})
