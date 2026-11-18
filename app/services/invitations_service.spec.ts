import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import InvitationsService from './invitations-service.js'
import { createQueryBuilderMock } from '../../tests/unit/helpers/mock_query_builder.js'
import { createRecordMock } from '../../tests/unit/helpers/mock_record.js'
import { createModelMock, ModelMock, asLucidModel } from '../../tests/unit/helpers/model_mocks.js'
import { createSpy, SpyFn } from '../../tests/unit/helpers/spy.js'
import { expectError } from '../../tests/unit/helpers/expect_error.js'

const USER_ID = 'user-owner'
const MEMBERSHIP_ID = 'membership-owner'
const CLINIC_ID = 'clinic-1'
const ROLE_ID = '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d'
const AUTHOR_PERMISSIONS = [
  'clinic.read',
  'clinic.update',
  'team.read',
  'team.invite',
  'team.manage',
  'roles.read',
  'roles.manage',
  'patients.read',
  'patients.write',
  'professionals.read',
  'professionals.write',
  'procedures.read',
  'procedures.write',
  'exams.read',
  'schedule.read',
  'schedule.write',
  'appointments.read',
  'appointments.write',
  'scheduling_invites.read',
  'scheduling_invites.write',
  'billing.read',
]

function accessContext(overrides: Record<string, unknown> = {}) {
  return {
    userId: USER_ID,
    clinicId: CLINIC_ID,
    membershipId: MEMBERSHIP_ID,
    roles: [{ id: 'role-owner', name: 'owner' }],
    permissions: AUTHOR_PERMISSIONS,
    ...overrides,
  }
}

function roleRecord(overrides: Record<string, unknown> = {}) {
  return createRecordMock({
    attributes: {
      id: 'role-operator',
      clinic_id: null,
      name: 'operator',
      is_system: true,
      permissions: [
        createRecordMock({ attributes: { id: 'p1', code: 'team.read' } }),
        createRecordMock({ attributes: { id: 'p2', code: 'team.invite' } }),
      ],
      ...overrides,
    },
  })
}

function clinicRecord(overrides: Record<string, unknown> = {}) {
  return createRecordMock({
    attributes: { id: CLINIC_ID, name: 'Clínica X', deleted_at: null, ...overrides },
    serialized: { id: CLINIC_ID, name: 'Clínica X' },
  })
}

function invitationRecord(overrides: Record<string, unknown> = {}) {
  return createRecordMock({
    attributes: {
      id: 'invite-1',
      clinic_id: CLINIC_ID,
      email: 'convidado@exemplo.com',
      role_id: ROLE_ID,
      invited_by: USER_ID,
      token_hash: 'a'.repeat(64),
      status: 'pending',
      expires_at: DateTime.now().plus({ days: 7 }),
      accepted_at: null,
      deleted_at: null,
      ...overrides,
    },
  })
}

