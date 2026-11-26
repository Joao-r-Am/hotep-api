import { test } from '@japa/runner'
import ProfessionalsService from './professionals-services.js'
import { createQueryBuilderMock } from '../../tests/unit/helpers/mock_query_builder.js'
import { createRecordMock } from '../../tests/unit/helpers/mock_record.js'
import { createModelMock, asLucidModel } from '../../tests/unit/helpers/model_mocks.js'
import { createSpy } from '../../tests/unit/helpers/spy.js'
import { expectError } from '../../tests/unit/helpers/expect_error.js'
import {
  professionalPayload,
  serializedExam,
  serializedProcedure,
} from '../../tests/unit/fixtures/professionals.js'
import { examId } from '../../tests/unit/fixtures/exams.js'
import { procedureId } from '../../tests/unit/fixtures/procedures.js'

const CLINIC_ID = 'clinic-1'
const PROFESSIONAL_ID = 'professional-1'

function createTrxMock(options: { existing?: boolean; deleted?: number } = {}) {
  const linkQuery = createQueryBuilderMock({
    firstResult: options.existing ? {} : null,
  })
  linkQuery.delete = createSpy(async () => options.deleted ?? 1)

  const insert = createSpy(async () => {})
  const insertQuery = createSpy(() => ({
    table: createSpy(() => ({ insert })),
  }))

  return {
    client: {
      query: createSpy(() => linkQuery),
      insertQuery,
    },
    insert,
    linkQuery,
  }
}

function createDbMock(trx: ReturnType<typeof createTrxMock>) {
  const transaction = createSpy(async (callback: (client: unknown) => Promise<unknown>) =>
    callback(trx.client)
  )
  return { db: { transaction } as any, transaction }
}

