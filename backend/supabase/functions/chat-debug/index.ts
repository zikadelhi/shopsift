import { z } from 'npm:zod';

const chatMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(4_000),
  at: z.string().datetime({ offset: true }),
});

const criterionSchema = z.object({
  id: z.string().min(1),
  label: z.string(),
  attribute: z.string(),
  type: z.enum(['boolean', 'number', 'enum', 'text']),
  operator: z.enum(['=', '!=', '>=', '<=', 'in', 'contains', 'not_contains']),
  value: z.union([
    z.string(),
    z.number().finite(),
    z.boolean(),
    z.array(z.string()),
  ]),
  unit: z.string().optional(),
  importance: z.enum(['must', 'nice']),
  ticked: z.boolean(),
});

const chatRequestSchema = z
  .object({
    chatId: z.string().uuid(),
    productType: z.string().trim().min(1).max(80).optional(),
    messages: z.array(chatMessageSchema).min(1).max(40),
    criteria: z.array(criterionSchema).max(10).optional(),
  })
  .strict()
  .refine((request) => request.messages.at(-1)?.role === 'user', {
    message: 'The latest chat message must be from the user.',
    path: ['messages'],
  });

Deno.serve(async (req: Request) => {
  try {
    const body = await req.text();
    const parsed = chatRequestSchema.safeParse(JSON.parse(body));

    return new Response(
      JSON.stringify(
        {
          raw: body,
          success: parsed.success,
          error: parsed.success ? null : parsed.error.format(),
          data: parsed.success ? parsed.data : null,
        },
        null,
        2,
      ),
      {
        headers: { 'Content-Type': 'application/json' },
      },
    );
  } catch (error) {
    return new Response(
      JSON.stringify({
        error: error instanceof Error ? error.message : String(error),
      }),
      {
        headers: { 'Content-Type': 'application/json' },
      },
    );
  }
});
