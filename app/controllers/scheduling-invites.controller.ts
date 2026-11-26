import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import SchedulingInvitesService from '#services/scheduling-invites-service'
import { createSchedulingInviteValidator } from '#validators/scheduling'
import { validateOrThrow } from '../utils/validate-request.js'
import { ApiException, sendErrorResponse } from '../utils/api-error.js'
import { requirePermission } from '../utils/access_context.js'

@inject()
export default class SchedulingInvitesController {
  constructor(private readonly schedulingInvitesService: SchedulingInvitesService) {}

  async create(ctx: HttpContext) {
    try {
      const { request, response } = ctx
      requirePermission(ctx, 'scheduling_invites.write')
      const payload = await validateOrThrow(request, createSchedulingInviteValidator)

      const user = ctx.auth?.user
      if (!user) {
        throw new ApiException(401, 'UNAUTHORIZED', 'Operador não autenticado.', {})
      }

      const invite = await this.schedulingInvitesService.create(
        ctx.accessContext!.clinicId,
        user.user_id,
        payload
      )
      return response.status(201).json(invite)
    } catch (error) {
      return sendErrorResponse(ctx, error)
    }
  }

  async list(ctx: HttpContext) {
    try {
      const { request, response } = ctx
      requirePermission(ctx, 'scheduling_invites.read')
      const clinic_id = request.input('clinic_id')
      const user = ctx.auth?.user

      if (!user) {
        throw new ApiException(401, 'UNAUTHORIZED', 'Operador não autenticado.', {})
      }

      // A regra de autorização (403 para clínica de outro operador) vive no serviço.
      const result = await this.schedulingInvitesService.list(
        ctx.accessContext!.clinicId,
        clinic_id
      )
      return response.status(200).json(result)
    } catch (error) {
      return sendErrorResponse(ctx, error)
    }
  }

  async revoke(ctx: HttpContext) {
    try {
      const { request, response } = ctx
      requirePermission(ctx, 'scheduling_invites.write')
      const id = String(request.param('id'))
      const user = ctx.auth?.user

      if (!user) {
        throw new ApiException(401, 'UNAUTHORIZED', 'Operador não autenticado.', {})
      }

      const result = await this.schedulingInvitesService.revoke(id, ctx.accessContext!.clinicId)
      return response.status(200).json(result)
    } catch (error) {
      return sendErrorResponse(ctx, error)
    }
  }
}
