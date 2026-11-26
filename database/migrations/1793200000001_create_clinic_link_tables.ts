import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Fase 5 — isolamento por tabelas de ligação (N:M).
 *
 * As entidades de domínio não guardam mais `clinic_id`: o vínculo vive nas
 * tabelas abaixo. As colunas antigas são backfilladas (quando preenchidas),
 * o legado de `scheduling_invites.clinic_id` é preservado em snapshot e as
 * colunas são removidas no fim da migração.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.raw(`
      CREATE TABLE patients_clinics (
        patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
        clinic_id UUID NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
        PRIMARY KEY (patient_id, clinic_id)
      );
      CREATE INDEX idx_patients_clinics_clinic ON patients_clinics (clinic_id);

      CREATE TABLE professionals_clinics (
        professional_id UUID NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
        clinic_id UUID NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
        PRIMARY KEY (professional_id, clinic_id)
      );
      CREATE INDEX idx_professionals_clinics_clinic ON professionals_clinics (clinic_id);

      CREATE TABLE procedures_clinics (
        procedure_id UUID NOT NULL REFERENCES procedures(id) ON DELETE CASCADE,
        clinic_id UUID NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
        PRIMARY KEY (procedure_id, clinic_id)
      );
      CREATE INDEX idx_procedures_clinics_clinic ON procedures_clinics (clinic_id);

      CREATE TABLE schedule_slots_clinics (
        schedule_slot_id UUID NOT NULL REFERENCES schedule_slots(id) ON DELETE CASCADE,
        clinic_id UUID NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
        PRIMARY KEY (schedule_slot_id, clinic_id)
      );
      CREATE INDEX idx_schedule_slots_clinics_clinic ON schedule_slots_clinics (clinic_id);

      CREATE TABLE appointments_clinics (
        appointment_id UUID NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
        clinic_id UUID NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
        PRIMARY KEY (appointment_id, clinic_id)
      );
      CREATE INDEX idx_appointments_clinics_clinic ON appointments_clinics (clinic_id);

      CREATE TABLE scheduling_invites_clinics (
        invite_id UUID NOT NULL REFERENCES scheduling_invites(id) ON DELETE CASCADE,
        clinic_id UUID NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
        PRIMARY KEY (invite_id, clinic_id)
      );
      CREATE UNIQUE INDEX idx_scheduling_invites_clinics_invite
        ON scheduling_invites_clinics (invite_id);
      CREATE INDEX idx_scheduling_invites_clinics_clinic
        ON scheduling_invites_clinics (clinic_id);

      CREATE TABLE professional_exams_clinics (
        professional_id UUID NOT NULL,
        exam_id UUID NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
        clinic_id UUID NOT NULL,
        PRIMARY KEY (professional_id, exam_id, clinic_id),
        FOREIGN KEY (professional_id, clinic_id)
          REFERENCES professionals_clinics (professional_id, clinic_id) ON DELETE CASCADE
      );
      CREATE INDEX idx_professional_exams_clinics_clinic
        ON professional_exams_clinics (clinic_id);

      CREATE TABLE professional_procedures_clinics (
        professional_id UUID NOT NULL,
        procedure_id UUID NOT NULL,
        clinic_id UUID NOT NULL,
        PRIMARY KEY (professional_id, procedure_id, clinic_id),
        FOREIGN KEY (professional_id, clinic_id)
          REFERENCES professionals_clinics (professional_id, clinic_id) ON DELETE CASCADE,
        FOREIGN KEY (procedure_id, clinic_id)
          REFERENCES procedures_clinics (procedure_id, clinic_id) ON DELETE CASCADE
      );
      CREATE INDEX idx_professional_procedures_clinics_clinic
        ON professional_procedures_clinics (clinic_id);
    `)

    // Snapshot do legado: scheduling_invites.clinic_id apontava para users.
    this.schema.raw(`
      CREATE TABLE legacy_scheduling_invite_clinic_map (
        invite_id UUID PRIMARY KEY REFERENCES scheduling_invites(id) ON DELETE CASCADE,
        legacy_clinic_user_id UUID NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      INSERT INTO legacy_scheduling_invite_clinic_map (invite_id, legacy_clinic_user_id)
      SELECT id, clinic_id FROM scheduling_invites WHERE clinic_id IS NOT NULL
      ON CONFLICT (invite_id) DO NOTHING;
    `)

    // Backfill das link tables a partir das colunas antigas, quando preenchidas.
    this.schema.raw(`
      INSERT INTO patients_clinics (patient_id, clinic_id)
      SELECT id, clinic_id FROM patients WHERE clinic_id IS NOT NULL
      ON CONFLICT DO NOTHING;

      INSERT INTO professionals_clinics (professional_id, clinic_id)
      SELECT id, clinic_id FROM professionals WHERE clinic_id IS NOT NULL
      ON CONFLICT DO NOTHING;

      INSERT INTO procedures_clinics (procedure_id, clinic_id)
      SELECT id, clinic_id FROM procedures WHERE clinic_id IS NOT NULL
      ON CONFLICT DO NOTHING;

      INSERT INTO schedule_slots_clinics (schedule_slot_id, clinic_id)
      SELECT id, clinic_id FROM schedule_slots WHERE clinic_id IS NOT NULL
      ON CONFLICT DO NOTHING;

      INSERT INTO appointments_clinics (appointment_id, clinic_id)
      SELECT id, clinic_id FROM appointments WHERE clinic_id IS NOT NULL
      ON CONFLICT DO NOTHING;

      INSERT INTO professional_exams_clinics (professional_id, exam_id, clinic_id)
      SELECT professional_id, exam_id, clinic_id FROM professional_exam WHERE clinic_id IS NOT NULL
      ON CONFLICT DO NOTHING;

      INSERT INTO professional_procedures_clinics (professional_id, procedure_id, clinic_id)
      SELECT professional_id, procedure_id, clinic_id FROM professional_procedure WHERE clinic_id IS NOT NULL
      ON CONFLICT DO NOTHING;
    `)

    // Depreciação definitiva: remove as colunas de todas as tabelas.
    this.schema.raw(`
      ALTER TABLE patients DROP COLUMN IF EXISTS clinic_id;
      ALTER TABLE professionals DROP COLUMN IF EXISTS clinic_id;
      ALTER TABLE procedures DROP COLUMN IF EXISTS clinic_id;
      ALTER TABLE schedule_slots DROP COLUMN IF EXISTS clinic_id;
      ALTER TABLE appointments DROP COLUMN IF EXISTS clinic_id;
      ALTER TABLE professional_exam DROP COLUMN IF EXISTS clinic_id;
      ALTER TABLE professional_procedure DROP COLUMN IF EXISTS clinic_id;
      ALTER TABLE scheduling_invites DROP COLUMN IF EXISTS clinic_id;
    `)

    // Unicidade de documento passa a ser validada por clínica na aplicação.
    this.schema.raw(`
      ALTER TABLE patients DROP CONSTRAINT IF EXISTS patients_document_key;
      ALTER TABLE patients DROP CONSTRAINT IF EXISTS patients_document_unique;
      ALTER TABLE professionals DROP CONSTRAINT IF EXISTS professionals_document_key;
      ALTER TABLE professionals DROP CONSTRAINT IF EXISTS professionals_document_unique;
    `)

    // Idempotência por escopo (a chave do agendamento público inclui o convite).
    this.schema.raw(`
      ALTER TABLE idempotency_keys DROP CONSTRAINT IF EXISTS idempotency_keys_key_key;
      ALTER TABLE idempotency_keys
        ADD CONSTRAINT idempotency_keys_scope_key_unique UNIQUE (scope, key);
    `)
  }

  async down() {
    this.schema.raw(`
      ALTER TABLE patients ADD COLUMN IF NOT EXISTS clinic_id UUID REFERENCES clinics(id);
      ALTER TABLE professionals ADD COLUMN IF NOT EXISTS clinic_id UUID REFERENCES clinics(id);
      ALTER TABLE procedures ADD COLUMN IF NOT EXISTS clinic_id UUID REFERENCES clinics(id);
      ALTER TABLE schedule_slots ADD COLUMN IF NOT EXISTS clinic_id UUID REFERENCES clinics(id);
      ALTER TABLE appointments ADD COLUMN IF NOT EXISTS clinic_id UUID REFERENCES clinics(id);
      ALTER TABLE professional_exam ADD COLUMN IF NOT EXISTS clinic_id UUID REFERENCES clinics(id);
      ALTER TABLE professional_procedure ADD COLUMN IF NOT EXISTS clinic_id UUID REFERENCES clinics(id);
      ALTER TABLE scheduling_invites ADD COLUMN IF NOT EXISTS clinic_id UUID REFERENCES users(id);

      UPDATE patients p SET clinic_id = l.clinic_id
        FROM (SELECT DISTINCT ON (patient_id) patient_id, clinic_id FROM patients_clinics ORDER BY patient_id, clinic_id) l
        WHERE p.id = l.patient_id;

      UPDATE professionals p SET clinic_id = l.clinic_id
        FROM (SELECT DISTINCT ON (professional_id) professional_id, clinic_id FROM professionals_clinics ORDER BY professional_id, clinic_id) l
        WHERE p.id = l.professional_id;

      UPDATE procedures p SET clinic_id = l.clinic_id
        FROM (SELECT DISTINCT ON (procedure_id) procedure_id, clinic_id FROM procedures_clinics ORDER BY procedure_id, clinic_id) l
        WHERE p.id = l.procedure_id;

      UPDATE schedule_slots p SET clinic_id = l.clinic_id
        FROM (SELECT DISTINCT ON (schedule_slot_id) schedule_slot_id, clinic_id FROM schedule_slots_clinics ORDER BY schedule_slot_id, clinic_id) l
        WHERE p.id = l.schedule_slot_id;

      UPDATE appointments p SET clinic_id = l.clinic_id
        FROM (SELECT DISTINCT ON (appointment_id) appointment_id, clinic_id FROM appointments_clinics ORDER BY appointment_id, clinic_id) l
        WHERE p.id = l.appointment_id;

      UPDATE professional_exam p SET clinic_id = l.clinic_id
        FROM (SELECT DISTINCT ON (professional_id, exam_id) professional_id, exam_id, clinic_id FROM professional_exams_clinics ORDER BY professional_id, exam_id, clinic_id) l
        WHERE p.professional_id = l.professional_id AND p.exam_id = l.exam_id;

      UPDATE professional_procedure p SET clinic_id = l.clinic_id
        FROM (SELECT DISTINCT ON (professional_id, procedure_id) professional_id, procedure_id, clinic_id FROM professional_procedures_clinics ORDER BY professional_id, procedure_id, clinic_id) l
        WHERE p.professional_id = l.professional_id AND p.procedure_id = l.procedure_id;

      UPDATE scheduling_invites s SET clinic_id = m.legacy_clinic_user_id
        FROM legacy_scheduling_invite_clinic_map m
        WHERE s.id = m.invite_id;

      DROP TABLE IF EXISTS professional_procedures_clinics;
      DROP TABLE IF EXISTS professional_exams_clinics;
      DROP TABLE IF EXISTS scheduling_invites_clinics;
      DROP TABLE IF EXISTS appointments_clinics;
      DROP TABLE IF EXISTS schedule_slots_clinics;
      DROP TABLE IF EXISTS procedures_clinics;
      DROP TABLE IF EXISTS professionals_clinics;
      DROP TABLE IF EXISTS patients_clinics;
      DROP TABLE IF EXISTS legacy_scheduling_invite_clinic_map;
    `)
  }
}
