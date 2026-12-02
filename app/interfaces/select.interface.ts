import type { ModelObject } from '@adonisjs/lucid/types/model'

export type SelectResource = 'professionals' | 'patients' | 'exams' | 'procedures'

export type SelectOrder = 'recent' | 'name'

export type SelectProfessionalRelation = {
  table: string
  entityForeignKey: string
}

export type SelectConfig = {
  searchableColumns: string[]
  professionalRelation?: SelectProfessionalRelation
}

export type SelectQuery = {
  resource: SelectResource
  q?: string
  professional_id?: string
  ids?: string[]
  order?: SelectOrder
  page: number
  limit: number
}

export type SelectListOptions = {
  q?: string
  professionalId?: string
  ids?: string[]
  order?: SelectOrder
  page: number
  limit: number
}

export type SelectResult = {
  data: ModelObject[]
}