test.group('InvitationsService · create', (group) => {
  let invitationModel: ModelMock
  let clinicModel: ModelMock
  let membershipModel: ModelMock
  let roleModel: ModelMock
  let sendInvitation: SpyFn
  let service: InvitationsService

  group.each.setup(() => {
    invitationModel = createModelMock()
    clinicModel = createModelMock()
    membershipModel = createModelMock()
    roleModel = createModelMock()
    sendInvitation = createSpy(async () => {})
    service = new InvitationsService({
      invitationModel: asLucidModel(invitationModel),
      clinicModel: asLucidModel(clinicModel),
      membershipModel: asLucidModel(membershipModel),
      roleModel: asLucidModel(roleModel),
      queue: { sendInvitation } as any,
    })
  })

  test('cria convite pendente com hash de token e enfileira e-mail', async ({ assert }) => {
    clinicModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: clinicRecord() })
    )
    roleModel.query.mockImplementation(() => createQueryBuilderMock({ firstResult: roleRecord() }))
    membershipModel.query.mockImplementation(() => createQueryBuilderMock({ result: [] }))
    invitationModel.query.mockImplementation(() => createQueryBuilderMock({ result: [] }))

    const result = await service.create(
      CLINIC_ID,
      accessContext(),
      { email: 'NOVO@Exemplo.COM', role_id: ROLE_ID },
      'Owner'
    )

    assert.equal(result.email, 'novo@exemplo.com')
    assert.equal(result.status, 'pending')
    assert.equal(result.role.name, 'operator')

    const stored = invitationModel.create.calls[0]!.args[0] as Record<string, unknown>
    assert.equal(stored.clinic_id, CLINIC_ID)
    assert.equal(stored.email, 'novo@exemplo.com')
    assert.equal(stored.invited_by, USER_ID)
    // Só o hash é persistido — token bruto não existe no banco.
    assert.deepEqual(
      Object.keys(stored).filter((key) => key.includes('token')),
      ['token_hash']
    )
    assert.match(String(stored.token_hash), /^[a-f0-9]{64}$/)

    assert.equal(sendInvitation.calledTimes(), 1)
    const emailPayload = sendInvitation.calls[0]!.args[0] as Record<string, unknown>
    assert.equal(emailPayload.email, 'novo@exemplo.com')
    assert.match(String(emailPayload.token), /^[a-f0-9]{64}$/)
    assert.notEqual(emailPayload.token, stored.token_hash)
    assert.equal(emailPayload.clinic_name, 'Clínica X')
  })

  test('lança 404 quando a clínica não existe', async ({ assert }) => {
    clinicModel.query.mockImplementation(() => createQueryBuilderMock({ firstResult: null }))

    await expectError(
      assert,
      () =>
        service.create(
          'inexistente',
          accessContext(),
          { email: 'a@b.com', role_id: ROLE_ID },
          'Owner'
        ),
      { status: 404, code: 'CLINIC_NOT_FOUND' }
    )
    assert.equal(invitationModel.create.calledTimes(), 0)
  })

  test('lança 404 para papel inexistente ou não sistêmico', async ({ assert }) => {
    clinicModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: clinicRecord() })
    )
    roleModel.query.mockImplementation(() => createQueryBuilderMock({ firstResult: null }))

    await expectError(
      assert,
      () =>
        service.create(CLINIC_ID, accessContext(), { email: 'a@b.com', role_id: ROLE_ID }, 'Owner'),
      { status: 404, code: 'ROLE_NOT_FOUND' }
    )
    assert.equal(invitationModel.create.calledTimes(), 0)
  })

  test('não permite convidar para o papel owner', async ({ assert }) => {
    clinicModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: clinicRecord() })
    )
    roleModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: roleRecord({ name: 'owner' }) })
    )

    await expectError(
      assert,
      () =>
        service.create(CLINIC_ID, accessContext(), { email: 'a@b.com', role_id: ROLE_ID }, 'Owner'),
      { status: 403, code: 'ROLE_NOT_INVITABLE' }
    )
    assert.equal(invitationModel.create.calledTimes(), 0)
  })

  test('bloqueia papel com permissões que o autor não administra', async ({ assert }) => {
    clinicModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: clinicRecord() })
    )
    roleModel.query.mockImplementation(() =>
      createQueryBuilderMock({
        firstResult: roleRecord({
          permissions: [
            createRecordMock({ attributes: { id: 'p1', code: 'team.read' } }),
            createRecordMock({ attributes: { id: 'p2', code: 'billing.manage' } }),
          ],
        }),
      })
    )
    membershipModel.query.mockImplementation(() => createQueryBuilderMock({ result: [] }))
    invitationModel.query.mockImplementation(() => createQueryBuilderMock({ result: [] }))

    await expectError(
      assert,
      () =>
        service.create(
          CLINIC_ID,
          accessContext({ permissions: ['team.read', 'team.invite'] }),
          { email: 'a@b.com', role_id: ROLE_ID },
          'Owner'
        ),
      { status: 403, code: 'ROLE_NOT_ADMINISTRABLE' }
    )
    assert.equal(invitationModel.create.calledTimes(), 0)
    assert.equal(sendInvitation.calledTimes(), 0)
  })

  test('bloqueia convite para usuário que já é membro ativo', async ({ assert }) => {
    clinicModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: clinicRecord() })
    )
    roleModel.query.mockImplementation(() => createQueryBuilderMock({ firstResult: roleRecord() }))
    membershipModel.query.mockImplementation(() =>
      createQueryBuilderMock({
        result: [
          createRecordMock({
            attributes: {
              id: 'membership-1',
              status: 'active',
              user: createRecordMock({ attributes: { id: 'u1', email: 'novo@exemplo.com' } }),
            },
          }),
        ],
      })
    )
    invitationModel.query.mockImplementation(() => createQueryBuilderMock({ result: [] }))

    await expectError(
      assert,
      () =>
        service.create(
          CLINIC_ID,
          accessContext(),
          { email: 'novo@exemplo.com', role_id: ROLE_ID },
          'Owner'
        ),
      { status: 409, code: 'MEMBER_ALREADY_LINKED' }
    )
    assert.equal(invitationModel.create.calledTimes(), 0)
  })

  test('bloqueia convite duplicado pendente para o mesmo e-mail', async ({ assert }) => {
    clinicModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: clinicRecord() })
    )
    roleModel.query.mockImplementation(() => createQueryBuilderMock({ firstResult: roleRecord() }))
    membershipModel.query.mockImplementation(() => createQueryBuilderMock({ result: [] }))
    invitationModel.query.mockImplementation(() =>
      createQueryBuilderMock({
        result: [
          invitationRecord({
            email: 'novo@exemplo.com',
            status: 'pending',
            expires_at: DateTime.now().plus({ days: 1 }),
          }),
        ],
      })
    )

    await expectError(
      assert,
      () =>
        service.create(
          CLINIC_ID,
          accessContext(),
          { email: 'novo@exemplo.com', role_id: ROLE_ID },
          'Owner'
        ),
      { status: 409, code: 'INVITATION_PENDING' }
    )
    assert.equal(invitationModel.create.calledTimes(), 0)
  })

  test('reemite convite pendente expirado na mesma linha', async ({ assert }) => {
    const expired = invitationRecord({
      email: 'novo@exemplo.com',
      status: 'pending',
      expires_at: DateTime.now().minus({ days: 1 }),
      role: roleRecord(),
    })
    clinicModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: clinicRecord() })
    )
    roleModel.query.mockImplementation(() => createQueryBuilderMock({ firstResult: roleRecord() }))
    membershipModel.query.mockImplementation(() => createQueryBuilderMock({ result: [] }))
    invitationModel.query.mockImplementation(() => createQueryBuilderMock({ result: [expired] }))

    const result = await service.create(
      CLINIC_ID,
      accessContext(),
      { email: 'novo@exemplo.com', role_id: ROLE_ID },
      'Owner'
    )

    assert.equal(result.id, 'invite-1')
    assert.equal(expired.save.calledTimes(), 1)
    assert.equal(invitationModel.create.calledTimes(), 0)
    assert.equal(sendInvitation.calledTimes(), 1)
  })

  test('bloqueia convite quando o limite de usuários é atingido', async ({ assert }) => {
    clinicModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: clinicRecord({ max_users: 2 }) })
    )
    roleModel.query.mockImplementation(() => createQueryBuilderMock({ firstResult: roleRecord() }))
    membershipModel.query.mockImplementation(() =>
      createQueryBuilderMock({
        result: [
          createRecordMock({
            attributes: {
              status: 'active',
              user: createRecordMock({ attributes: { email: 'm1@x.com' } }),
            },
          }),
          createRecordMock({
            attributes: {
              status: 'active',
              user: createRecordMock({ attributes: { email: 'm2@x.com' } }),
            },
          }),
        ],
      })
    )
    invitationModel.query.mockImplementation(() => createQueryBuilderMock({ result: [] }))

    await expectError(
      assert,
      () =>
        service.create(CLINIC_ID, accessContext(), { email: 'a@b.com', role_id: ROLE_ID }, 'Owner'),
      { status: 403, code: 'TEAM_LIMIT_REACHED' }
    )
    assert.equal(invitationModel.create.calledTimes(), 0)
  })
})

