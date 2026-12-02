import type { ModelObject } from '@adonisjs/lucid/types/model'
import type BaseCrudService from './base-crud-service.js'
import PatientsService from './patients-services.js'
import ProfessionalsService from './professionals-services.js'
import ExamsService from './exams-services.js'
import ProceduresService from './procedures-services.js'
import type { SelectQuery, SelectResource } from '../interfaces/select.interface.js'

export type SelectsServiceDeps = Partial<Record<SelectResource, BaseCrudService>>

export default class SelectsService {
  private readonly services: Record<SelectResource, BaseCrudService>

  constructor(deps: SelectsServiceDeps = {}) {
    this.services = {
      patients: deps.patients ?? new PatientsService(),
      professionals: deps.professionals ?? new ProfessionalsService(),
      exams: deps.exams ?? new ExamsService(),
      procedures: deps.procedures ?? new ProceduresService(),
    }
  }

  async list(query: SelectQuery, clinicId?: string): Promise<ModelObject[]> {
    return this.services[query.resource].listForSelect(
      {
        q: query.q,
        professionalId: query.professional_id,
        ids: query.ids,
        order: query.order,
        page: query.page,
        limit: query.limit,
      },
      clinicId
    )
  }
}
