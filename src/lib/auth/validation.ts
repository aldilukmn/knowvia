import { z } from "zod";

export const AUTH_PASSWORD_MIN_LENGTH = 8;
export const AUTH_PASSWORD_MAX_LENGTH = 128;

/**
 * Consistently normalizes user email addresses before persistence or lookup.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export const emailInputSchema = z
  .string()
  .trim()
  .min(1, "Email is required")
  .max(320, "Email must be at most 320 characters")
  .email("Must be a valid email address")
  .transform(normalizeEmail);

export const passwordInputSchema = z
  .string()
  .min(
    AUTH_PASSWORD_MIN_LENGTH,
    `Password must be at least ${AUTH_PASSWORD_MIN_LENGTH} characters`,
  )
  .max(
    AUTH_PASSWORD_MAX_LENGTH,
    `Password must be at most ${AUTH_PASSWORD_MAX_LENGTH} characters`,
  )
  .refine((value) => value.trim().length > 0, {
    message: "Password must not consist only of whitespace",
  });

export const loginSchema = z
  .object({
    email: emailInputSchema,
    password: z
      .string()
      .min(1, "Password is required")
      .max(
        AUTH_PASSWORD_MAX_LENGTH,
        `Password must be at most ${AUTH_PASSWORD_MAX_LENGTH} characters`,
      ),
  })
  .strict();

/**
 * Server-side registration schema.
 * `.strict()` rejects any unexpected fields such as `role`, `roles`, or `passwordHash`
 * to prevent role mass-assignment attacks.
 */
export const registerSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Name must be at least 2 characters")
      .max(100, "Name must be at most 100 characters"),
    email: emailInputSchema,
    password: passwordInputSchema,
    preferredLanguage: z.enum(["id", "en"]).optional(),
  })
  .strict();

export const registerFormSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Name must be at least 2 characters")
      .max(100, "Name must be at most 100 characters"),
    email: emailInputSchema,
    password: passwordInputSchema,
    confirmPassword: z.string().min(1, "Password confirmation is required"),
  })
  .strict()
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type RegisterFormInput = z.infer<typeof registerFormSchema>;
