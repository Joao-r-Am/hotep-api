import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
const ClinicsController = () => import('#controllers/clinics.controller')
const InvitationsController = () => import('#controllers/invitations.controller')

const invitationsRoutes = () => {
  router.group(() => {
    // Tenant: gestão de convites (exige clínica ativa no token).
    router
      .get('/clinics/:id/invitations', [ClinicsController, 'listInvitations'])
      .use(middleware.accessContext())
    router
      .post('/clinics/:id/invitations', [ClinicsController, 'createInvitation'])
      .use(middleware.accessContext())
    router
      .post('/clinics/:id/invitations/:invitationId/resend', [
        ClinicsController,
        'resendInvitation',
      ])
      .use(middleware.accessContext())
    router
      .delete('/clinics/:id/invitations/:invitationId', [ClinicsController, 'revokeInvitation'])
      .use(middleware.accessContext())

    // Conta: pré-visualização pública do convite pelo token (whitelist no auth_middleware).
    router.get('/invitations/:token', [InvitationsController, 'preview'])
    // Conta: aceite do convite (autenticado, sem exigir clínica ativa).
    router.post('/invitations/:token/accept', [InvitationsController, 'accept'])
  })
}

export default invitationsRoutes
