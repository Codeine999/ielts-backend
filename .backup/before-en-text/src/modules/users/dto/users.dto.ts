import { z } from 'zod';

export const UpdateProfileDtoSchema = z.object({
  firstName: z.string().min(1).max(100).optional(),
  lastName: z.string().min(1).max(100).optional(),
  country: z.string().min(1).max(100).optional(),
  county: z.string().min(1).max(100).optional(),
  phone: z.string().min(3).max(40).optional(),
  avatarUrl: z.string().max(500).nullable().optional(),
  testModule: z.enum(['academic', 'general_training']).optional(),
  targetBand: z.number().min(1).max(9).nullable().optional(),
  examDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  timezone: z.string().min(1).max(100).optional(),
});

export type UpdateProfileDto = z.infer<typeof UpdateProfileDtoSchema>;

export const ChangePasswordDtoSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
});

export type ChangePasswordDto = z.infer<typeof ChangePasswordDtoSchema>;
