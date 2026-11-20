/**
 * Link público do convite de equipe no frontend.
 *
 * O front usa hash routing, então o caminho precisa ir depois de `/#/`
 * (mesmo padrão do link de autoagendamento). `FRONTEND_URL` é mantido
 * tolerante a valor vazio: nesse caso o link fica relativo ao domínio atual.
 */
export function buildInvitationLink(frontendUrl: string, token: string): string {
  const base = frontendUrl.trim().replace(/\/+$/, '')
  return `${base}/#/accept-invite/${encodeURIComponent(token)}`
}
