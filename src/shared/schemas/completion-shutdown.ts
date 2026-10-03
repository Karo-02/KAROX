import { z } from 'zod'

export const completionActionSchema = z.enum(['shutdown', 'sleep', 'quit'])
export type CompletionAction = z.infer<typeof completionActionSchema>

export const completionShutdownRequestSchema = z
  .object({
    enabled: z.boolean(),
    action: completionActionSchema.default('shutdown'),
  })
  .strict()

export const completionShutdownStateSchema = z.object({
  supported: z.boolean(),
  phase: z.enum([
    'off',
    'waiting',
    'countdown',
    'preparing',
    'requested',
    'failed',
  ]),
  deadline: z.number().nullable(),
  error: z.enum(['unavailable', 'failed']).nullable(),
  action: completionActionSchema.default('shutdown'),
  /** `queue` marks a countdown armed by a queue's post-action. */
  origin: z.enum(['manual', 'queue']).default('manual'),
  queueId: z.string().nullable().default(null),
})

/** Producer-side shape: the additive `action`, `origin`, and `queueId`
 *  fields may be omitted and default on parse. */
export type CompletionShutdownState = z.input<
  typeof completionShutdownStateSchema
>
