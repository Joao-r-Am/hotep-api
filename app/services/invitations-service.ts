import Clinic from '#models/ClinicModel'
import ClinicMembership from '#models/ClinicMembershipModel'
import Role from '#models/RoleModel'
import ClinicInvitation from '#models/ClinicInvitationModel'
import db from '@adonisjs/lucid/services/db'
import type { LucidModel } from '@adonisjs/lucid/types/model'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import { createInvitationValidator } from '#validators/clinics'
import { InvitationStatus, MembershipStatus } from '../interfaces/clinic.interface.js'
import { ApiException } from '../utils/api-error.js'
import type { IAccessContext } from '../types/auth.js'
import invitationsQueue from '../queues/clinics/invitations.queue.js'

/** Janela de validade do convite (reemissão no reenvio segue a mesma janela). */
export const INVITATION_EXPIRES_DAYS = 7

export type InvitationsServiceDeps = {
  invitationModel?: LucidModel
  clinicModel?: LucidModel
  membershipModel?: LucidModel
  roleModel?: LucidModel
  createInvitationValidator?: {
    validate(data: Record<string, unknown>): Promise<Record<string, any>>
  }
  db?: {
    transaction: <T>(cb: (client: unknown) => Promise<T>) => Promise<T>
  }
  queue?: { sendInvitation(payload: unknown): Promise<unknown> }
}

export default class InvitationsService {
  private readonly invitationModel: LucidModel
  private readonly clinicModel: LucidModel
  private readonly membershipModel: LucidModel
  private readonly roleModel: LucidModel
  private readonly createInvitationValidator: NonNullable<
    InvitationsServiceDeps['createInvitationValidator']
  >
  private readonly db: NonNullable<InvitationsServiceDeps['db']>
  private readonly queue: NonNullable<InvitationsServiceDeps['queue']>

  constructor(deps: InvitationsServiceDeps = {}) {
    this.invitationModel = deps.invitationModel ?? ClinicInvitation
    this.clinicModel = deps.clinicModel ?? Clinic
    this.membershipModel = deps.membershipModel ?? ClinicMembership
    this.roleModel = deps.roleModel ?? Role
    this.createInvitationValidator = deps.createInvitationValidator ?? createInvitationValidator
    this.db = deps.db ?? db
    this.queue = deps.queue ?? invitationsQueue
  }