test.group('InvitationsService · revoke/resend', (group) => {
  let clinicModel: ModelMock
  let invitationModel: ModelMock
  let sendInvitation: SpyFn
  let service: InvitationsService

  group.each.setup(() => {
    clinicModel = createModelMock()
    invitationModel = createModelMock()
    sendInvitation = createSpy(async () => {})
    service = new InvitationsService({
      clinicModel: asLucidModel(clinicModel),
      invitationModel: asLucidModel(invitationModel),
      queue: { sendInvitation } as any,
    })
  })

  test('revoga convite pendente', async ({ assert }) => {
    const invitation = invitationRecord()
    invitationModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: invitation })
    )

    const result = await service.revoke(CLINIC_ID, 'invite-1')

    assert.equal(result.status, 'revoked')
    assert.equal(invitation.save.calledTimes(), 1)
  })

  test('não revoga convite já aceito', async ({ assert }) => {
    invitationModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: invitationRecord({ status: 'accepted' }) })
    )

    await expectError(assert, () => service.revoke(CLINIC_ID, 'invite-1'), {
      status: 409,
      code: 'INVITATION_ALREADY_ACCEPTED',
    })
  })

  test('não revoga convite já revogado', async ({ assert }) => {
    invitationModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: invitationRecord({ status: 'revoked' }) })
    )

    await expectError(assert, () => service.revoke(CLINIC_ID, 'invite-1'), {
      status: 409,
      code: 'INVITATION_ALREADY_REVOKED',
    })
  })

  test('lança 404 para convite de outra clínica', async ({ assert }) => {
    invitationModel.query.mockImplementation(() => createQueryBuilderMock({ firstResult: null }))

    await expectError(assert, () => service.revoke(CLINIC_ID, 'invite-1'), {
      status: 404,
      code: 'INVITATION_NOT_FOUND',
    })
  })

  test('reenvio reemite token e renova expiração de convite pendente', async ({ assert }) => {
    const invitation = invitationRecord({
      role: roleRecord(),
      inviter: createRecordMock({ attributes: { name: 'Owner' } }),
    })
    invitationModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: invitation })
    )
    clinicModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: clinicRecord() })
    )

    const result = await service.resend(CLINIC_ID, 'invite-1', 'Owner')

    assert.equal(result.status, 'pending')
    const merged = invitation.merge.calls[0]!.args[0] as Record<string, unknown>
    assert.match(String(merged.token_hash), /^[a-f0-9]{64}$/)
    assert.notEqual(merged.token_hash, 'a'.repeat(64))
    assert.equal(sendInvitation.calledTimes(), 1)
  })

  test('não reenvia convite aceito', async ({ assert }) => {
    invitationModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: invitationRecord({ status: 'accepted' }) })
    )

    await expectError(assert, () => service.resend(CLINIC_ID, 'invite-1', 'Owner'), {
      status: 409,
      code: 'INVITATION_NOT_PENDING',
    })
    assert.equal(sendInvitation.calledTimes(), 0)
  })
})

