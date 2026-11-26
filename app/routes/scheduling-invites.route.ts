import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
const SchedulingInvitesController = () => import('#controllers/scheduling-invites.controller')

const schedulingInvitesRoutes = () => {
  router
    .group(() => {
      router.post('/', [SchedulingInvitesController, 'create'])
      router.get('/', [SchedulingInvitesController, 'list'])
      router.delete('/:id', [SchedulingInvitesController, 'revoke'])
    })
    .use(middleware.accessContext())
    .prefix('scheduling-invites')
}

export default schedulingInvitesRoutes
