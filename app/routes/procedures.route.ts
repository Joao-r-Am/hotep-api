import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import ProceduresController from '#controllers/procedures.controller'

const proceduresRoutes = () => {
  router
    .group(() => {
      router.post('/', [ProceduresController, 'create'])
      router.get('/', [ProceduresController, 'list'])
      router.get('/:id', [ProceduresController, 'read'])
      router.put('/:id', [ProceduresController, 'update'])
      router.delete('/:id', [ProceduresController, 'delete'])
    })
    .use(middleware.accessContext())
    .prefix('procedures')
}

export default proceduresRoutes
