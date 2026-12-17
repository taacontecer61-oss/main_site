import { z } from 'zod'

export const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().max(200).default(1),
  pageSize: z.coerce.number().int().positive().max(50).default(20),
  q: z.string().max(100).optional(),
  status: z.string().max(32).optional(),
  categoryId: z.string().uuid().optional(),
  authorId: z.string().uuid().optional(),
  sort: z.enum(['updatedAt', 'publishedAt', 'title', 'createdAt']).default('updatedAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
})

export function paginateMeta(total: number, page: number, pageSize: number) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const safePage = Math.min(Math.max(1, page), totalPages)
  return {
    total,
    page: safePage,
    pageSize,
    totalPages,
  }
}
