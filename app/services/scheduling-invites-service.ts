import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import SchedulingInvite from '#models/SchedulingInviteModel'
import Patient from '#models/PatientModel'
import Professional from '#models/ProfessionalModel'
import Procedure from '#models/ProcedureModel'
import Exam from '#models/ExamModel'
import { generateSchedulingToken } from '../utils/generate-token.js'
import { ApiException } from '../utils/api-error.js'
import type {
  SchedulingInvitesServiceDeps,
  CreateInvitePayload,
  InviteListItem,
} from '../interfaces/scheduling-invites-service.types.js'

const DEFAULT_EXPIRES_IN_DAYS = 7

/**
 * Gerencia convites de auto-agendamento (uso interno/operador).
 *
 * O convite pertence à clínica ativa via `scheduling_invites_clinics`.
 * Todas as referências (paciente, profissional e procedimentos) precisam
 * estar vinculadas à mesma clínica; exames são globais.
 */
export default class SchedulingInvitesService {
  private readonly inviteModel: any
  private readonly patientModel: any
  private readonly professionalModel: any
  private readonly procedureModel: any
  private readonly examModel: any
  private readonly database: any

  constructor(deps: SchedulingInvitesServiceDeps = {}) {
    this.inviteModel = deps.inviteModel ?? SchedulingInvite
    this.patientModel = deps.patientModel ?? Patient
    this.professionalModel = deps.professionalModel ?? Professional
    this.procedureModel = deps.procedureModel ?? Procedure
    this.examModel = deps.examModel ?? Exam
    this.database = deps.database ?? db
  }

  /**
   * Cria um convite validando as referências informadas e devolve
   * `{ id, token, url, expires_at }`.
   */
  async create(clinicId: string, createdBy: string, payload: CreateInvitePayload) {
    const expiresInDays = payload.expires_in_days ?? DEFAULT_EXPIRES_IN_DAYS

    await this.assertReferencesExist(payload, clinicId)

    const token = generateSchedulingToken()

    const invite = await this.database.transaction(async (trx: any) => {
      const record = await this.inviteModel.create(
        {
          token,
          patient_id: payload.patient_id ?? null,
          professional_id: payload.professional_id ?? null,
          procedure_ids: payload.procedure_ids ?? null,
          exam_ids: payload.exam_ids ?? null,
          expires_at: DateTime.now().plus({ days: expiresInDays }),
          created_by: createdBy,
        },
        { client: trx }
      )

      await trx
        .insertQuery()
        .table('scheduling_invites_clinics')
        .insert({ invite_id: record.id, clinic_id: clinicId })

      return record
    })

    return {
      id: String(invite.id),
      token: invite.token,
      url: this.buildUrl(invite.token),
      expires_at: invite.expires_at.toISO(),
    }
  }

  /**
   * Lista os convites da clínica ativa com o status calculado
   * (`pending | used | expired | revoked`).
   */
  async list(clinicId: string, requestedClinicId?: string): Promise<{ data: InviteListItem[] }> {
    if (requestedClinicId && requestedClinicId !== clinicId) {
      throw new ApiException(
        403,
        'FORBIDDEN',
        'Operador só pode acessar convites da própria clínica.',
        {}
      )
    }

    const invites = await this.inviteModel
      .query()
      .whereExists((subquery: any) => {
        subquery
          .from('scheduling_invites_clinics')
          .whereColumn('scheduling_invites_clinics.invite_id', 'scheduling_invites.id')
          .where('scheduling_invites_clinics.clinic_id', clinicId)
      })
      .orderBy('created_at', 'desc')

    const now = DateTime.now()
    const data: InviteListItem[] = invites.map((invite: any) => {
      const status = this.computeStatus(invite, now)

      return {
        id: String(invite.id),
        token: invite.token,
        url: this.buildUrl(invite.token),
        patient_id: invite.patient_id ?? null,
        professional_id: invite.professional_id ?? null,
        procedure_ids: invite.procedure_ids ?? null,
        exam_ids: invite.exam_ids ?? null,
        expires_at: invite.expires_at.toISO(),
        used_at: invite.used_at?.toISO() ?? null,
        created_by: invite.created_by,
        status,
      }
    })

    return { data }
  }

