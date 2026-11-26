import type { HttpContext } from '@adonisjs/core/http'
import { inject } from '@adonisjs/core'
import logger from '@adonisjs/core/services/logger'
import ScheduleSlotsService from '#services/schedule-slots-services'
import { parsePagination, parsePreloads } from '../utils/crud-query.js'
import { handleHttpError } from '../utils/http-error.js'
import { requirePermission } from '../utils/access_context.js'

const ALLOWED_PRELOADS = ['professional', 'appointments']

@inject()
export default class ScheduleSlotsController {
  constructor(private scheduleSlotsService: ScheduleSlotsService) {}

  async create(ctx: HttpContext) {
    const { request, response } = ctx

    try {
      requirePermission(ctx, 'schedule.write')
      const clinicId = ctx.accessContext?.clinicId
      const scheduleSlot = await this.scheduleSlotsService.create(request.body(), clinicId)
      logger.info({ entity: 'scheduleSlot', id: scheduleSlot.id }, 'success.schedule_slots.created')
      return response.status(201).json(scheduleSlot)
    } catch (error) {
      return handleHttpError(response, error, 'schedule_slots')
    }
  }

  async read(ctx: HttpContext) {
    const { request, response } = ctx

    try {
      requirePermission(ctx, 'schedule.read')
      const clinicId = ctx.accessContext?.clinicId
      const preloads = parsePreloads(request.input('preload'), ALLOWED_PRELOADS)
      const scheduleSlot = await this.scheduleSlotsService.read(
        request.param('id'),
        preloads,
        clinicId
      )
      logger.info(
        { entity: 'scheduleSlot', id: request.param('id') },
        'success.schedule_slots.fetched'
      )
      return response.status(200).json(scheduleSlot)
    } catch (error) {
      return handleHttpError(response, error, 'schedule_slots')
    }
  }

  async list(ctx: HttpContext) {
    const { request, response } = ctx

    try {
      requirePermission(ctx, 'schedule.read')
      const clinicId = ctx.accessContext?.clinicId
      const pagination = parsePagination({
        page: request.input('page'),
        limit: request.input('limit'),
      })
      const preloads = parsePreloads(request.input('preload'), ALLOWED_PRELOADS)
      const scheduleSlots = await this.scheduleSlotsService.list(
        { ...pagination, preloads },
        clinicId
      )
      logger.info({ entity: 'scheduleSlot', ...pagination }, 'success.schedule_slots.listed')
      return response.status(200).json(scheduleSlots)
    } catch (error) {
      return handleHttpError(response, error, 'schedule_slots')
    }
  }

  async update(ctx: HttpContext) {
    const { request, response } = ctx

    try {
      requirePermission(ctx, 'schedule.write')
      const clinicId = ctx.accessContext?.clinicId
      const scheduleSlot = await this.scheduleSlotsService.update(
        request.param('id'),
        request.body(),
        clinicId
      )
      logger.info(
        { entity: 'scheduleSlot', id: request.param('id') },
        'success.schedule_slots.updated'
      )
      return response.status(200).json(scheduleSlot)
    } catch (error) {
      return handleHttpError(response, error, 'schedule_slots')
    }
  }

  async delete(ctx: HttpContext) {
    const { request, response } = ctx

    try {
      requirePermission(ctx, 'schedule.write')
      const clinicId = ctx.accessContext?.clinicId
      await this.scheduleSlotsService.delete(request.param('id'), clinicId)
      logger.info(
        { entity: 'scheduleSlot', id: request.param('id') },
        'success.schedule_slots.deleted'
      )
      return response.status(200).json({ message: 'Schedule slot deleted successfully' })
    } catch (error) {
      return handleHttpError(response, error, 'schedule_slots')
    }
  }
}