test.group('InvitationsService · readPublic', (group) => {
  let invitationModel: ModelMock
  let service: InvitationsService

  group.each.setup(() => {
    invitationModel = createModelMock()
    service = new InvitationsService({ invitationModel: asLucidModel(invitationModel) })
  })

  test('retorna dados do convite pendente pelo token', async ({ assert }) => {
    const invitation = invitationRecord({
      clinic: clinicRecord(),
      role: roleRecord(),
      inviter: createRecordMock({ attributes: { name: 'Owner' } }),
    })
    invitationModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: invitation })
    )

    const result = await service.readPublic('token-bruto')

    assert.equal(result.clinic.name, 'Clínica X')
    assert.equal(result.role.name, 'operator')
    assert.equal(result.invited_by, 'Owner')
    assert.isFalse('token_hash' in result)
  })

  test('convite revogado/aceito vira 404 genérico', async ({ assert }) => {
    invitationModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: invitationRecord({ status: 'revoked' }) })
    )

    await expectError(assert, () => service.readPublic('token-bruto'), {
      status: 404,
      code: 'INVITATION_NOT_FOUND',
    })
  })

  test('convite expirado responde 410', async ({ assert }) => {
    invitationModel.query.mockImplementation(() =>
      createQueryBuilderMock({
        firstResult: invitationRecord({ expires_at: DateTime.now().minus({ days: 1 }) }),
      })
    )

    await expectError(assert, () => service.readPublic('token-bruto'), {
      status: 410,
      code: 'INVITATION_EXPIRED',
    })
  })

  test('clínica removida invalida o convite', async ({ assert }) => {
    invitationModel.query.mockImplementation(() =>
      createQueryBuilderMock({
        firstResult: invitationRecord({ clinic: clinicRecord({ deleted_at: DateTime.now() }) }),
      })
    )

    await expectError(assert, () => service.readPublic('token-bruto'), {
      status: 404,
      code: 'INVITATION_NOT_FOUND',
    })
  })
})

