import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().trim().email('auth.errors.emailInvalid'),
  password: z.string().min(6, 'auth.errors.passwordMin'),
});

export type LoginFormValues = z.infer<typeof loginSchema>;

export const bodyMetricsSchemaFields = {
  weightKg: z.coerce
    .number()
    .min(25, 'auth.errors.weightRange')
    .max(250, 'auth.errors.weightRange'),
  heightCm: z.coerce
    .number()
    .min(100, 'auth.errors.heightRange')
    .max(240, 'auth.errors.heightRange'),
  weeklyGoalKm: z.coerce
    .number()
    .min(1, 'auth.errors.goalRange')
    .max(300, 'auth.errors.goalRange'),
};

export const registerSchema = z
  .object({
    displayName: z.string().trim().min(2, 'auth.errors.nameMin'),
    email: z.string().trim().email('auth.errors.emailInvalid'),
    password: z.string().min(6, 'auth.errors.passwordMin'),
    confirmPassword: z.string().min(6, 'auth.errors.passwordMin'),
    ...bodyMetricsSchemaFields,
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'auth.errors.passwordMismatch',
    path: ['confirmPassword'],
  });

export type RegisterFormInput = z.input<typeof registerSchema>;
export type RegisterFormValues = z.output<typeof registerSchema>;

export const goalSettingSchema = z.object({
  displayName: z.string().trim().min(2, 'auth.errors.nameMin'),
  ...bodyMetricsSchemaFields,
});

export type GoalFormInput = z.input<typeof goalSettingSchema>;
export type GoalFormValues = z.output<typeof goalSettingSchema>;
