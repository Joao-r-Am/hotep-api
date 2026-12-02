import type { HttpContext } from '@adonisjs/core/http'
import { inject } from '@adonisjs/core'
import logger from '@adonisjs/core/services/logger'
import ProceduresService from '#services/procedures-services'
import { parsePagination, parsePreloads } from '../utils/crud-query.js'
import { handleHttpError } from '../utils/http-error.js'
import { requirePermission } from '../utils/access_context.js'

const ALLOWED_PRELOADS = ['professionals', 'appointments']

@inject()
export default class ProceduresController {
  constructor(private proceduresService: ProceduresService) {}

  async create(ctx: HttpContext) {
    const { request, response } = ctx

    try {
      requirePermission(ctx, 'procedures.write')
      const clinicId = ctx.accessContext?.clinicId
      const procedure = await this.proceduresService.create(request.body(), clinicId)
      logger.info({ entity: 'procedure', id: procedure.id }, 'success.procedures.created')
      return response.status(201).json(procedure)
    } catch (error) {
      return handleHttpError(response, error, 'procedures')
    }
  }

  async read(ctx: HttpContext) {
    const { request, response } = ctx

    try {
      requirePermission(ctx, 'procedures.read')
      const clinicId = ctx.accessContext?.clinicId
      const preloads = parsePreloads(request.input('preload'), ALLOWED_PRELOADS)
      const procedure = await this.proceduresService.read(request.param('id'), preloads, clinicId)
      logger.info({ entity: 'procedure', id: request.param('id') }, 'success.procedures.fetched')
      return response.status(200).json(procedure)
    } catch (error) {
      return handleHttpError(response, error, 'procedures')
    }
  }

  async list(ctx: HttpContext) {
    const { request, response } = ctx

    try {
      requirePermission(ctx, 'procedures.read')
      const clinicId = ctx.accessContext?.clinicId
      const pagination = parsePagination({
        page: request.input('page'),
        limit: request.input('limit'),
      })
      const preloads = parsePreloads(request.input('preload'), ALLOWED_PRELOADS)
      const procedures = await this.proceduresService.list({ ...pagination, preloads }, clinicId)
      logger.info({ entity: 'procedure', ...pagination }, 'success.procedures.listed')
      return response.status(200).json(procedures)
    } catch (error) {
      return handleHttpError(response, error, 'procedures')
    }
  }

  async update(ctx: HttpContext) {
    const { request, response } = ctx

    try {
      requirePermission(ctx, 'procedures.write')
      const clinicId = ctx.accessContext?.clinicId
      const procedure = await this.proceduresService.update(
        request.param('id'),
        request.body(),
        clinicId
      )
      logger.info({ entity: 'procedure', id: request.param('id') }, 'success.procedures.updated')
      return response.status(200).json(procedure)
    } catch (error) {
      return handleHttpError(response, error, 'procedures')
    }
  }

  async delete(ctx: HttpContext) {
    const { request, response } = ctx

    try {
      requirePermission(ctx, 'procedures.write')
      const clinicId = ctx.accessContext?.clinicId
      await this.proceduresService.delete(request.param('id'), clinicId)
      logger.info({ entity: 'procedure', id: request.param('id') }, 'success.procedures.deleted')
      return response.status(200).json({ message: 'Procedure deleted successfully' })
    } catch (error) {
      return handleHttpError(response, error, 'procedures')
    }
  }
}
