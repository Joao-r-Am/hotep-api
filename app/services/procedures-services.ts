import BaseCrudService from './base-crud-service.js'
import type { CrudResourceConfig } from '../interfaces/base-crud.interface.js'
import Procedure from '#models/ProcedureModel'
import { createProcedureValidator, updateProcedureValidator } from '#validators/clinical'

export type ProceduresServiceDeps = Partial<
  Pick<CrudResourceConfig, 'model' | 'createValidator' | 'updateValidator' | 'uniqueFields' | 'db'>
>

export default class ProceduresService extends BaseCrudService {
  constructor(deps: ProceduresServiceDeps = {}) {
    super({
      model: deps.model ?? Procedure,
      notFoundMessage: 'Procedure not found',
      softDeleteColumn: 'deleted_at',
      createValidator: deps.createValidator ?? createProcedureValidator,
      updateValidator: deps.updateValidator ?? updateProcedureValidator,
      uniqueFields: deps.uniqueFields ?? [],
      tenant: { table: 'procedures_clinics', entityForeignKey: 'procedure_id' },
      select: {
        searchableColumns: ['name', 'description'],
        professionalRelation: {
          table: 'professional_procedures_clinics',
          entityForeignKey: 'procedure_id',
        },
      },
      db: deps.db,
    })
  }
}
