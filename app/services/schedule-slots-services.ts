import Professional from '#models/ProfessionalModel'
import ScheduleSlot from '#models/ScheduleSlotModel'
import BaseCrudService from './base-crud-service.js'
import type { CrudResourceConfig } from '../interfaces/base-crud.interface.js'
import { createScheduleSlotValidator, updateScheduleSlotValidator } from '#validators/clinical'

export type ScheduleSlotsServiceDeps = Partial<
  Pick<CrudResourceConfig, 'model' | 'createValidator' | 'updateValidator' | 'db'> & {
    professionalModel: any
  }
>

export default class ScheduleSlotsService extends BaseCrudService {
  private readonly professionalModel: any

  constructor(deps: ScheduleSlotsServiceDeps = {}) {
    super({
      model: deps.model ?? ScheduleSlot,
      notFoundMessage: 'Schedule slot not found',
      createValidator: deps.createValidator ?? createScheduleSlotValidator,
      updateValidator: deps.updateValidator ?? updateScheduleSlotValidator,
      defaultReadPreloads: ['professional'],
      tenant: { table: 'schedule_slots_clinics', entityForeignKey: 'schedule_slot_id' },
      db: deps.db,
    })

    this.professionalModel = deps.professionalModel ?? Professional
  }

  override async create(payload: Record<string, unknown>, clinicId?: string) {
    const scope = this.requireClinicId(clinicId)
    const validated = await this.config.createValidator!.validate(payload)
    const professionalId = String(validated.professional_id)

    await this.ensureProfessionalExists(professionalId, scope)
    await this.ensureTimeSlotIsAvailable(professionalId, String(validated.start_time), scope)

    const record = await this.createWithTenantLink(validated, scope)
    return record.serialize()
  }

  override async update(id: string, payload: Record<string, unknown>, clinicId?: string) {
    const scope = this.requireClinicId(clinicId)
    const record: any = await this.findByIdOrFail(id, [], scope)
    const validated = await this.config.updateValidator!.validate(payload)

    const professionalId = String(validated.professional_id ?? record.professional_id)
    const startTime = String(validated.start_time ?? record.start_time)

    await this.ensureProfessionalExists(professionalId, scope)
    await this.ensureTimeSlotIsAvailable(professionalId, startTime, scope, id)

    record.merge(validated)
    await record.save()

    return record.serialize()
  }

  private async ensureProfessionalExists(id: string, clinicId: string) {
    const professional = await this.professionalModel
      .query()
      .where('id', id)
      .whereNull('deleted_at')
      .whereExists((subquery: any) => {
        subquery
          .from('professionals_clinics')
          .whereColumn('professionals_clinics.professional_id', 'professionals.id')
          .where('professionals_clinics.clinic_id', clinicId)
      })
      .first()

    if (!professional) {
      throw { message: 'Professional not found', status: 404 }
    }
  }

  private async ensureTimeSlotIsAvailable(
    professionalId: string,
    startTime: string,
    clinicId: string,
    currentId?: string
  ) {
    const query = this.config.model
      .query()
      .where('professional_id', professionalId)
      .where('start_time', startTime)
      .whereExists((subquery: any) => {
        subquery
          .from('schedule_slots_clinics')
          .whereColumn('schedule_slots_clinics.schedule_slot_id', 'schedule_slots.id')
          .where('schedule_slots_clinics.clinic_id', clinicId)
      })

    if (currentId) {
      query.whereNot('id', currentId)
    }

    const existingSlot = await query.first()

    if (existingSlot) {
      throw {
        message: 'Schedule slot already exists for this professional and start time',
        status: 409,
      }
    }
  }
}
