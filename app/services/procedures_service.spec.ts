import { test } from '@japa/runner'
import ProceduresService from './procedures-services.js'
import { createQueryBuilderMock } from '../../tests/unit/helpers/mock_query_builder.js'
import { createRecordMock } from '../../tests/unit/helpers/mock_record.js'
import { createModelMock, ModelMock, asLucidModel } from '../../tests/unit/helpers/model_mocks.js'
import { createSpy } from '../../tests/unit/helpers/spy.js'
import { expectError } from '../../tests/unit/helpers/expect_error.js'
import { procedurePayload, serializedProcedure } from '../../tests/unit/fixtures/procedures.js'

const CLINIC_ID = 'clinic-1'

function createTenantDbMock() {
  const insert = createSpy(async () => {})
  const insertQuery = createSpy(() => ({
    table: createSpy(() => ({ insert })),
  }))
  const transaction = createSpy(async (callback: (client: unknown) => Promise<unknown>) =>
    callback({ insertQuery, query: createQueryBuilderMock() })
  )
  return { db: { transaction } as any, transaction, insert }
}

test.group('ProceduresService', (group) => {
  let model: ModelMock
  let service: ProceduresService
  let tenantDb: ReturnType<typeof createTenantDbMock>

  group.each.setup(() => {
    model = createModelMock()
    tenantDb = createTenantDbMock()
    const createValidator = createSpy(async () => procedurePayload())
    const updateValidator = createSpy(async (payload: Record<string, unknown>) => payload)
    service = new ProceduresService({
      model: asLucidModel(model),
      createValidator: { validate: createValidator },
      updateValidator: { validate: updateValidator },
      db: tenantDb.db,
    })
  })

  test('create valida e cria o procedimento', async ({ assert }) => {
    model.create = createSpy(async (payload: Record<string, unknown>) =>
      createRecordMock({ attributes: payload, serialized: serializedProcedure() })
    )

    const result = await service.create(procedurePayload(), CLINIC_ID)

    assert.deepEqual(result, serializedProcedure())
    assert.isTrue(model.create.calledTimes() === 1)
  })

  test('create não possui campos únicos configurados', async ({ assert }) => {
    model.create = createSpy(async (payload: Record<string, unknown>) =>
      createRecordMock({ attributes: payload, serialized: serializedProcedure() })
    )

    await service.create(procedurePayload(), CLINIC_ID)

    assert.isTrue(model.query.calledTimes() === 0)
  })

  test('update valida, mescla e salva', async ({ assert }) => {
    const record = createRecordMock({ attributes: { ...procedurePayload(), id: 'procedure-1' } })
    const builder = createQueryBuilderMock({ firstResult: record })
    model.query.mockImplementation(() => builder)

    const result = await service.update('procedure-1', { duration_minutes: 90 }, CLINIC_ID)

    assert.isTrue(record.merge.calledWith({ duration_minutes: 90 }))
    assert.isTrue(record.save.calledTimes() === 1)
    assert.isNotNull(result)
  })

  test('update lança 404 quando o procedimento não existe', async ({ assert }) => {
    const builder = createQueryBuilderMock({ firstResult: null })
    model.query.mockImplementation(() => builder)

    await expectError(
      assert,
      () => service.update('procedure-invalid', { name: 'Novo' }, CLINIC_ID),
      {
        status: 404,
      }
    )
  })

  test('delete aplica soft delete para procedimentos', async ({ assert }) => {
    const record = createRecordMock({ attributes: { id: 'procedure-1' } })
    const builder = createQueryBuilderMock({ firstResult: record })
    model.query.mockImplementation(() => builder)

    await service.delete('procedure-1', CLINIC_ID)

    assert.isTrue(record.delete.calledTimes() === 0)
    assert.isTrue(record.save.calledTimes() === 1)
  })
})
