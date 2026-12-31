import { z } from "zod";
import { EMPLOYMENT_TYPES } from "@peopleos/shared-types";
import { idSchema, optionalText, paginationSchema, requiredText } from "./common";
import { emailSchema } from "./auth";
import { isoDateSchema, mobileSchema } from "./employee";

const blank = (s: z.ZodType) => z.union([z.literal(""), s]).nullish().transform((v) => (v === "" || v === undefined ? null : v));
const rupees = z.coerce.number({ error: "Enter an amount" }).min(0, "The amount cannot be negative").max(1_000_000_000, "That is too large");
const optionalRupees = z.union([z.literal(""), z.null(), rupees]).optional().transform((v) => (v === "" || v === null || v === undefined ? null : v));
const optionalId = blank(idSchema);

const jobOpeningBase = z.object({
  title: requiredText(100),
  centreId: optionalId,
  departmentId: optionalId,
  designationId: optionalId,
  employmentType: z.enum(EMPLOYMENT_TYPES).default("FULL_TIME"),
  openings: z.coerce.number({ error: "Enter how many people" }).int("Use a whole number").min(1, "At least 1").max(500),
  description: optionalText(5000),
  requirements: optionalText(5000),
  hiringManagerId: optionalId,
});
/** HR posts an opening, and may set the yearly pay range (CTC) for it. */
export const jobOpeningInputSchema = jobOpeningBase.extend({ ctcMin: optionalRupees, ctcMax: optionalRupees });
export type JobOpeningInput = z.infer<typeof jobOpeningInputSchema>;

/** A manager asks for a hire under them. HR adds the pay range when approving. */
export const REQUEST_TYPES = ["NEW_POSITION", "REPLACEMENT", "EXPANSION"] as const;
export const jobRequestSchema = jobOpeningBase.omit({ hiringManagerId: true }).extend({
  // A request has to say which post, why, and what the job is.
  centreId: idSchema,
  departmentId: idSchema,
  designationId: idSchema,
  description: requiredText(5000),
  requestType: z.enum(REQUEST_TYPES).default("NEW_POSITION"),
  justification: requiredText(1000),
  neededBy: z.union([z.literal(""), isoDateSchema]).nullish().transform((v) => v || null),
  experience: optionalText(60),
});
export type JobRequestInput = z.infer<typeof jobRequestSchema>;

export const jobRequestDecisionSchema = z
  .object({ decision: z.enum(["APPROVE", "REJECT"]), note: optionalText(300) })
  .superRefine((v, ctx) => {
    if (v.decision === "REJECT" && !v.note) ctx.addIssue({ code: "custom", path: ["note"], message: "Say why it is rejected" });
  });
export type JobRequestDecisionInput = z.infer<typeof jobRequestDecisionSchema>;

export const jobStatusSchema = z.object({ status: z.enum(["OPEN", "ON_HOLD", "CLOSED"]) });

export const CANDIDATE_SOURCES = ["REFERRAL", "JOB_PORTAL", "WEBSITE", "WALK_IN", "CAMPUS", "AGENCY", "OTHER"] as const;

/** Sent as form fields together with an optional resume file. */
export const candidateInputSchema = z.object({
  firstName: requiredText(60),
  lastName: requiredText(60),
  email: emailSchema,
  mobile: blank(mobileSchema),
  source: z.enum(CANDIDATE_SOURCES).default("OTHER"),
  currentCompany: optionalText(100),
  experienceYears: z.union([z.literal(""), z.null(), z.coerce.number().min(0, "Cannot be negative").max(60, "Too many years")]).optional().transform((v) => (v === "" || v === null || v === undefined ? null : v)),
  currentCtc: optionalRupees,
  expectedCtc: optionalRupees,
});
export type CandidateInput = z.infer<typeof candidateInputSchema>;

export const STAGES = ["APPLIED", "SCREENING", "INTERVIEW", "OFFER", "HIRED", "REJECTED", "WITHDRAWN"] as const;

export const candidateMoveSchema = z.object({
  /** Offer and hired are reached through making an offer and hiring. */
  stage: z.enum(["APPLIED", "SCREENING", "INTERVIEW", "REJECTED", "WITHDRAWN"]),
  note: optionalText(500),
});
export type CandidateMove = z.infer<typeof candidateMoveSchema>;

export const offerInputSchema = z.object({ ctc: rupees.refine((v) => v > 0, "Enter the yearly pay offered"), joiningDate: isoDateSchema });
export type OfferInput = z.infer<typeof offerInputSchema>;

export const offerResponseSchema = z.object({ accepted: z.boolean(), note: optionalText(500) });

export const hireInputSchema = z.object({
  dateOfJoining: isoDateSchema,
  centreId: idSchema,
  departmentId: idSchema,
  designationId: idSchema,
  employmentType: z.enum(EMPLOYMENT_TYPES),
  reportingManagerId: optionalId,
});
export type HireInput = z.infer<typeof hireInputSchema>;

export const interviewInputSchema = z.object({
  round: requiredText(60),
  mode: z.enum(["IN_PERSON", "VIDEO", "PHONE"]).default("IN_PERSON"),
  scheduledAt: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/, "Choose the date and time"),
  durationMinutes: z.coerce.number().int().min(10, "At least 10 minutes").max(480).default(45),
  location: optionalText(200),
  interviewerIds: z.array(idSchema).min(1, "Choose at least one interviewer").max(6, "At most 6 interviewers"),
});
export type InterviewInput = z.infer<typeof interviewInputSchema>;

export const interviewFeedbackSchema = z.object({
  rating: z.coerce.number({ error: "Choose a rating" }).int().min(1, "Choose a rating from 1 to 5").max(5, "Choose a rating from 1 to 5"),
  recommendation: z.enum(["HIRE", "MAYBE", "NO_HIRE"], { error: "Choose a recommendation" }),
  comment: requiredText(2000),
});
export type InterviewFeedbackInput = z.infer<typeof interviewFeedbackSchema>;

export const jobListQuerySchema = paginationSchema.extend({ status: z.enum(["OPEN", "ON_HOLD", "CLOSED"]).optional(), search: z.string().trim().max(60).optional() });
export const candidateSearchQuerySchema = paginationSchema.extend({ search: z.string().trim().max(60).optional(), stage: z.enum(STAGES).optional(), jobId: idSchema.optional() });
export const peopleSearchQuerySchema = z.object({ search: z.string().trim().max(60).optional() });