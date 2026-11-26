import Appointment from '#models/AppointmentModel';
import Exam from '#models/ExamModel';
import Patient from '#models/PatientModel';
import Procedure from '#models/ProcedureModel';
import Professional from '#models/ProfessionalModel';
import ScheduleSlot from '#models/ScheduleSlotModel';
import BaseCrudService from './base-crud-service.js';
import type { CrudListOptions, CrudResourceConfig } from '../interfaces/base-crud.interface.js';
import { createAppointmentValidator, updateAppointmentValidator } from '#validators/clinical';

export type AppointmentsServiceDeps = Partial<
  Pick<CrudResourceConfig, 'model' | 'createValidator' | 'updateValidator' | 'db'> & {
    patientModel: any;
    professionalModel: any;
    examModel: any;
    procedureModel: any;
    scheduleSlotModel: any;
  }
>;

export default class AppointmentsService extends BaseCrudService {
  private readonly patientModel: any;
  private readonly professionalModel: any;
  private readonly examModel: any;
  private readonly procedureModel: any;
  private readonly scheduleSlotModel: any;

  constructor(deps: AppointmentsServiceDeps = {}) {
    super({
      model: deps.model ?? Appointment,
      notFoundMessage: 'Appointment not found',
      softDeleteColumn: 'deleted_at',
      createValidator: deps.createValidator ?? createAppointmentValidator,
      updateValidator: deps.updateValidator ?? updateAppointmentValidator,
      defaultReadPreloads: ['patient', 'professional', 'exam', 'procedure', 'scheduleSlot'],
      tenant: { table: 'appointments_clinics', entityForeignKey: 'appointment_id' },
      db: deps.db,
    });

    this.patientModel = deps.patientModel ?? Patient;
    this.professionalModel = deps.professionalModel ?? Professional;
    this.examModel = deps.examModel ?? Exam;
    this.procedureModel = deps.procedureModel ?? Procedure;
    this.scheduleSlotModel = deps.scheduleSlotModel ?? ScheduleSlot;
  }

  override async list({ page, limit, preloads, filters }: CrudListOptions, clinicId?: string) {
    const scope = this.requireClinicId(clinicId);
    const query = this.buildBaseQuery(scope).orderBy(this.config.orderBy ?? 'created_at', 'desc');

    const professionalIds = filters?.professional_ids ?? [];

    if (professionalIds.length > 0) {
      query.whereIn('professional_id', professionalIds);
    }

    if (filters?.date_from) {
      query.where('start_time', '>=', filters.date_from);
    }

    if (filters?.date_to) {
      query.where('start_time', '<=', filters.date_to);
    }

    for (const preload of preloads) {
      query.preload(preload as never);
    }

    const paginator = await query.paginate(page, limit);

    return {
      data: paginator.all().map((record) => record.serialize()),
      meta: paginator.getMeta(),
    };
  }

  override async create(payload: Record<string, unknown>, clinicId?: string) {
    const scope = this.requireClinicId(clinicId);
    const validated = await this.config.createValidator!.validate(payload);
    await this.validateRelations(validated, scope);

    const record: any = await this.createWithTenantLink(validated, scope);
    return this.read(String(record.id), [], scope);
  }

  override async update(id: string, payload: Record<string, unknown>, clinicId?: string) {
    const scope = this.requireClinicId(clinicId);
    const record: any = await this.findByIdOrFail(id, [], scope);
    const validated = await this.config.updateValidator!.validate(payload);
    const mergedPayload = {
      patient_id: validated.patient_id ?? record.patient_id,
      professional_id: validated.professional_id ?? record.professional_id,
      exam_id: validated.exam_id ?? record.exam_id ?? undefined,
      procedure_id: validated.procedure_id ?? record.procedure_id ?? undefined,
      schedule_slot_id: validated.schedule_slot_id ?? record.schedule_slot_id ?? undefined,
    };

    await this.validateRelations(mergedPayload, scope);

    record.merge(validated);
    await record.save();
    return this.read(id, [], scope);
  }

