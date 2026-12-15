import { z } from 'zod';

export const salesReportSchema = z.object({
  actorUserId: z.string().trim().min(1).max(64),
  from: z.coerce.date(),
  to: z.coerce.date(),
});

export type SalesReportRequest = z.input<typeof salesReportSchema>;
