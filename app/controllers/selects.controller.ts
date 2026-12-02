import type { HttpContext } from '@adonisjs/core/http'
import { inject } from '@adonisjs/core'
import SelectsService from '#services/selects_service'
import { selectQueryValidator } from '#validators/selects'
import { parsePagination } from '../utils/crud-query.js'
import { handleHttpError } from '../utils/http-error.js'
import { requirePermission } from '../utils/access_context.js'
import { validateOrThrow } from '../utils/validate-request.js'
import type { SelectResource } from '../interfaces/select.interface.js'

const PERMISSIONS: Partial<Record<SelectResource, string>> = {
  professionals: 'professionals.read',
  patients: 'patients.read',
  procedures: 'procedures.read',
}

@inject()
export default class SelectsController {
  constructor(private selectsService: SelectsService) {}

  async list(ctx: HttpContext) {
    const { request, response } = ctx

    try {
      const query = await validateOrThrow(request, selectQueryValidator)
      const permission = PERMISSIONS[query.resource]

      if (permission) {
        requirePermission(ctx, permission)
      }

      const { page, limit } = parsePagination({
        page: query.page,
        limit: query.limit ?? 100,
      })
      const ids = query.ids
        ?.split(',')
        .map((id) => id.trim())
        .filter(Boolean)

      const data = await this.selectsService.list(
        { ...query, ids, page, limit },
        ctx.accessContext?.clinicId
      )

      return response.status(200).json({ data })
    } catch (error) {
      return handleHttpError(response, error, 'selects')
    }
  }
}