test.group('ProfessionalsService', (group) => {
  let professionalModel: ReturnType<typeof createModelMock>
  let examModel: ReturnType<typeof createModelMock>
  let procedureModel: ReturnType<typeof createModelMock>
  let service: ProfessionalsService
  let trx: ReturnType<typeof createTrxMock>
  let transaction: ReturnType<typeof createSpy>

  const attachExamValidator = createSpy(async (payload: Record<string, unknown>) => payload)
  const attachProcedureValidator = createSpy(async (payload: Record<string, unknown>) => payload)

  const mockProfessionalFound = () => {
    professionalModel.query.mockImplementation(() =>
      createQueryBuilderMock({
        firstResult: createRecordMock({ attributes: { id: PROFESSIONAL_ID } }),
      })
    )
  }

  group.each.setup(() => {
    attachExamValidator.mockReset()
    attachProcedureValidator.mockReset()
    professionalModel = createModelMock()
    examModel = createModelMock()
    procedureModel = createModelMock()
    trx = createTrxMock()
    const dbMock = createDbMock(trx)
    transaction = dbMock.transaction

    const createValidator = createSpy(async () => professionalPayload())
    const updateValidator = createSpy(async (payload: Record<string, unknown>) => payload)

    service = new ProfessionalsService({
      model: asLucidModel(professionalModel),
      examModel: asLucidModel(examModel),
      procedureModel: asLucidModel(procedureModel),
      createValidator: { validate: createValidator },
      updateValidator: { validate: updateValidator },
      attachExamValidator: { validate: attachExamValidator },
      attachProcedureValidator: { validate: attachProcedureValidator },
      db: dbMock.db,
    })
  })

  test('listExams retorna os exames vinculados à clínica serializados', async ({ assert }) => {
    mockProfessionalFound()
    examModel.query.mockImplementation(() =>
      createQueryBuilderMock({ result: [createRecordMock({ serialized: serializedExam() })] })
    )

    const result = await service.listExams(PROFESSIONAL_ID, CLINIC_ID)

    assert.deepEqual(result, [serializedExam()])
  })

  test('listExams lança 404 quando o profissional não existe', async ({ assert }) => {
    professionalModel.query.mockImplementation(() => createQueryBuilderMock({ firstResult: null }))

    await expectError(assert, () => service.listExams('professional-invalid', CLINIC_ID), {
      status: 404,
    })
  })

  test('attachExam valida, cria o vínculo e retorna a lista atualizada', async ({ assert }) => {
    mockProfessionalFound()
    examModel.query.mockImplementation(() =>
      createQueryBuilderMock({
        firstResult: {},
        result: [createRecordMock({ serialized: serializedExam({ id }) })],
      })
    )
    const id = examId()

    const result = await service.attachExam(PROFESSIONAL_ID, { exam_id: id }, CLINIC_ID)

    assert.deepEqual(result, [serializedExam({ id })])
    assert.isTrue(attachExamValidator.calledTimes() === 1)
    assert.isTrue(transaction.calledTimes() === 1)
    assert.isTrue(trx.insert.calledTimes() === 1)
  })

  test('attachExam lança 404 quando o exame não existe', async ({ assert }) => {
    mockProfessionalFound()
    examModel.query.mockImplementation(() => createQueryBuilderMock({ firstResult: null }))

    await expectError(
      assert,
      () => service.attachExam(PROFESSIONAL_ID, { exam_id: examId() }, CLINIC_ID),
      { status: 404, message: 'Exam not found' }
    )
    assert.isTrue(trx.insert.calledTimes() === 0)
  })

  test('attachExam lança 409 quando o vínculo já existe', async ({ assert }) => {
    mockProfessionalFound()
    trx.client.query.mockImplementation(() => createQueryBuilderMock({ firstResult: {} }))
    examModel.query.mockImplementation(() => createQueryBuilderMock({ firstResult: {} }))

    await expectError(
      assert,
      () => service.attachExam(PROFESSIONAL_ID, { exam_id: examId() }, CLINIC_ID),
      { status: 409, message: 'Exam already linked to professional' }
    )
  })

  test('detachExam remove o vínculo quando ele existe', async ({ assert }) => {
    mockProfessionalFound()
    const id = examId()

    const result = await service.detachExam(PROFESSIONAL_ID, id, CLINIC_ID)

    assert.isTrue(result)
    assert.isTrue(trx.linkQuery.delete.calledTimes() === 1)
  })

  test('detachExam lança 404 quando o vínculo não existe', async ({ assert }) => {
    mockProfessionalFound()
    trx.linkQuery.delete.mockResolvedValue(0 as never)

    await expectError(assert, () => service.detachExam(PROFESSIONAL_ID, examId(), CLINIC_ID), {
      status: 404,
      message: 'Exam link not found',
    })
  })

  test('listProcedures retorna os procedimentos vinculados à clínica', async ({ assert }) => {
    mockProfessionalFound()
    procedureModel.query.mockImplementation(() =>
      createQueryBuilderMock({ result: [createRecordMock({ serialized: serializedProcedure() })] })
    )

    const result = await service.listProcedures(PROFESSIONAL_ID, CLINIC_ID)

    assert.deepEqual(result, [serializedProcedure()])
  })

  test('attachProcedure valida e cria o vínculo', async ({ assert }) => {
    mockProfessionalFound()
    const id = procedureId()
    procedureModel.query.mockImplementation(() =>
      createQueryBuilderMock({
        firstResult: {},
        result: [createRecordMock({ serialized: serializedProcedure({ id }) })],
      })
    )

    const result = await service.attachProcedure(PROFESSIONAL_ID, { procedure_id: id }, CLINIC_ID)

    assert.deepEqual(result, [serializedProcedure({ id })])
    assert.isTrue(attachProcedureValidator.calledTimes() === 1)
    assert.isTrue(trx.insert.calledTimes() === 1)
  })

  test('attachProcedure lança 404 quando o procedimento não está na clínica', async ({
    assert,
  }) => {
    mockProfessionalFound()
    procedureModel.query.mockImplementation(() => createQueryBuilderMock({ firstResult: null }))

    await expectError(
      assert,
      () => service.attachProcedure(PROFESSIONAL_ID, { procedure_id: procedureId() }, CLINIC_ID),
      { status: 404, message: 'Procedure not found' }
    )
  })

  test('attachProcedure lança 409 quando o vínculo já existe', async ({ assert }) => {
    mockProfessionalFound()
    trx.client.query.mockImplementation(() => createQueryBuilderMock({ firstResult: {} }))
    procedureModel.query.mockImplementation(() => createQueryBuilderMock({ firstResult: {} }))

    await expectError(
      assert,
      () => service.attachProcedure(PROFESSIONAL_ID, { procedure_id: procedureId() }, CLINIC_ID),
      { status: 409, message: 'Procedure already linked to professional' }
    )
  })

  test('detachProcedure lança 404 quando o vínculo não existe', async ({ assert }) => {
    mockProfessionalFound()
    trx.linkQuery.delete.mockResolvedValue(0 as never)

    await expectError(
      assert,
      () => service.detachProcedure(PROFESSIONAL_ID, procedureId(), CLINIC_ID),
      { status: 404, message: 'Procedure link not found' }
    )
  })

  test('detachProcedure remove o vínculo quando ele existe', async ({ assert }) => {
    mockProfessionalFound()
    const id = procedureId()

    const result = await service.detachProcedure(PROFESSIONAL_ID, id, CLINIC_ID)

    assert.isTrue(result)
    assert.isTrue(trx.linkQuery.delete.calledTimes() === 1)
  })

  test('create exige contexto de clínica', async ({ assert }) => {
    await expectError(assert, () => service.create(professionalPayload()), {
      status: 403,
      message: 'Clinic context required',
    })
  })

  test('create cadastra o profissional e o vínculo com a clínica', async ({ assert }) => {
    professionalModel.query.mockImplementation(() => createQueryBuilderMock({ firstResult: null }))
    const record = createRecordMock({ attributes: { id: PROFESSIONAL_ID } })
    professionalModel.create.mockImplementation(async () => record)

    const result = await service.create(professionalPayload(), CLINIC_ID)

    assert.equal(result.id, PROFESSIONAL_ID)
    assert.isTrue(transaction.calledTimes() === 1)
    assert.isTrue(trx.insert.calledTimes() === 1)
  })

  test('read aplica os preloads padrão e o filtro da clínica', async ({ assert }) => {
    const builder = createQueryBuilderMock({
      firstResult: createRecordMock({ serialized: { id: PROFESSIONAL_ID } }),
    })
    professionalModel.query.mockImplementation(() => builder)

    await service.read(PROFESSIONAL_ID, [], CLINIC_ID)

    assert.isTrue(builder.preload.calledWith('exams'))
    assert.isTrue(builder.preload.calledWith('procedures'))
    assert.isTrue(builder.whereExists.calledTimes() === 1)
  })

  test('delete aplica soft delete para profissionais', async ({ assert }) => {
    const record = createRecordMock({ attributes: { id: PROFESSIONAL_ID } })
    professionalModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: record })
    )

    await service.delete(PROFESSIONAL_ID, CLINIC_ID)

    assert.isTrue(record.delete.calledTimes() === 0)
    assert.isTrue(record.save.calledTimes() === 1)
  })
})
