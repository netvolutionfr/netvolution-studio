import { z } from 'zod';
import { colorSchema } from '../style/schema.ts';
import { linkSchema } from './links.ts';

/**
 * A run of rich text (ADR-0020): bold, italic, a literal color, a validated link. Line breaks are
 * `\n` in the text (ADR-0019). Shared by Text, Heading, List and the rich text fields of the
 * collections (ADR-0032); views get `href` instead of `link`.
 */
export const inlineSchema = z.strictObject({
  text: z.string().min(1).max(5000),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  color: colorSchema.optional(),
  link: linkSchema.optional(),
});
export type Inline = z.infer<typeof inlineSchema>;
export const runsSchema = z.array(inlineSchema).min(1).max(200);
/** Several paragraphs, as the Text component writes them. */
export const paragraphsSchema = z.array(runsSchema).min(1).max(50);