  private async validateRelations(payload: Record<string, unknown>, clinicId: string) {
    const professionalId = String(payload.professional_id);

    await this.ensurePatientExists(String(payload.patient_id), clinicId);
    await this.ensureProfessionalExists(professionalId, clinicId);

    if (payload.exam_id) {
      await this.ensureExamExists(String(payload.exam_id));
      await this.ensureProfessionalExamLink(professionalId, String(payload.exam_id), clinicId);
    }

    if (payload.procedure_id) {
      await this.ensureProcedureExists(String(payload.procedure_id), clinicId);
      await this.ensureProfessionalProcedureLink(professionalId, String(payload.procedure_id), clinicId);
    }

    if (payload.schedule_slot_id) {
      await this.ensureScheduleSlotExists(String(payload.schedule_slot_id), professionalId, clinicId);
    }
  }

  private async ensurePatientExists(id: string, clinicId: string) {
    const patient = await this.patientModel
      .query()
      .where('id', id)
      .whereNull('deleted_at')
      .whereExists((subquery: any) => {
        subquery
          .from('patients_clinics')
          .whereColumn('patients_clinics.patient_id', 'patients.id')
          .where('patients_clinics.clinic_id', clinicId);
      })
      .first();

    if (!patient) {
      throw { message: 'Patient not found', status: 404 };
    }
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
          .where('professionals_clinics.clinic_id', clinicId);
      })
      .first();

    if (!professional) {
      throw { message: 'Professional not found', status: 404 };
    }
  }

  private async ensureExamExists(id: string) {
    const exam = await this.examModel.query().where('id', id).whereNull('deleted_at').first();

    if (!exam) {
      throw { message: 'Exam not found', status: 404 };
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
          .where('procedures_clinics.clinic_id', clinicId);
      })
      .first();

    if (!procedure) {
      throw { message: 'Procedure not found', status: 404 };
    }
  }

  private async ensureProfessionalExamLink(professionalId: string, examId: string, clinicId: string) {
    const link = await this.examModel
      .query()
      .where('id', examId)
      .whereExists((subquery: any) => {
        subquery
          .from('professional_exams_clinics')
          .whereColumn('professional_exams_clinics.exam_id', 'exams.id')
          .where('professional_exams_clinics.professional_id', professionalId)
          .where('professional_exams_clinics.clinic_id', clinicId);
      })
      .first();

    if (!link) {
      throw { message: 'Exam not linked to professional in this clinic', status: 404 };
    }
  }

  private async ensureProfessionalProcedureLink(professionalId: string, procedureId: string, clinicId: string) {
    const link = await this.procedureModel
      .query()
      .where('id', procedureId)
      .whereExists((subquery: any) => {
        subquery
          .from('professional_procedures_clinics')
          .whereColumn('professional_procedures_clinics.procedure_id', 'procedures.id')
          .where('professional_procedures_clinics.professional_id', professionalId)
          .where('professional_procedures_clinics.clinic_id', clinicId);
      })
      .first();

    if (!link) {
      throw { message: 'Procedure not linked to professional in this clinic', status: 404 };
    }
  }

  private async ensureScheduleSlotExists(id: string, professionalId: string, clinicId: string) {
    const scheduleSlot = await this.scheduleSlotModel
      .query()
      .where('id', id)
      .where('professional_id', professionalId)
      .whereExists((subquery: any) => {
        subquery
          .from('schedule_slots_clinics')
          .whereColumn('schedule_slots_clinics.schedule_slot_id', 'schedule_slots.id')
          .where('schedule_slots_clinics.clinic_id', clinicId);
      })
      .first();

    if (!scheduleSlot) {
      throw { message: 'Schedule slot not found for professional', status: 404 };
    }
  }
}
