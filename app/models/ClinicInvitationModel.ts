import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import type { UUID } from 'node:crypto'
import { IClinicInvitation, InvitationStatus } from '../interfaces/clinic.interface.js'
import Clinic from './ClinicModel.js'
import Role from './RoleModel.js'
import User from './UsersModel.js'

export default class ClinicInvitation extends BaseModel implements IClinicInvitation {
  @column({ isPrimary: true })
  declare id: UUID

  @column()
  declare clinic_id: UUID

  @column()
  declare email: string

  @column()
  declare role_id: UUID

  @column()
  declare invited_by: UUID

  @column()
  declare token_hash: string

  @column()
  declare status: InvitationStatus

  @column.dateTime()
  declare expires_at: DateTime

  @column.dateTime()
  declare accepted_at: DateTime | null

  @column.dateTime()
  declare deleted_at: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare created_at: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updated_at: DateTime | null

  @belongsTo(() => Clinic, {
    foreignKey: 'clinic_id',
  })
  declare clinic: BelongsTo<typeof Clinic>

  @belongsTo(() => Role, {
    foreignKey: 'role_id',
  })
  declare role: BelongsTo<typeof Role>

  @belongsTo(() => User, {
    foreignKey: 'invited_by',
  })
  declare inviter: BelongsTo<typeof User>
}
