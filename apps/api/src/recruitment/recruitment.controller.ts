import { Body, Controller, Get, Header, HttpCode, Param, Patch, Post, Put, Query, StreamableFile, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { memoryStorage } from "multer";
import { candidateInputSchema, candidateMoveSchema, candidateSearchQuerySchema, hireInputSchema, idSchema, interviewFeedbackSchema, interviewInputSchema, jobListQuerySchema, jobOpeningInputSchema, jobRequestDecisionSchema, jobRequestSchema, jobStatusSchema, offerInputSchema, offerResponseSchema, peopleSearchQuerySchema } from "@peopleos/validation";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { CurrentAuth, Meta, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { MAX_RESUME_BYTES, RecruitmentService } from "./recruitment.service";

const id = (raw: string) => parse(idSchema, raw);

@Controller({ path: "recruitment", version: "1" })
export class RecruitmentController {
  constructor(private readonly svc: RecruitmentService) {}

  // ---- hiring requests from managers (HR approves, then the Super Admin)
  @Get("requests")
  @RequirePermission()
  requests(@CurrentAuth() auth: AuthContext) {
    return this.svc.listRequests(auth);
  }

  @Post("requests")
  @RequirePermission("recruitment:request")
  createRequest(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.createRequest(auth, parse(jobRequestSchema, body), meta);
  }

  @Post("requests/:id/decision")
  @HttpCode(200)
  @RequirePermission()
  decideRequest(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.decideRequest(auth, id(p), parse(jobRequestDecisionSchema, body), meta);
  }

  // ---- job openings
  @Get("jobs")
  @RequirePermission()
  jobs(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.listJobs(auth, parse(jobListQuerySchema, q));
  }

  @Post("jobs")
  @RequirePermission("recruitment:manage")
  createJob(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.createJob(auth, parse(jobOpeningInputSchema, body), meta);
  }

  @Put("jobs/:id")
  @RequirePermission("recruitment:manage")
  updateJob(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.updateJob(auth, id(p), parse(jobOpeningInputSchema, body), meta);
  }

  @Patch("jobs/:id/status")
  @RequirePermission("recruitment:manage")
  setStatus(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.setJobStatus(auth, id(p), parse(jobStatusSchema, body).status, meta);
  }

  @Get("jobs/:id/pipeline")
  @RequirePermission()
  pipeline(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    return this.svc.pipeline(auth, id(p));
  }

  /** The candidate's details as form fields, with the resume as a file called `resume`. */
  @Post("jobs/:id/candidates")
  @RequirePermission("recruitment:manage")
  @UseInterceptors(FileInterceptor("resume", { storage: memoryStorage(), limits: { fileSize: MAX_RESUME_BYTES, files: 1, fields: 12 } }))
  addCandidate(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @UploadedFile() file: Express.Multer.File | undefined, @Meta() meta: RequestMeta) {
    return this.svc.addCandidate(auth, id(p), parse(candidateInputSchema, body), file, meta);
  }

  // ---- candidates
  @Get("candidates")
  @RequirePermission()
  candidates(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.searchCandidates(auth, parse(candidateSearchQuerySchema, q));
  }

  @Get("candidates/:id")
  @RequirePermission()
  @Header("Cache-Control", "private, no-store")
  candidate(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    return this.svc.candidate(auth, id(p));
  }

  @Get("candidates/:id/resume")
  @RequirePermission()
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  async resume(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    const f = await this.svc.resume(auth, id(p));
    return new StreamableFile(f.bytes, { type: f.mime, disposition: `attachment; filename="${f.name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "_")}"` });
  }

  @Post("candidates/:id/move")
  @HttpCode(200)
  @RequirePermission("recruitment:manage")
  move(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.move(auth, id(p), parse(candidateMoveSchema, body), meta);
  }

  @Post("candidates/:id/offer")
  @HttpCode(200)
  @RequirePermission("recruitment:manage")
  offer(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.makeOffer(auth, id(p), parse(offerInputSchema, body), meta);
  }

  @Post("candidates/:id/offer-response")
  @HttpCode(200)
  @RequirePermission("recruitment:manage")
  offerResponse(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    const v = parse(offerResponseSchema, body);
    return this.svc.respondToOffer(auth, id(p), v.accepted, v.note ?? null, meta);
  }

  @Post("candidates/:id/hire")
  @HttpCode(200)
  @RequirePermission("recruitment:manage")
  hire(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.hire(auth, id(p), parse(hireInputSchema, body), meta);
  }

  // ---- interviews
  @Post("candidates/:id/interviews")
  @RequirePermission("recruitment:manage")
  schedule(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.schedule(auth, id(p), parse(interviewInputSchema, body), meta);
  }

  @Post("interviews/:id/cancel")
  @HttpCode(200)
  @RequirePermission("recruitment:manage")
  cancelInterview(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    return this.svc.cancelInterview(auth, id(p), meta);
  }

  @Post("interviews/:id/feedback")
  @RequirePermission()
  feedback(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.submitFeedback(auth, id(p), parse(interviewFeedbackSchema, body), meta);
  }

  @Get("interviews/me")
  @RequirePermission()
  myInterviews(@CurrentAuth() auth: AuthContext) {
    return this.svc.myInterviews(auth);
  }

  // ---- helpers for the forms
  @Get("people")
  @RequirePermission("recruitment:manage")
  people(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.people(auth, parse(peopleSearchQuerySchema, q).search);
  }
}