  /**
   * Revoga um convite (soft delete + expiração imediata).
   */
  async revoke(id: string, clinicId: string): Promise<{ revoked: boolean }> {
    const invite = await this.inviteModel
      .query()
      .where('id', id)
      .whereNull('deleted_at')
      .whereExists((subquery: any) => {
        subquery
          .from('scheduling_invites_clinics')
          .whereColumn('scheduling_invites_clinics.invite_id', 'scheduling_invites.id')
          .where('scheduling_invites_clinics.clinic_id', clinicId)
      })
      .first()

    if (!invite) {
      throw new ApiException(404, 'INVITE_NOT_FOUND', 'Convite não encontrado.', {})
    }

    invite.merge({ expires_at: DateTime.now(), deleted_at: DateTime.now() })
    await invite.save()

    return { revoked: true }
  }

  private computeStatus(invite: any, now: DateTime): InviteListItem['status'] {
    if (invite.deleted_at) return 'revoked'
    if (invite.used_at) return 'used'
    if (invite.expires_at.toMillis() < now.toMillis()) return 'expired'
    return 'pending'
  }

  private buildUrl(token: string): string {
    const frontend_url = process.env.FRONTEND_URL
    return `${frontend_url}/#/to-schedule/${token}`
  }

  private async assertReferencesExist(payload: CreateInvitePayload, clinicId: string) {
    if (payload.patient_id) {
      await this.assertPatientInClinic(payload.patient_id, clinicId)
    }
    if (payload.professional_id) {
      await this.assertProfessionalInClinic(payload.professional_id, clinicId)
    }

    for (const id of payload.procedure_ids ?? []) {
      await this.assertProcedureInClinic(id, clinicId)

      if (payload.professional_id) {
        await this.assertProfessionalProcedureLink(payload.professional_id, id, clinicId)
      }
    }
    for (const id of payload.exam_ids ?? []) {
      await this.assertExamExists(id)

      if (payload.professional_id) {
        await this.assertProfessionalExamLink(payload.professional_id, id, clinicId)
      }
    }
  }

  private async assertPatientInClinic(id: string, clinicId: string) {
    const record = await this.patientModel
      .query()
      .where('id', id)
      .whereNull('deleted_at')
      .whereExists((subquery: any) => {
        subquery
          .from('patients_clinics')
          .whereColumn('patients_clinics.patient_id', 'patients.id')
          .where('patients_clinics.clinic_id', clinicId)
      })
      .first()

    if (!record) {
      throw new ApiException(404, 'INVITE_REFERENCE_INVALID', 'Patient not found', { id })
    }
  }

  private async assertProfessionalInClinic(id: string, clinicId: string) {
    const record = await this.professionalModel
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

    if (!record) {
      throw new ApiException(404, 'INVITE_REFERENCE_INVALID', 'Professional not found', { id })
    }
  }

  private async assertProcedureInClinic(id: string, clinicId: string) {
    const record = await this.procedureModel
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

    if (!record) {
      throw new ApiException(404, 'INVITE_REFERENCE_INVALID', `Procedure not found: ${id}`, {
        id,
      })
    }
  }

  private async assertExamExists(id: string) {
    const record = await this.examModel.query().where('id', id).whereNull('deleted_at').first()

    if (!record) {
      throw new ApiException(404, 'INVITE_REFERENCE_INVALID', `Exam not found: ${id}`, { id })
    }
  }

  private async assertProfessionalProcedureLink(
    professionalId: string,
    procedureId: string,
    clinicId: string
  ) {
    const link = await this.procedureModel
      .query()
      .where('id', procedureId)
      .whereExists((subquery: any) => {
        subquery
          .from('professional_procedures_clinics')
          .whereColumn('professional_procedures_clinics.procedure_id', 'procedures.id')
          .where('professional_procedures_clinics.professional_id', professionalId)
          .where('professional_procedures_clinics.clinic_id', clinicId)
      })
      .first()

    if (!link) {
      throw new ApiException(
        404,
        'INVITE_REFERENCE_INVALID',
        `Procedure not linked to professional: ${procedureId}`,
        { id: procedureId }
      )
    }
  }

  private async assertProfessionalExamLink(
    professionalId: string,
    examId: string,
    clinicId: string
  ) {
    const link = await this.examModel
      .query()
      .where('id', examId)
      .whereExists((subquery: any) => {
        subquery
          .from('professional_exams_clinics')
          .whereColumn('professional_exams_clinics.exam_id', 'exams.id')
          .where('professional_exams_clinics.professional_id', professionalId)
          .where('professional_exams_clinics.clinic_id', clinicId)
      })
      .first()

    if (!link) {
      throw new ApiException(
        404,
        'INVITE_REFERENCE_INVALID',
        `Exam not linked to professional: ${examId}`,
        { id: examId }
      )
    }
  }
}
