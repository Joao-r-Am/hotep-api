import vine from '@vinejs/vine'

export const selectResources = ['professionals', 'patients', 'exams', 'procedures'] as const

export const selectQueryValidator = vine.compile(
  vine.object({
    resource: vine.enum(selectResources),
    q: vine.string().trim().maxLength(100).optional(),
    professional_id: vine.string().uuid().optional(),
    ids: vine.string().trim().optional(),
    order: vine.enum(['recent', 'name']).optional(),
    page: vine.number().positive().withoutDecimals().optional(),
    limit: vine.number().positive().withoutDecimals().max(100).optional(),
  })
)
