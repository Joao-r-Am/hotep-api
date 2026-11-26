/**
 * Escopo tenant por tabela de ligação (N:M).
 *
 * Nenhuma entidade de domínio guarda `clinic_id`: o vínculo vive em uma
 * tabela de ligação (`patients_clinics`, `appointments_clinics`, ...).
 * Estes helpers concentram o `whereExists` para que todos os serviços
 * apliquem o mesmo filtro.
 */

export type ClinicLinkConfig = {
  /** Nome da tabela de ligação, ex.: `patients_clinics`. */
  table: string
  /** Coluna da ligação que aponta para a entidade, ex.: `patient_id`. */
  entityForeignKey: string
}

/**
 * Aplica `EXISTS (SELECT 1 FROM link WHERE link.entity_id = entity.id AND link.clinic_id = ?)`
 * na query informada.
 */
export function applyClinicLinkScope(
  query: any,
  link: ClinicLinkConfig,
  entityTable: string,
  clinicId: string
): void {
  query.whereExists((subquery: any) => {
    subquery
      .from(link.table)
      .whereColumn(`${link.table}.${link.entityForeignKey}`, `${entityTable}.id`)
      .where(`${link.table}.clinic_id`, clinicId)
  })
}

/** Insere a linha da entidade na tabela de ligação. */
export async function attachClinicLink(
  client: any,
  link: ClinicLinkConfig,
  entityId: string,
  clinicId: string
): Promise<void> {
  await client
    .insertQuery()
    .table(link.table)
    .insert({ [link.entityForeignKey]: entityId, clinic_id: clinicId })
}

/** Remove a linha da entidade da tabela de ligação. */
export async function detachClinicLink(
  client: any,
  link: ClinicLinkConfig,
  entityId: string,
  clinicId: string
): Promise<void> {
  await client
    .query()
    .from(link.table)
    .where(link.entityForeignKey, entityId)
    .where('clinic_id', clinicId)
    .delete()
}
