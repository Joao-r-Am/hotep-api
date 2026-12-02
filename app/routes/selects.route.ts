import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const SelectsController = () => import('#controllers/selects.controller')

const selectsRoutes = () => {
  router
    .group(() => {
      router.get('/', [SelectsController, 'list'])
    })
    .use(middleware.accessContext())
    .prefix('selects')
}

export default selectsRoutes
