import Professional from '#models/ProfessionalModel'
import Exam from '#models/ExamModel'
import Procedure from '#models/ProcedureModel'
import db from '@adonisjs/lucid/services/db'
import type { LucidModel } from '@adonisjs/lucid/types/model'
import BaseCrudService from './base-crud-service.js'
import {
  attachProfessionalExamValidator,
  attachProfessionalProcedureValidator,
  createProfessionalValidator,
  updateProfessionalValidator,
} from '#validators/clinical'
import { CrudResourceConfig, TenantDatabase } from '../interfaces/base-crud.interface.js'
import { ProfessionalsServiceDeps } from '../interfaces/professional.interface.js'

const EXAM_LINK = { table: 'professional_exams_clinics', entityForeignKey: 'exam_id' }
const PROCEDURE_LINK = {
  table: 'professional_procedures_clinics',
  entityForeignKey: 'procedure_id',
}

export default class ProfessionalsService extends BaseCrudService {
  private readonly examModel: LucidModel
  private readonly procedureModel: LucidModel
  private readonly attachExamValidator: CrudResourceConfig['createValidator']
  private readonly attachProcedureValidator: CrudResourceConfig['createValidator']
  private readonly pivotDb: TenantDatabase

  constructor(deps: ProfessionalsServiceDeps = {}) {
    super({
      model: deps.model ?? Professional,
      notFoundMessage: 'Professional not found',
      softDeleteColumn: 'deleted_at',
      createValidator: deps.createValidator ?? createProfessionalValidator,
      updateValidator: deps.updateValidator ?? updateProfessionalValidator,
      uniqueFields: deps.uniqueFields ?? [
        { field: 'document', message: 'Professional document already exists' },
      ],
      defaultReadPreloads: ['exams', 'procedures'],
      tenant: { table: 'professionals_clinics', entityForeignKey: 'professional_id' },
      select: {
        searchableColumns: ['name', 'document', 'specialty', 'registration_number'],
      },
      db: deps.db,
    })

    this.examModel = deps.examModel ?? Exam
    this.procedureModel = deps.procedureModel ?? Procedure
    this.attachExamValidator = deps.attachExamValidator ?? attachProfessionalExamValidator
    this.attachProcedureValidator =
      deps.attachProcedureValidator ?? attachProfessionalProcedureValidator
    this.pivotDb = deps.db ?? (db as unknown as TenantDatabase)
  }

  async listExams(id: string, clinicId: string) {
    await this.findByIdOrFail(id, [], clinicId)

    const exams = await this.examModel
      .query()
      .whereNull('exams.deleted_at')
      .whereExists((subquery: any) => {
        subquery
          .from(EXAM_LINK.table)
          .whereColumn(`${EXAM_LINK.table}.exam_id`, 'exams.id')
          .where(`${EXAM_LINK.table}.professional_id`, id)
          .where(`${EXAM_LINK.table}.clinic_id`, clinicId)
      })
      .orderBy('exams.name', 'asc')

    return exams.map((exam: any) => exam.serialize())
  }

  async attachExam(id: string, payload: Record<string, unknown>, clinicId: string) {
    await this.findByIdOrFail(id, [], clinicId)
    const { exam_id } = await this.attachExamValidator!.validate(payload)

    await this.ensureExamExists(String(exam_id))

    const existing = await this.pivotDb.transaction(async (trx) => {
      const found = await trx
        .query()
        .from(EXAM_LINK.table)
        .where('professional_id', id)
        .where('exam_id', exam_id)
        .where('clinic_id', clinicId)
        .first()

      if (found) return found

      await trx
        .insertQuery()
        .table(EXAM_LINK.table)
        .insert({ professional_id: id, exam_id, clinic_id: clinicId })

      return null
    })

    if (existing) {
      throw { message: 'Exam already linked to professional', status: 409 }
    }

    return this.listExams(id, clinicId)
  }

  async detachExam(id: string, examId: string, clinicId: string) {
    await this.findByIdOrFail(id, [], clinicId)

    const deleted = await this.pivotDb.transaction(async (trx) => {
      return trx
        .query()
        .from(EXAM_LINK.table)
        .where('professional_id', id)
        .where('exam_id', examId)
        .where('clinic_id', clinicId)
        .delete()
    })

    if (!deleted) {
      throw { message: 'Exam link not found', status: 404 }
    }

    return true
  }

  async listProcedures(id: string, clinicId: string) {
    await this.findByIdOrFail(id, [], clinicId)

    const procedures = await this.procedureModel
      .query()
      .whereNull('procedures.deleted_at')
      .whereExists((subquery: any) => {
        subquery
          .from(PROCEDURE_LINK.table)
          .whereColumn(`${PROCEDURE_LINK.table}.procedure_id`, 'procedures.id')
          .where(`${PROCEDURE_LINK.table}.professional_id`, id)
          .where(`${PROCEDURE_LINK.table}.clinic_id`, clinicId)
      })
      .orderBy('procedures.name', 'asc')

    return procedures.map((procedure: any) => procedure.serialize())
  }

  async attachProcedure(id: string, payload: Record<string, unknown>, clinicId: string) {
    await this.findByIdOrFail(id, [], clinicId)
    const { procedure_id } = await this.attachProcedureValidator!.validate(payload)

    await this.ensureProcedureExists(String(procedure_id), clinicId)

    const existing = await this.pivotDb.transaction(async (trx) => {
      const found = await trx
        .query()
        .from(PROCEDURE_LINK.table)
        .where('professional_id', id)
        .where('procedure_id', procedure_id)
        .where('clinic_id', clinicId)
        .first()

      if (found) return found

      await trx
        .insertQuery()
        .table(PROCEDURE_LINK.table)
        .insert({ professional_id: id, procedure_id, clinic_id: clinicId })

      return null
    })

    if (existing) {
      throw { message: 'Procedure already linked to professional', status: 409 }
    }

    return this.listProcedures(id, clinicId)
  }

  async detachProcedure(id: string, procedureId: string, clinicId: string) {
    await this.findByIdOrFail(id, [], clinicId)

    const deleted = await this.pivotDb.transaction(async (trx) => {
      return trx
        .query()
        .from(PROCEDURE_LINK.table)
        .where('professional_id', id)
        .where('procedure_id', procedureId)
        .where('clinic_id', clinicId)
        .delete()
    })

    if (!deleted) {
      throw { message: 'Procedure link not found', status: 404 }
    }

    return true
  }

  private async ensureExamExists(id: string) {
    const exam = await this.examModel.query().where('id', id).whereNull('deleted_at').first()

    if (!exam) {
      throw { message: 'Exam not found', status: 404 }
    }
  }

  private async ensureProcedureExists(id: string, clinicId: string) {
    const procedure = await this.procedureModel
      .query()
      .where('id', id)
      .whereNull('deleted_at')
      .whereExists((subquery: any) => {
        subquery
          .from('procedures_clinics')
          .whereColumn('procedures_clinics.procedure_id', 'procedures.id')
          .where('procedures_clinics.clinic_id', clinicId)
      })
      .first()

    if (!procedure) {
      throw { message: 'Procedure not found', status: 404 }
    }
  }
}
