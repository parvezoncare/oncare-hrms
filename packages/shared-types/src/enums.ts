/**
 * Domain enums shared by API, web and mobile. These mirror the Prisma enums in
 * packages/database; an API test asserts both lists stay identical.
 */
export const USER_STATUSES = ["ACTIVE", "DISABLED", "LOCKED"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const EMPLOYEE_STATUSES = ["PRE_JOINING", "ACTIVE", "ON_NOTICE", "EXITED", "ARCHIVED"] as const;
export type EmployeeStatus = (typeof EMPLOYEE_STATUSES)[number];

export const EMPLOYMENT_TYPES = ["FULL_TIME", "PART_TIME", "CONTRACT", "INTERN", "CONSULTANT"] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export const GENDERS = ["MALE", "FEMALE", "OTHER"] as const;
export type Gender = (typeof GENDERS)[number];

export const MARITAL_STATUSES = ["SINGLE", "MARRIED", "DIVORCED", "WIDOWED"] as const;
export type MaritalStatus = (typeof MARITAL_STATUSES)[number];

export const CENTRE_TYPES = ["HEAD_OFFICE", "HOSPITAL", "OTHER"] as const;
export type CentreType = (typeof CENTRE_TYPES)[number];

export const CLIENT_TYPES = ["WEB", "MOBILE"] as const;
export type ClientType = (typeof CLIENT_TYPES)[number];

export const LOGIN_FAILURE_REASONS = [
  "UNKNOWN_USER",
  "BAD_PASSWORD",
  "ACCOUNT_LOCKED",
  "ACCOUNT_DISABLED",
  "BAD_MFA_CODE",
] as const;
export type LoginFailureReason = (typeof LOGIN_FAILURE_REASONS)[number];
