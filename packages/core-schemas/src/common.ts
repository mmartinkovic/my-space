import { z } from 'zod';

/**
 * Schema of one entity's id (UUID primary keys, DATA-MODEL.md "Conventions"). The brand keeps
 * ids of different entities from being mixed up:
 * `const deadlineIdSchema = idSchema('DeadlineId');`
 */
export const idSchema = <Brand extends string>(brand: Brand) =>
  z.uuid({ error: `Invalid ${brand}` }).brand<Brand>();

export type Id<Brand extends string> = z.infer<ReturnType<typeof idSchema<Brand>>>;
