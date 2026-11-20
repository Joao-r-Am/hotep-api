import { test } from '@japa/runner'
import { buildInvitationLink } from './invitation_link.js'

test.group('invitation link', () => {
  test('monta o link com o hash da rota de aceite', ({ assert }) => {
    assert.equal(
      buildInvitationLink('http://localhost:9000', 'abc123'),
      'http://localhost:9000/#/accept-invite/abc123'
    )
  })

  test('remove barras finais do FRONTEND_URL sem duplicar a separação', ({ assert }) => {
    assert.equal(
      buildInvitationLink('https://app.medkit.com.br///', 'abc123'),
      'https://app.medkit.com.br/#/accept-invite/abc123'
    )
  })

  test('codifica o token para uso seguro na URL', ({ assert }) => {
    assert.equal(
      buildInvitationLink('http://localhost:9000', 'a/b+c= d'),
      'http://localhost:9000/#/accept-invite/a%2Fb%2Bc%3D%20d'
    )
  })

  test('FRONTEND_URL vazio mantém o link relativo', ({ assert }) => {
    assert.equal(buildInvitationLink('', 'abc123'), '/#/accept-invite/abc123')
  })
})
