import type { UUID } from 'node:crypto'
import { DateTime } from 'luxon'

export enum MembershipStatus {
  ACTIVE = 'active',
  SUSPENDED = 'suspended',
  REMOVED = 'removed',
}

export interface IClinic {
  id: UUID
  name: string
  email?: string | null
  cnpjf?: string | null
  phone?: string | null
  site_page?: string | null
  logo?: string | null
  max_users?: number | null
  sub_expires_at?: DateTime | null
  created_at?: DateTime
  updated_at?: DateTime | null
  deleted_at?: DateTime | null
}

export interface IClinicMembership {
  id: UUID
  clinic_id: UUID
  user_id: UUID
  status: MembershipStatus
  created_at?: DateTime
  updated_at?: DateTime | null
  deleted_at?: DateTime | null
}

export interface IPermission {
  id: UUID
  code: string
  description: string
  created_at?: DateTime
  updated_at?: DateTime | null
}

export interface IRole {
  id: UUID
  clinic_id?: UUID | null
  name: string
  is_system: boolean
  created_at?: DateTime
  updated_at?: DateTime | null
  deleted_at?: DateTime | null
}

export enum InvitationStatus {
  PENDING = 'pending',
  REVOKED = 'revoked',
  ACCEPTED = 'accepted',
}

export interface IClinicInvitation {
  id: UUID
  clinic_id: UUID
  email: string
  role_id: UUID
  invited_by: UUID
  token_hash: string
  status: InvitationStatus
  expires_at: DateTime
  accepted_at?: DateTime | null
  created_at?: DateTime
  updated_at?: DateTime | null
  deleted_at?: DateTime | null
}
