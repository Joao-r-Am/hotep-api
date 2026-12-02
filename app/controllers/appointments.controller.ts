import type { HttpContext } from '@adonisjs/core/http'
import { inject } from '@adonisjs/core'
import logger from '@adonisjs/core/services/logger'
import AppointmentsService from '#services/appointments-services'
import { parsePagination, parsePreloads } from '../utils/crud-query.js'
import { handleHttpError } from '../utils/http-error.js'
import { requirePermission } from '../utils/access_context.js'

const ALLOWED_PRELOADS = ['patient', 'professional', 'exam', 'procedure', 'scheduleSlot']

@inject()
export default class AppointmentsController {
  constructor(private appointmentsService: AppointmentsService) {}

  async create(ctx: HttpContext) {
    const { request, response } = ctx

    try {
      requirePermission(ctx, 'appointments.write')
      const clinicId = ctx.accessContext?.clinicId
      const appointment = await this.appointmentsService.create(request.body(), clinicId)
      logger.info({ entity: 'appointment', id: appointment.id }, 'success.appointments.created')
      return response.status(201).json(appointment)
    } catch (error) {
      return handleHttpError(response, error, 'appointments')
    }
  }

  async read(ctx: HttpContext) {
    const { request, response } = ctx

    try {
      requirePermission(ctx, 'appointments.read')
      const clinicId = ctx.accessContext?.clinicId
      const preloads = parsePreloads(request.input('preload'), ALLOWED_PRELOADS)
      const appointment = await this.appointmentsService.read(
        request.param('id'),
        preloads,
        clinicId
      )
      logger.info(
        { entity: 'appointment', id: request.param('id') },
        'success.appointments.fetched'
      )
      return response.status(200).json(appointment)
    } catch (error) {
      return handleHttpError(response, error, 'appointments')
    }
  }

  async list(ctx: HttpContext) {
    const { request, response } = ctx

    try {
      requirePermission(ctx, 'appointments.read')
      const clinicId = ctx.accessContext?.clinicId
      const pagination = parsePagination({
        page: request.input('page'),
        limit: request.input('limit'),
      })
      const preloads = parsePreloads(request.input('preload'), ALLOWED_PRELOADS)
      // Normalização de query params é responsabilidade do controller; o
      // service recebe apenas dados puros (sem dependência de HTTP).
      const professionalIdsRaw = request.input('professional_ids')
      const filters = {
        professional_ids: professionalIdsRaw
          ? String(professionalIdsRaw).split(',').filter(Boolean)
          : [],
        date_from: request.input('date_from'),
        date_to: request.input('date_to'),
      }

      const appointments = await this.appointmentsService.list(
        {
          ...pagination,
          preloads,
          filters,
        },
        clinicId
      )
      logger.info({ entity: 'appointment', ...pagination }, 'success.appointments.listed')
      return response.status(200).json(appointments)
    } catch (error) {
      return handleHttpError(response, error, 'appointments')
    }
  }

  async update(ctx: HttpContext) {
    const { request, response } = ctx

    try {
      requirePermission(ctx, 'appointments.write')
      const clinicId = ctx.accessContext?.clinicId
      const appointment = await this.appointmentsService.update(
        request.param('id'),
        request.body(),
        clinicId
      )
      logger.info(
        { entity: 'appointment', id: request.param('id') },
        'success.appointments.updated'
      )
      return response.status(200).json(appointment)
    } catch (error) {
      return handleHttpError(response, error, 'appointments')
    }
  }

  async delete(ctx: HttpContext) {
    const { request, response } = ctx

    try {
      requirePermission(ctx, 'appointments.write')
      const clinicId = ctx.accessContext?.clinicId
      await this.appointmentsService.delete(request.param('id'), clinicId)
      logger.info(
        { entity: 'appointment', id: request.param('id') },
        'success.appointments.deleted'
      )
      return response.status(200).json({ message: 'Appointment deleted successfully' })
    } catch (error) {
      return handleHttpError(response, error, 'appointments')
    }
  }
}
