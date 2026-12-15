import { z } from "zod/v4";

// Loaded on demand by render.ts so zod stays out of the side panel's startup chunk.
export const placementModes = ["Wear", "Carry", "Seat", "Place"] as const;
export type PlacementMode = (typeof placementModes)[number];

export const placementPlanSchema = z.object({
  mode: z.enum(placementModes),
  prompt: z.string().min(20).max(1500),
});
// [x_min, y_min, x_max, y_max] on Meta's 0-1000 grid, origin top left.
const boxSchema = z
  .array(z.number())
  .length(4)
  .transform((box) => box.map((n) => Math.min(1000, Math.max(0, n))))
  .refine(([x0, y0, x1, y1]) => x1! > x0! && y1! > y0!);
const pieceSchema = z.object({
  name: z.string().trim().min(1).max(80),
  detail: z.string().trim().min(1).max(400),
  inferred: z.boolean(),
  // A bad position only costs that piece its close-up, never the inventory.
  box: boxSchema.optional().catch(undefined),
});
export const inventorySchema = z.object({ items: z.array(pieceSchema) });
export type Piece = z.infer<typeof pieceSchema>;

export const commentPlanSchema = z.object({
  prompt: z.string().trim().min(1).max(2000).nullish(),
  reply: z.string().trim().min(1).max(1200).optional(),
});
