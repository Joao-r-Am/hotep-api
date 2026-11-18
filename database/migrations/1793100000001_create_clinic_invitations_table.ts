import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'clinic_invitations'

  async up() {
    this.schema.raw(`
      CREATE TABLE clinic_invitations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        clinic_id UUID NOT NULL REFERENCES clinics(id),
        email VARCHAR(255) NOT NULL,
        role_id UUID NOT NULL REFERENCES roles(id),
        invited_by UUID NOT NULL REFERENCES users(id),
        token_hash VARCHAR(64) NOT NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'pending',
        expires_at TIMESTAMP NOT NULL,
        accepted_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW(),
        deleted_at TIMESTAMP,
        CHECK (status IN ('pending', 'revoked', 'accepted'))
      );

      -- O token bruto nunca é persistido: apenas o hash SHA-256.
      CREATE UNIQUE INDEX idx_clinic_invitations_token_hash
        ON clinic_invitations (token_hash);

      -- No máximo um convite pendente por e-mail dentro da mesma clínica.
      CREATE UNIQUE INDEX idx_clinic_invitations_pending_email
        ON clinic_invitations (clinic_id, email)
        WHERE status = 'pending' AND deleted_at IS NULL;

      CREATE INDEX idx_clinic_invitations_clinic
        ON clinic_invitations (clinic_id);
    `)
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