test.group('InvitationsService · accept', (group) => {
  let invitationModel: ModelMock
  let membershipModel: ModelMock
  let transactionSpy: any
  let trxInsert: any
  let trxBuilders: Record<string, any>
  let service: InvitationsService

  group.each.setup(() => {
    invitationModel = createModelMock()
    membershipModel = createModelMock()
    trxInsert = createSpy(async () => {})
    trxBuilders = {
      clinic_invitations: createQueryBuilderMock(),
      clinic_memberships: createQueryBuilderMock(),
      membership_roles: createQueryBuilderMock(),
    }
    transactionSpy = createSpy(async (callback: (client: any) => Promise<unknown>) =>
      callback({
        from: (table: string) => trxBuilders[table],
        insertQuery: () => ({ table: () => ({ insert: trxInsert }) }),
      })
    )
    service = new InvitationsService({
      invitationModel: asLucidModel(invitationModel),
      membershipModel: asLucidModel(membershipModel),
      db: { transaction: transactionSpy } as any,
    })
  })

  function pendingInvitation(overrides: Record<string, unknown> = {}) {
    return invitationRecord({
      clinic: clinicRecord(),
      role: roleRecord(),
      ...overrides,
    })
  }

  test('aceita convite: reivindica, cria membership e concede papel em transação', async ({
    assert,
  }) => {
    invitationModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: pendingInvitation() })
    )
    membershipModel.query.mockImplementation(() => createQueryBuilderMock({ firstResult: null }))
    trxBuilders.membership_roles = createQueryBuilderMock({ firstResult: null })

    const result = await service.accept('token-bruto', {
      user_id: USER_ID,
      email: 'convidado@exemplo.com',
    })

    assert.equal(result.membership.status, 'active')
    assert.deepEqual(
      result.roles.map((role: any) => role.name),
      ['operator']
    )
    assert.equal(transactionSpy.calledTimes(), 1)

    // Uso único: UPDATE condicional pending → accepted.
    const claimUpdate = trxBuilders.clinic_invitations.update.calls[0]!.args[0] as Record<
      string,
      unknown
    >
    assert.equal(claimUpdate.status, 'accepted')

    const membershipPayload = membershipModel.create.calls[0]!.args[0] as Record<string, unknown>
    assert.equal(membershipPayload.clinic_id, CLINIC_ID)
    assert.equal(membershipPayload.user_id, USER_ID)
    assert.equal(membershipPayload.status, 'active')

    assert.deepEqual(trxInsert.calls[0]!.args[0], {
      membership_id: result.membership.id,
      role_id: 'role-operator',
    })
  })

  test('reuso do token não reivindica convite (uso único)', async ({ assert }) => {
    invitationModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: pendingInvitation() })
    )
    membershipModel.query.mockImplementation(() => createQueryBuilderMock({ firstResult: null }))
    trxBuilders.clinic_invitations = createQueryBuilderMock()
    trxBuilders.clinic_invitations.update.mockResolvedValue(0)

    await expectError(
      assert,
      () => service.accept('token-bruto', { user_id: USER_ID, email: 'convidado@exemplo.com' }),
      { status: 409, code: 'INVITATION_ALREADY_ACCEPTED' }
    )
    assert.equal(membershipModel.create.calledTimes(), 0)
    assert.equal(trxInsert.calledTimes(), 0)
  })

  test('e-mail divergente do convite é rejeitado', async ({ assert }) => {
    invitationModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: pendingInvitation() })
    )

    await expectError(
      assert,
      () => service.accept('token-bruto', { user_id: USER_ID, email: 'outro@exemplo.com' }),
      { status: 403, code: 'INVITATION_EMAIL_MISMATCH' }
    )
    assert.equal(transactionSpy.calledTimes(), 0)
  })

  test('convite expirado responde 410', async ({ assert }) => {
    invitationModel.query.mockImplementation(() =>
      createQueryBuilderMock({
        firstResult: pendingInvitation({ expires_at: DateTime.now().minus({ days: 1 }) }),
      })
    )

    await expectError(
      assert,
      () => service.accept('token-bruto', { user_id: USER_ID, email: 'convidado@exemplo.com' }),
      { status: 410, code: 'INVITATION_EXPIRED' }
    )
    assert.equal(transactionSpy.calledTimes(), 0)
  })

  test('convite já aceito vira 404 genérico', async ({ assert }) => {
    invitationModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: pendingInvitation({ status: 'accepted' }) })
    )

    await expectError(
      assert,
      () => service.accept('token-bruto', { user_id: USER_ID, email: 'convidado@exemplo.com' }),
      { status: 404, code: 'INVITATION_NOT_FOUND' }
    )
  })

  test('membro ativo recebe 409', async ({ assert }) => {
    invitationModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: pendingInvitation() })
    )
    membershipModel.query.mockImplementation(() =>
      createQueryBuilderMock({
        firstResult: createRecordMock({ attributes: { id: 'm1', status: 'active' } }),
      })
    )

    await expectError(
      assert,
      () => service.accept('token-bruto', { user_id: USER_ID, email: 'convidado@exemplo.com' }),
      { status: 409, code: 'MEMBER_ALREADY_LINKED' }
    )
    assert.equal(transactionSpy.calledTimes(), 0)
  })

  test('membro suspenso recebe 403', async ({ assert }) => {
    invitationModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: pendingInvitation() })
    )
    membershipModel.query.mockImplementation(() =>
      createQueryBuilderMock({
        firstResult: createRecordMock({ attributes: { id: 'm1', status: 'suspended' } }),
      })
    )

    await expectError(
      assert,
      () => service.accept('token-bruto', { user_id: USER_ID, email: 'convidado@exemplo.com' }),
      { status: 403, code: 'MEMBERSHIP_SUSPENDED' }
    )
  })

  test('vínculo removido é reativado com o papel do convite, sem duplicar pivot', async ({
    assert,
  }) => {
    const removedMembership = createRecordMock({ attributes: { id: 'm1', status: 'removed' } })
    invitationModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: pendingInvitation() })
    )
    membershipModel.query.mockImplementation(() =>
      createQueryBuilderMock({ firstResult: removedMembership })
    )
    trxBuilders.membership_roles = createQueryBuilderMock({
      firstResult: createRecordMock({
        attributes: { membership_id: 'm1', role_id: 'role-operator' },
      }),
    })

    const result = await service.accept('token-bruto', {
      user_id: USER_ID,
      email: 'convidado@exemplo.com',
    })

    assert.equal(result.membership.status, 'active')
    assert.equal(removedMembership.status, 'active')
    assert.equal(membershipModel.create.calledTimes(), 0)
    // Papel já existe no pivot: não insere novamente (PK membership_id+role_id).
    assert.equal(trxInsert.calledTimes(), 0)
  })
})
