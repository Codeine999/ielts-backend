import { z } from 'zod';

export const RegisterDtoSchema = z.object({
  email: z.email().min(3).max(255),
  password: z.string().min(8).max(128),
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  country: z.string().min(1).max(100).optional(),
  county: z.string().min(1).max(100).optional(),
  phone: z.string().min(3).max(40),
  testModule: z.enum(['academic', 'general_training']).optional(),
  targetBand: z.number().min(1).max(9).optional(),
  examDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  timezone: z.string().min(1).max(100).optional(),
  guestToken: z.string().min(16).optional(),
});

export type RegisterDto = z.infer<typeof RegisterDtoSchema>;

export const LoginDtoSchema = z.object({
  email: z.email().min(3).max(255),
  password: z.string().min(1).max(128),
  guestToken: z.string().min(16).optional(),
});

export type LoginDto = z.infer<typeof LoginDtoSchema>;

export const RefreshTokenDtoSchema = z.object({
  refreshToken: z.string().min(16),
});

export type RefreshTokenDto = z.infer<typeof RefreshTokenDtoSchema>;

export const LogoutDtoSchema = z.object({
  refreshToken: z.string().min(16).optional(),
  allDevices: z.boolean().optional(),
});

export type LogoutDto = z.infer<typeof LogoutDtoSchema>;

export const CreateGuestSessionDtoSchema = z.object({
    testModule: z.enum(['academic', 'general_training']).optional(),
    timezone: z.string().min(1).max(100).optional(),
    targetOverallBand: z.number().min(1).max(9).optional(),
    targetReadingBand: z.number().min(1).max(9).optional(),
    targetListeningBand: z.number().min(1).max(9).optional(),
    targetWritingBand: z.number().min(1).max(9).optional(),
    targetSpeakingBand: z.number().min(1).max(9).optional(),
  }).optional();

export type CreateGuestSessionDto = z.infer<typeof CreateGuestSessionDtoSchema>;

export const ClaimGuestSessionDtoSchema = z.object({
  guestToken: z.string().min(16).optional(),
});

export type ClaimGuestSessionDto = z.infer<typeof ClaimGuestSessionDtoSchema>;
