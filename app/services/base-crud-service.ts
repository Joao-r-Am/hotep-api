import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import type {
  LucidModel,
  LucidRow,
  ModelObject,
  ModelQueryBuilderContract,
} from '@adonisjs/lucid/types/model'
import type { StrictValues } from '@adonisjs/lucid/types/querybuilder'
import {
  CompiledValidator,
  CrudListOptions,
  CrudListResult,
  CrudResourceConfig,
  CrudServiceError,
  TenantDatabase,
} from '../interfaces/base-crud.interface.js'
import type { SelectListOptions } from '../interfaces/select.interface.js'
import { applyClinicLinkScope, attachClinicLink } from '../utils/tenant_scope.js'
import { applyProfessionalRelation, applySelectSearch } from '../utils/select_query.js'

export default class BaseCrudService {
  constructor(protected readonly config: CrudResourceConfig) {}

  private get database(): TenantDatabase {
    return this.config.db ?? (db as unknown as TenantDatabase)
  }

  protected requireClinicId(clinicId?: string): string {
    if (!this.config.tenant) {
      return ''
    }

    if (!clinicId) {
      throw {
        message: 'Clinic context required',
        status: 403,
      } satisfies CrudServiceError
    }

    return clinicId
  }

  async create(payload: Record<string, unknown>, clinicId?: string): Promise<ModelObject> {
    const validated = await this.validatePayload(this.config.createValidator, payload)

    if (this.config.tenant) {
      const scope = this.requireClinicId(clinicId)
      const sanitized = this.withoutClinicId(validated)

      await this.ensureUniqueFields(sanitized, undefined, scope)

      const record = await this.createWithTenantLink(sanitized, scope)
      return record.serialize()
    }

    await this.ensureUniqueFields(validated)

    const record = await this.config.model.create(validated)
    return record.serialize()
  }

  async read(
    id: string,
    requestedPreloads: string[] = [],
    clinicId?: string
  ): Promise<ModelObject> {
    const defaultPreloads = this.config.defaultReadPreloads ?? []
    const record = await this.findByIdOrFail(
      id,
      [...defaultPreloads, ...requestedPreloads],
      clinicId
    )

    return record.serialize()
  }

  async list(
    { page, limit, preloads }: CrudListOptions,
    clinicId?: string
  ): Promise<CrudListResult> {
    const query = this.buildBaseQuery(clinicId).orderBy(this.config.orderBy ?? 'created_at', 'desc')

    for (const preload of preloads) {
      query.preload(preload as never)
    }

    const paginator = await query.paginate(page, limit)

    return {
      data: paginator.all().map((record) => record.serialize()),
      meta: paginator.getMeta(),
    }
  }

  async listForSelect(
    { q, professionalId, ids, order = 'recent', page, limit }: SelectListOptions,
    clinicId?: string
  ): Promise<ModelObject[]> {
    const [orderColumn, orderDirection] =
      order === 'name' ? (['name', 'asc'] as const) : (['created_at', 'desc'] as const)

    const query = this.buildBaseQuery(clinicId)
      .orderBy(orderColumn, orderDirection)
      .limit(limit)
      .offset((page - 1) * limit)

    if (ids?.length) {
      query.whereIn('id', ids)
    }

    const select = this.config.select
    applySelectSearch(query, q, select?.searchableColumns ?? [])
    applyProfessionalRelation(
      query,
      select?.professionalRelation,
      this.config.model.table,
      professionalId,
      clinicId
    )

    const records = await query
    return records.map((record) => record.serialize())
  }

  async update(
    id: string,
    payload: Record<string, unknown>,
    clinicId?: string
  ): Promise<ModelObject> {
    const record = await this.findByIdOrFail(id, [], clinicId)
    const validated = await this.validatePayload(this.config.updateValidator, payload)
    const sanitized = this.config.tenant ? this.withoutClinicId(validated) : validated

    await this.ensureUniqueFields(sanitized, id, clinicId)

    record.merge(sanitized)
    await record.save()

    return record.serialize()
  }

  async delete(id: string, clinicId?: string): Promise<boolean> {
    const record = await this.findByIdOrFail(id, [], clinicId)

    if (this.config.softDeleteColumn) {
      record.merge({ [this.config.softDeleteColumn]: DateTime.now() })
      await record.save()
      return true
    }

    await record.delete()
    return true
  }

  protected buildBaseQuery(clinicId?: string): ModelQueryBuilderContract<LucidModel, LucidRow> {
    const query = this.config.model.query()

    if (this.config.softDeleteColumn) {
      query.whereNull(this.config.softDeleteColumn)
    }

    if (this.config.tenant) {
      const scope = this.requireClinicId(clinicId)
      applyClinicLinkScope(query, this.config.tenant, this.config.model.table, scope)
    }

    return query
  }

  protected async findByIdOrFail(
    id: string,
    preloads: string[] = [],
    clinicId?: string
  ): Promise<LucidRow> {
    const query = this.buildBaseQuery(clinicId).where('id', id)

    for (const preload of [...new Set(preloads)]) {
      query.preload(preload as never)
    }

    const record = await query.first()

    if (!record) {
      throw { message: this.config.notFoundMessage, status: 404 } satisfies CrudServiceError
    }

    return record
  }

  private withoutClinicId(payload: Record<string, unknown>): Record<string, unknown> {
    const { clinic_id: _clinicId, ...rest } = payload
    return rest
  }

  protected async createWithTenantLink(
    payload: Record<string, unknown>,
    clinicId: string
  ): Promise<LucidRow> {
    const tenant = this.config.tenant!

    return this.database.transaction(async (trx) => {
      const record = (await this.config.model.create(payload, { client: trx })) as LucidRow
      await attachClinicLink(trx, tenant, String((record as any).id), clinicId)
      return record
    })
  }

  private async validatePayload(
    validator: CompiledValidator | undefined,
    payload: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!validator) {
      return payload
    }

    return validator.validate(payload)
  }

  private async ensureUniqueFields(
    payload: Record<string, unknown>,
    currentId?: string,
    clinicId?: string
  ) {
    for (const uniqueField of this.config.uniqueFields ?? []) {
      const value = payload[uniqueField.field]

      if (value === undefined || value === null) {
        continue
      }

      const query = this.buildBaseQuery(clinicId).where(uniqueField.field, value as StrictValues)

      if (currentId) {
        query.whereNot('id', currentId)
      }

      const existing = await query.first()

      if (existing) {
        throw { message: uniqueField.message, status: 409 } satisfies CrudServiceError
      }
    }
  }
}
