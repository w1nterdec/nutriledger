import { z } from 'zod';
import { CATEGORIES, isCategory, type Category } from './categories';
import type { MealType } from '../db/schema';

/** 权限分级：自动 / 先记后问 / 先问后记 / 必须确认 */
export type Permission = 'auto' | 'record_then_ask' | 'ask_first' | 'must_confirm';

export type ToolName =
  | 'log'
  | 'correct'
  | 'delete'
  | 'query_analysis'
  | 'plan'
  | 'adjust'
  | 'remember'
  | 'set_goal'
  | 'forget';

export interface ToolDef {
  name: ToolName;
  permission: Permission;
  destructive: boolean;
  schema: z.ZodTypeAny;
}

const categoryList = z.array(z.enum(CATEGORIES)).max(4);

const itemSchema = z.object({
  name: z.string().min(1).max(40),
  grams_low: z.number().positive().max(5000),
  grams_high: z.number().positive().max(5000),
  grams: z.number().positive().max(5000).optional(),
  categories: categoryList,
  confidence: z.enum(['high', 'medium', 'low']).optional(),
});

export const TOOL_DEFS: Record<ToolName, ToolDef> = {
  log: {
    name: 'log',
    permission: 'record_then_ask',
    destructive: false,
    schema: z.object({
      items: z.array(itemSchema).min(1).max(12),
      meal_type: z.enum(['breakfast', 'lunch', 'dinner', 'snack']).optional(),
      /** 显式归属日（补记用）；不给则按营养日 04:00 口径研判 */
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      note: z.string().max(200).optional(),
    }),
  },
  correct: {
    name: 'correct',
    permission: 'ask_first',
    destructive: false,
    schema: z.object({
      record_id: z.string().min(1),
      changes: z.object({
        meal_type: z.enum(['breakfast', 'lunch', 'dinner', 'snack']).optional(),
        note: z.string().max(200).optional(),
        grams: z.number().positive().max(5000).optional(),
      }),
    }),
  },
  delete: {
    name: 'delete',
    permission: 'must_confirm',
    destructive: true,
    schema: z.object({ record_id: z.string().min(1) }),
  },
  query_analysis: {
    name: 'query_analysis',
    permission: 'auto',
    destructive: false,
    schema: z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      scope: z.enum(['day', 'week']).default('day'),
    }),
  },
  plan: {
    name: 'plan',
    permission: 'ask_first',
    destructive: false,
    schema: z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      focus: z.array(z.enum(CATEGORIES)).max(4).optional(),
      accept: z.boolean().optional(),
    }),
  },
  adjust: {
    name: 'adjust',
    permission: 'record_then_ask',
    destructive: false,
    schema: z.object({
      item_id: z.string().min(1),
      grams: z.number().positive().max(5000),
    }),
  },
  remember: {
    name: 'remember',
    permission: 'record_then_ask',
    destructive: false,
    schema: z.object({
      kind: z.enum(['allergy', 'preference', 'habit', 'fact']),
      subject: z.string().min(1).max(40),
      predicate: z.string().min(1).max(40),
      value: z.string().min(1).max(120),
    }),
  },
  set_goal: {
    name: 'set_goal',
    permission: 'must_confirm',
    destructive: false,
    schema: z.object({
      kcal: z.number().int().min(800).max(6000),
      protein_g: z.number().int().positive().optional(),
      fat_g: z.number().int().positive().optional(),
      carb_g: z.number().int().positive().optional(),
      basis: z.string().max(80).optional(),
    }),
  },
  forget: {
    name: 'forget',
    permission: 'must_confirm',
    destructive: true,
    schema: z.object({ fact_id: z.string().min(1) }),
  },
};

export function toolNames(): ToolName[] {
  return Object.keys(TOOL_DEFS) as ToolName[];
}

export function isValidCategory(value: unknown): value is Category {
  return isCategory(value);
}

export type { Category, MealType };
