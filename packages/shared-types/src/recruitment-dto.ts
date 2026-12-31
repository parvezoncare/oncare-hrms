export type JobStatus = "OPEN" | "ON_HOLD" | "CLOSED" | "PENDING_APPROVAL" | "REJECTED";
export type ApplicationStage = "APPLIED" | "SCREENING" | "INTERVIEW" | "OFFER" | "HIRED" | "REJECTED" | "WITHDRAWN";
export type CandidateSource = "REFERRAL" | "JOB_PORTAL" | "WEBSITE" | "WALK_IN" | "CAMPUS" | "AGENCY" | "OTHER";

export interface JobOpeningDto {
  id: string;
  title: string;
  centre: { id: string; name: string } | null;
  department: { id: string; name: string } | null;
  designation: { id: string; name: string } | null;
  employmentType: string;
  openings: number;
  description: string | null;
  requirements: string | null;
  hiringManager: { id: string; name: string } | null;
  /** Yearly pay range in rupees. Only people who manage recruitment see it. */
  ctcMin: number | null;
  ctcMax: number | null;
  /** Present when a manager asked for this hire: who asked, and where the two approvals stand. */
  request: {
    requestedBy: string | null;
    hrApproved: boolean;
    finalApproved: boolean;
    note: string | null;
    /** NEW_POSITION, REPLACEMENT or EXPANSION. */
    type: string | null;
    neededBy: string | null;
    /** Why the hire is needed. */
    justification: string | null;
    experience: string | null;
  } | null;
  status: JobStatus;
  createdAt: string;
  closedAt: string | null;
  counts: { total: number; active: number; hired: number };
}

export interface CandidateCardDto {
  id: string;
  jobId: string;
  name: string;
  email: string;
  currentCompany: string | null;
  experienceYears: number | null;
  stage: ApplicationStage;
  source: CandidateSource;
  appliedAt: string;
  interviews: number;
  /** Average of all feedback ratings given so far. */
  averageRating: number | null;
}

export interface JobPipelineDto {
  job: JobOpeningDto;
  candidates: CandidateCardDto[];
}

export interface InterviewFeedbackDto {
  interviewer: { id: string; name: string };
  rating: number;
  recommendation: "HIRE" | "MAYBE" | "NO_HIRE";
  comment: string;
  submittedAt: string;
}

export interface InterviewDto {
  id: string;
  applicationId: string;
  round: string;
  mode: "IN_PERSON" | "VIDEO" | "PHONE";
  scheduledAt: string;
  durationMinutes: number;
  location: string | null;
  interviewers: { id: string; name: string; submitted: boolean }[];
  status: "SCHEDULED" | "COMPLETED" | "CANCELLED";
  /** Only the feedback the caller may see: all of it for recruiters, and for an interviewer only after they have given their own. */
  feedback: InterviewFeedbackDto[];
  can: { feedback: boolean; cancel: boolean };
}

export interface CandidateDto {
  id: string;
  job: { id: string; title: string; status: JobStatus; openings: number };
  firstName: string;
  lastName: string;
  name: string;
  email: string;
  mobile: string | null;
  source: CandidateSource;
  currentCompany: string | null;
  experienceYears: number | null;
  /** Rupees a year. Hidden from interviewers. */
  currentCtc: number | null;
  expectedCtc: number | null;
  hasResume: boolean;
  resumeName: string | null;
  stage: ApplicationStage;
  stageHistory: { stage: ApplicationStage; at: string; by: string; note: string | null }[];
  rejectionReason: string | null;
  offer: { ctc: number; joiningDate: string; extendedAt: string | null; response: "PENDING" | "ACCEPTED" | null } | null;
  hiredEmployee: { id: string; employeeCode: string; name: string } | null;
  interviews: InterviewDto[];
  appliedAt: string;
  can: { manage: boolean; seeMoney: boolean };
}

export interface MyInterviewDto {
  interview: InterviewDto;
  candidate: { id: string; name: string; job: string };
}

export interface PersonOptionDto {
  id: string;
  employeeCode: string;
  name: string;
  designation: string | null;
}