  private static hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex')
  }

  private static newToken(): { token: string; tokenHash: string; expiresAt: DateTime } {
    const token = randomBytes(32).toString('hex')
    return {
      token,
      tokenHash: InvitationsService.hashToken(token),
      expiresAt: DateTime.now().plus({ days: INVITATION_EXPIRES_DAYS }),
    }
  }

  private static isExpired(invitation: any): boolean {
    return DateTime.fromJSDate(new Date(invitation.expires_at)) < DateTime.now()
  }

  private serializeInvitation(invitation: any, options: { role?: any; inviter?: any } = {}) {
    return {
      id: String(invitation.id),
      clinic_id: String(invitation.clinic_id),
      email: invitation.email,
      status: invitation.status,
      expires_at:
        invitation.expires_at instanceof DateTime
          ? invitation.expires_at.toISO()
          : invitation.expires_at,
      accepted_at:
        invitation.accepted_at instanceof DateTime
          ? invitation.accepted_at.toISO()
          : (invitation.accepted_at ?? null),
      role: options.role ? { id: String(options.role.id), name: options.role.name } : null,
      invited_by: options.inviter
        ? { id: String(invitation.invited_by), name: options.inviter.name }
        : null,
    }
  }

  private static sendInvitationEmail(
    queue: InvitationsServiceDeps['queue'],
    payload: {
      email: string
      token: string
      expiresAt: unknown
      clinic: any
      role: any
      inviterName: string
    }
  ) {
    void queue?.sendInvitation({
      email: payload.email,
      token: payload.token,
      expires_at:
        payload.expiresAt instanceof DateTime ? payload.expiresAt.toISO() : payload.expiresAt,
      clinic_name: payload.clinic.name,
      role_name: payload.role.name,
      inviter_name: payload.inviterName,
    })
  }

  /**
   * Cria o convite (ou reemite um convite pendente expirado do mesmo e-mail).
   *
   * Regras:
   * - papel convidável: apenas papéis de sistema, exceto `owner`;
   * - privilégio do autor: as permissões do papel concedido devem estar
   *   contidas nas permissões do próprio autor (não se concede mais do
   *   que se administra);
   * - limite de equipe: memberships ativas + convites pendentes não podem
   *   exceder `clinics.max_users`, quando definido;
   * - um único convite pendente por e-mail dentro da mesma clínica.
   */
  async create(
    clinicId: string,
    accessContext: IAccessContext | null,
    payload: Record<string, unknown>,
    inviterName: string
  ): Promise<any> {
    if (!accessContext) {
      throw new ApiException(
        403,
        'CLINIC_CONTEXT_REQUIRED',
        'Requisição sem contexto de clínica.',
        {}
      )
    }
    const body = await this.createInvitationValidator.validate(payload)

    const clinic: any = await this.clinicModel
      .query()
      .where('id', clinicId)
      .whereNull('deleted_at')
      .first()
    if (!clinic) {
      throw new ApiException(404, 'CLINIC_NOT_FOUND', 'Clínica não encontrada.', {})
    }

    const role: any = await this.roleModel
      .query()
      .where('id', body.role_id)
      .whereNull('clinic_id')
      .where('is_system', true)
      .whereNull('deleted_at')
      .preload('permissions' as never)
      .first()

    if (!role) {
      throw new ApiException(404, 'ROLE_NOT_FOUND', 'Papel não encontrado ou não convidável.', {})
    }

    if (role.name === 'owner') {
      throw new ApiException(
        403,
        'ROLE_NOT_INVITABLE',
        'O papel owner não pode ser concedido por convite.',
        {}
      )
    }

    const rolePermissions: string[] = (role.permissions ?? []).map(
      (permission: any) => permission.code
    )
    const authorPermissions = new Set(accessContext.permissions)
    const missing = rolePermissions.filter((code) => !authorPermissions.has(code))
    if (missing.length > 0) {
      throw new ApiException(
        403,
        'ROLE_NOT_ADMINISTRABLE',
        'Você não pode conceder permissões que excedem as suas.',
        {
          permissions: missing,
        }
      )
    }

    // Conta do destinatário já é membro? (membership de usuário com este e-mail)
    const memberships: any[] = await this.membershipModel
      .query()
      .where('clinic_id', clinicId)
      .whereNull('deleted_at')
      .whereNot('status', MembershipStatus.REMOVED)
      .preload('user' as never)

    const targetEmail = String(body.email).toLowerCase()
    const existingMembership = memberships.find(
      (membership: any) =>
        membership.user && String(membership.user.email).toLowerCase() === targetEmail
    )

    if (existingMembership && existingMembership.status === MembershipStatus.ACTIVE) {
      throw new ApiException(409, 'MEMBER_ALREADY_LINKED', 'Usuário já é membro desta clínica.', {})
    }

    if (existingMembership && existingMembership.status === MembershipStatus.SUSPENDED) {
      throw new ApiException(
        409,
        'MEMBER_SUSPENDED',
        'Usuário com vínculo suspenso nesta clínica: reative o vínculo em vez de convidar.',
        {}
      )
    }

    // Convite pendente para o mesmo e-mail (aceito/revogado não bloqueia).
    const emailInvitations: any[] = await this.invitationModel
      .query()
      .where('clinic_id', clinicId)
      .where('email', targetEmail)
      .whereNull('deleted_at')

    const pending = emailInvitations.find(
      (invitation: any) => invitation.status === InvitationStatus.PENDING
    )

    if (pending && !InvitationsService.isExpired(pending)) {
      throw new ApiException(
        409,
        'INVITATION_PENDING',
        'Já existe um convite pendente para este e-mail.',
        {}
      )
    }

    // Limite de equipe: memberships ativas + convites pendentes válidos.
    if (clinic.max_users) {
      const activeCount = memberships.filter(
        (membership: any) => membership.status === MembershipStatus.ACTIVE
      ).length
      const validPendingCount = emailInvitations.filter(
        (invitation: any) =>
          invitation.status === InvitationStatus.PENDING &&
          !InvitationsService.isExpired(invitation)
      ).length
      if (activeCount + validPendingCount >= Number(clinic.max_users)) {
        throw new ApiException(
          403,
          'TEAM_LIMIT_REACHED',
          'Limite de usuários da clínica atingido.',
          {
            max_users: Number(clinic.max_users),
          }
        )
      }
    }

    const issued = InvitationsService.newToken()

    // Convite pendente expirado é reemitido na própria linha (a unicidade
    // parcial de convites pendentes por e-mail impediria criar outra).
    let invitation: any
    if (pending) {
      pending.merge({ token_hash: issued.tokenHash, expires_at: issued.expiresAt })
      await pending.save()
      invitation = pending
    } else {
      invitation = (await this.invitationModel.create({
        id: randomUUID(),
        clinic_id: clinicId,
        email: targetEmail,
        role_id: body.role_id,
        invited_by: accessContext.userId,
        token_hash: issued.tokenHash,
        status: InvitationStatus.PENDING,
        expires_at: issued.expiresAt,
      })) as any
    }

    InvitationsService.sendInvitationEmail(this.queue, {
      email: targetEmail,
      token: issued.token,
      expiresAt: issued.expiresAt,
      clinic,
      role,
      inviterName,
    })

    return this.serializeInvitation(invitation, { role })
  }

  async list(clinicId: string, filters: { status?: string } = {}): Promise<any> {
    let query = this.invitationModel
      .query()
      .where('clinic_id', clinicId)
      .whereNull('deleted_at')
      .orderBy('created_at', 'desc')

    if (filters.status) {
      query = query.where('status', filters.status) as never
    }

    const invitations = await (query as any).preload('role' as never).preload('inviter' as never)

    return {
      data: invitations.map((invitation: any) =>
        this.serializeInvitation(invitation, { role: invitation.role, inviter: invitation.inviter })
      ),
    }
  }

  async revoke(clinicId: string, invitationId: string): Promise<any> {
    const invitation = await this.findInvitation(clinicId, invitationId)

    if (invitation.status === InvitationStatus.ACCEPTED) {
      throw new ApiException(409, 'INVITATION_ALREADY_ACCEPTED', 'Convite já foi aceito.', {})
    }

    if (invitation.status === InvitationStatus.REVOKED) {
      throw new ApiException(409, 'INVITATION_ALREADY_REVOKED', 'Convite já está revogado.', {})
    }

    invitation.merge({ status: InvitationStatus.REVOKED })
    await invitation.save()

    return this.serializeInvitation(invitation, {
      role: invitation.role,
      inviter: invitation.inviter,
    })
  }

  /**
   * Reenvia um convite pendente: reemite o token (uso único permanece
   * garantido) e renova a expiração. Convites aceitos/revogados não
   * podem ser reenviados.
   */
  async resend(clinicId: string, invitationId: string, inviterName: string): Promise<any> {
    const invitation = await this.findInvitation(clinicId, invitationId)

    if (invitation.status !== InvitationStatus.PENDING) {
      throw new ApiException(
        409,
        'INVITATION_NOT_PENDING',
        'Somente convites pendentes podem ser reenviados.',
        {}
      )
    }

    const reissued = InvitationsService.newToken()
    invitation.merge({ token_hash: reissued.tokenHash, expires_at: reissued.expiresAt })
    await invitation.save()

    const clinic: any = await this.clinicModel
      .query()
      .where('id', clinicId)
      .whereNull('deleted_at')
      .first()
    const role: any = invitation.role

    InvitationsService.sendInvitationEmail(this.queue, {
      email: invitation.email,
      token: reissued.token,
      expiresAt: reissued.expiresAt,
      clinic: clinic ?? { name: '' },
      role: role ?? { name: '' },
      inviterName,
    })

    return this.serializeInvitation(invitation, { role, inviter: invitation.inviter })
  }

  /**
   * Pré-visualização pública do convite pelo token bruto (link do e-mail).
   * Não exige autenticação; erros são genéricos para não vazar estado.
   */
  async readPublic(token: string): Promise<any> {
    const invitation: any = await this.invitationModel
      .query()
      .where('token_hash', InvitationsService.hashToken(token))
      .whereNull('deleted_at')
      .preload('clinic' as never)
      .preload('role' as never)
      .preload('inviter' as never)
      .first()

    if (!invitation || invitation.status !== InvitationStatus.PENDING) {
      throw new ApiException(404, 'INVITATION_NOT_FOUND', 'Convite não encontrado.', {})
    }

    if (InvitationsService.isExpired(invitation)) {
      throw new ApiException(410, 'INVITATION_EXPIRED', 'Convite expirado.', {})
    }

    if (!invitation.clinic || invitation.clinic.deleted_at) {
      throw new ApiException(404, 'INVITATION_NOT_FOUND', 'Convite não encontrado.', {})
    }

    return {
      clinic: { name: invitation.clinic.name },
      role: invitation.role ? { name: invitation.role.name } : null,
      invited_by: invitation.inviter ? invitation.inviter.name : null,
      email: invitation.email,
      expires_at:
        invitation.expires_at instanceof DateTime
          ? invitation.expires_at.toISO()
          : invitation.expires_at,
    }
  }

  /**
   * Aceite do convite pelo destinatário autenticado (usuário novo que
   * acabou de se registrar ou usuário existente).
   *
   * Uso único garantido no banco: o aceite é um UPDATE condicional de
   * `pending` → `accepted` dentro da transação; uma segunda tentativa
   * concorrente não encontra mais a linha pendente.
   */
  async accept(token: string, account: { user_id: string; email: string } | null): Promise<any> {
    if (!account) {
      throw new ApiException(401, 'UNAUTHORIZED', 'Usuário não autenticado.', {})
    }

    const invitation: any = await this.invitationModel
      .query()
      .where('token_hash', InvitationsService.hashToken(token))
      .whereNull('deleted_at')
      .preload('clinic' as never)
      .preload('role' as never)
      .first()

    if (!invitation || invitation.status !== InvitationStatus.PENDING) {
      throw new ApiException(404, 'INVITATION_NOT_FOUND', 'Convite não encontrado.', {})
    }

    if (InvitationsService.isExpired(invitation)) {
      throw new ApiException(410, 'INVITATION_EXPIRED', 'Convite expirado.', {})
    }

    if (String(invitation.email).toLowerCase() !== String(account.email).toLowerCase()) {
      throw new ApiException(
        403,
        'INVITATION_EMAIL_MISMATCH',
        'Este convite foi emitido para outro e-mail.',
        {}
      )
    }

    if (!invitation.clinic || invitation.clinic.deleted_at) {
      throw new ApiException(404, 'CLINIC_NOT_FOUND', 'Clínica do convite não encontrada.', {})
    }

    const role: any = invitation.role
    if (!role || role.clinic_id !== null || role.name === 'owner') {
      throw new ApiException(403, 'ROLE_NOT_INVITABLE', 'Papel do convite não é mais válido.', {})
    }

    const existing: any = await this.membershipModel
      .query()
      .where('clinic_id', String(invitation.clinic_id))
      .where('user_id', account.user_id)
      .whereNull('deleted_at')
      .first()

    if (existing && existing.status === MembershipStatus.ACTIVE) {
      throw new ApiException(
        409,
        'MEMBER_ALREADY_LINKED',
        'Usuário já está vinculado a esta clínica.',
        {}
      )
    }

    if (existing && existing.status === MembershipStatus.SUSPENDED) {
      throw new ApiException(
        403,
        'MEMBERSHIP_SUSPENDED',
        'Vínculo do usuário com esta clínica está suspenso.',
        {}
      )
    }

    let membership: any = existing
    const claimedAt = DateTime.now()

    await this.db.transaction(async (client: any) => {
      // Uso único: reivindica o convite de forma condicional antes de
      // materializar a membership. 0 linhas ⇒ convite já consumido.
      const claimed = await client
        .from('clinic_invitations')
        .where('id', invitation.id)
        .where('status', InvitationStatus.PENDING)
        .update({ status: InvitationStatus.ACCEPTED, accepted_at: claimedAt.toSQL() })

      if (!claimed) {
        throw new ApiException(409, 'INVITATION_ALREADY_ACCEPTED', 'Convite já foi aceito.', {})
      }

      if (!membership) {
        membership = (await this.membershipModel.create(
          {
            id: randomUUID(),
            clinic_id: String(invitation.clinic_id),
            user_id: account.user_id,
            status: MembershipStatus.ACTIVE,
          },
          { client }
        )) as any
      } else {
        // Vínculo `removed`: reativa com o papel do convite.
        await client
          .from('clinic_memberships')
          .where('id', membership.id)
          .update({ status: MembershipStatus.ACTIVE })
        membership.status = MembershipStatus.ACTIVE
      }

      const pivotRole: any = await client
        .from('membership_roles')
        .where('membership_id', membership.id)
        .where('role_id', role.id)
        .first()

      if (!pivotRole) {
        await client
          .insertQuery()
          .table('membership_roles')
          .insert({ membership_id: membership.id, role_id: role.id })
      }
    })

    return {
      clinic: invitation.clinic.serialize(),
      membership: { id: String(membership.id), status: membership.status },
      roles: [{ id: String(role.id), name: role.name }],
    }
  }

  private async findInvitation(clinicId: string, invitationId: string): Promise<any> {
    const invitation: any = await this.invitationModel
      .query()
      .where('id', invitationId)
      .where('clinic_id', clinicId)
      .whereNull('deleted_at')
      .preload('role' as never)
      .preload('inviter' as never)
      .first()

    if (!invitation) {
      throw new ApiException(404, 'INVITATION_NOT_FOUND', 'Convite não encontrado.', {})
    }

    return invitation
  }
}
