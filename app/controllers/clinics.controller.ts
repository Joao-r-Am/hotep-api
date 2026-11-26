import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import ClinicsService from '#services/clinics-services'
import InvitationsService from '#services/invitations-service'
import ReceitawsService from '#services/receitaws-service'
import logger from '@adonisjs/core/services/logger'
import { requirePermission } from '../utils/access_context.js'
import { ApiException, sendErrorResponse } from '../utils/api-error.js'

@inject()
export default class ClinicsController {
  constructor(
    private readonly clinicsService: ClinicsService,
    private readonly invitationsService: InvitationsService,
    private readonly receitawsService: ReceitawsService
  ) {}

  private requireUser(ctx: HttpContext) {
    const user = ctx.auth?.user
    if (!user) {
      throw new ApiException(401, 'UNAUTHORIZED', 'Usuário não autenticado.', {})
    }
    return user
  }

  private requireClinicParam(ctx: HttpContext): string {
    const clinicId = String(ctx.request.param('id'))

    if (ctx.accessContext?.clinicId !== clinicId) {
      throw new ApiException(403, 'CLINIC_MISMATCH', 'Clínica diferente da ativa.', {})
    }

    return clinicId
  }

  /**
   * Conta-nível: consulta o CNPJ na Receitaws para preencher o form de
   * criação da clínica (sem exigir clínica ativa).
   */
  async lookupCnpj(ctx: HttpContext) {
    try {
      this.requireUser(ctx)
      const result = await this.receitawsService.lookup(String(ctx.request.param('cnpj')))
      return ctx.response.status(200).json(result)
    } catch (error) {
      logger.warn({ path: ctx.request.url() }, 'error.clinics.cnpj_lookup')
      return sendErrorResponse(ctx, error)
    }
  }

  /**
   * Conta-nível: consulta o CNPJ no banco local. Se a clínica já existe
   * no Medkit, o frontend oferece "vincular-se" em vez de criar.
   */
  async findByCnpj(ctx: HttpContext) {
    try {
      this.requireUser(ctx)
      const result = await this.clinicsService.findLocalByCnpj(String(ctx.request.param('cnpj')))
      return ctx.response.status(200).json(result)
    } catch (error) {
      return sendErrorResponse(ctx, error)
    }
  }

  /**
   * Conta-nível: vincula o usuário logado (member `active` + role operator)
   * a uma clínica existente, sem exigir clínica ativa no token.
   */
  async link(ctx: HttpContext) {
    try {
      const user = this.requireUser(ctx)
      const clinicId = String(ctx.request.param('id'))
      const result = await this.clinicsService.linkUser(clinicId, user.user_id)
      logger.info(
        { user_id: user.user_id, clinic_id: result?.clinic?.id },
        'success.clinics.linked'
      )
      return ctx.response.status(201).json(result)
    } catch (error) {
      return sendErrorResponse(ctx, error)
    }
  }

  async myClinics(ctx: HttpContext) {
    try {
      const user = this.requireUser(ctx)
      const result = await this.clinicsService.listMyClinics(user.user_id)
      return ctx.response.status(200).json(result)
    } catch (error) {
      return sendErrorResponse(ctx, error)
    }
  }

  async create(ctx: HttpContext) {
    try {
      const user = this.requireUser(ctx)
      const result = await this.clinicsService.createClinic(user.user_id, ctx.request.body())
      logger.info(
        { user_id: user.user_id, clinic_id: result?.clinic?.id },
        'success.clinics.created'
      )
      return ctx.response.status(201).json(result)
    } catch (error) {
      return sendErrorResponse(ctx, error)
    }
  }

  async read(ctx: HttpContext) {
    try {
      const user = this.requireUser(ctx)
      const clinicId = String(ctx.request.param('id'))
      const result = await this.clinicsService.readClinic(clinicId, user.user_id)
      return ctx.response.status(200).json(result)
    } catch (error) {
      return sendErrorResponse(ctx, error)
    }
  }

  async members(ctx: HttpContext) {
    try {
      requirePermission(ctx, 'team.read')
      const user = this.requireUser(ctx)
      const clinicId = this.requireClinicParam(ctx)
      const result = await this.clinicsService.listMembers(clinicId, user.user_id)
      return ctx.response.status(200).json(result)
    } catch (error) {
      return sendErrorResponse(ctx, error)
    }
  }

  async roles(ctx: HttpContext) {
    try {
      requirePermission(ctx, 'roles.read')
      const user = this.requireUser(ctx)
      const clinicId = this.requireClinicParam(ctx)
      const result = await this.clinicsService.listRoles(clinicId, user.user_id)
      return ctx.response.status(200).json(result)
    } catch (error) {
      return sendErrorResponse(ctx, error)
    }
  }

  async permissions(ctx: HttpContext) {
    try {
      this.requireUser(ctx)
      const result = await this.clinicsService.listPermissions()
      return ctx.response.status(200).json(result)
    } catch (error) {
      return sendErrorResponse(ctx, error)
    }
  }

  /**
   * Tenant: lista os convites da clínica (team.read).
   */
  async listInvitations(ctx: HttpContext) {
    try {
      requirePermission(ctx, 'team.read')
      const clinicId = this.requireClinicParam(ctx)
      const { status } = ctx.request.qs() as { status?: string }
      const result = await this.invitationsService.list(clinicId, { status })
      return ctx.response.status(200).json(result)
    } catch (error) {
      return sendErrorResponse(ctx, error)
    }
  }

  /**
   * Tenant: cria o convite (team.invite). O privilégio do autor sobre o
   * papel concedido é verificado no serviço, a partir do accessContext.
   */
  async createInvitation(ctx: HttpContext) {
    try {
      requirePermission(ctx, 'team.invite')
      const user = this.requireUser(ctx)
      const clinicId = this.requireClinicParam(ctx)
      const result = await this.invitationsService.create(
        clinicId,
        ctx.accessContext ?? null,
        ctx.request.body(),
        user.name
      )
      logger.info(
        { clinic_id: clinicId, invited_by: user.user_id, email: result?.email },
        'success.clinics.invitation_created'
      )
      return ctx.response.status(201).json(result)
    } catch (error) {
      return sendErrorResponse(ctx, error)
    }
  }

  /**
   * Tenant: reenvia o convite pendente (team.manage).
   */
  async resendInvitation(ctx: HttpContext) {
    try {
      requirePermission(ctx, 'team.manage')
      const user = this.requireUser(ctx)
      const clinicId = this.requireClinicParam(ctx)
      const invitationId = String(ctx.request.param('invitationId'))
      const result = await this.invitationsService.resend(clinicId, invitationId, user.name)
      return ctx.response.status(200).json(result)
    } catch (error) {
      return sendErrorResponse(ctx, error)
    }
  }

  /**
   * Tenant: revoga o convite (team.manage).
   */
  async revokeInvitation(ctx: HttpContext) {
    try {
      requirePermission(ctx, 'team.manage')
      const clinicId = this.requireClinicParam(ctx)
      const invitationId = String(ctx.request.param('invitationId'))
      const result = await this.invitationsService.revoke(clinicId, invitationId)
      logger.info(
        { clinic_id: clinicId, invitation_id: invitationId },
        'success.clinics.invitation_revoked'
      )
      return ctx.response.status(200).json(result)
    } catch (error) {
      return sendErrorResponse(ctx, error)
    }
  }
}
