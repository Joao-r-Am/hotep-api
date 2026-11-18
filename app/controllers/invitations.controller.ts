import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import InvitationsService from '#services/invitations-service'
import logger from '@adonisjs/core/services/logger'
import { sendErrorResponse } from '../utils/api-error.js'

@inject()
export default class InvitationsController {
  constructor(private readonly invitationsService: InvitationsService) {}

  /**
   * Conta: pré-visualização pública do convite pelo token (sem auth).
   * Mostra clínica, papel e quem convidou — para o destinatário decidir
   * antes de se cadastrar/aceitar.
   */
  async preview(ctx: HttpContext) {
    try {
      const result = await this.invitationsService.readPublic(String(ctx.request.param('token')))
      return ctx.response.status(200).json(result)
    } catch (error) {
      return sendErrorResponse(ctx, error)
    }
  }

  /**
   * Conta: aceite do convite pelo destinatário autenticado (usuário novo
   * recém-registrado ou existente). Não exige clínica ativa no token.
   */
  async accept(ctx: HttpContext) {
    try {
      // A checagem de autenticação (401) vive no serviço, que recebe o usuário (nullable).
      const user = ctx.auth?.user
      const result = await this.invitationsService.accept(
        String(ctx.request.param('token')),
        user
          ? {
              user_id: user.user_id,
              email: user.email,
            }
          : null
      )

      logger.info(
        { user_id: user?.user_id, clinic_id: result?.clinic?.id },
        'success.clinics.invitation_accepted'
      )
      return ctx.response.status(200).json(result)
    } catch (error) {
      return sendErrorResponse(ctx, error)
    }
  }
}
