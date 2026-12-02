import type { LucidModel, LucidRow, ModelQueryBuilderContract } from '@adonisjs/lucid/types/model'
import type { CrudServiceError } from '../interfaces/base-crud.interface.js'
import type { SelectProfessionalRelation } from '../interfaces/select.interface.js'

type SelectQueryBuilder = ModelQueryBuilderContract<LucidModel, LucidRow>

export function escapeLikeValue(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&')
}

export function applySelectSearch(
  query: SelectQueryBuilder,
  search: string | undefined,
  columns: string[]
): void {
  const needle = search?.trim()

  if (!needle || columns.length === 0) {
    return
  }

  const pattern = `%${escapeLikeValue(needle)}%`

  query.where((builder) => {
    columns.forEach((column, index) => {
      if (index === 0) {
        builder.whereILike(column, pattern)
      } else {
        builder.orWhereILike(column, pattern)
      }
    })
  })
}

export function applyProfessionalRelation(
  query: SelectQueryBuilder,
  relation: SelectProfessionalRelation | undefined,
  entityTable: string,
  professionalId: string | undefined,
  clinicId: string | undefined
): void {
  if (!relation || !professionalId) {
    return
  }

  if (!clinicId) {
    throw {
      message: 'Clinic context required',
      status: 403,
    } satisfies CrudServiceError
  }

  query.whereExists((subquery: any) => {
    subquery
      .from(relation.table)
      .whereColumn(`${relation.table}.${relation.entityForeignKey}`, `${entityTable}.id`)
      .where(`${relation.table}.professional_id`, professionalId)
      .where(`${relation.table}.clinic_id`, clinicId)
  })
}
