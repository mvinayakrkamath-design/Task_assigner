
import { Role, TaskStatus } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { userSummarySelect } from '../../lib/dto.js';
import { badRequest, conflict } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { idParams, safeText, uuid } from '../../lib/validation.js';
import { authenticated, currentUser, requireRole } from '../../plugins/auth.js';
import { assertTaskManager, findVisibleTask } from '../tasks/access.js';

const RubricBody = z.object({
  name: safeText(120).pipe(z.string().min(2)),
  description: safeText(2000).optional(),
  criteria: z.array(z.object({
    name: safeText(120).pipe(z.string().min(1)),
    description: safeText(1000).optional(),
    weight: z.number().positive().max(100),
  })).min(1).max(20),
}).superRefine((body, ctx) => {
  const total = body.criteria.reduce((sum, item) => sum + item.weight, 0);
  if (Math.abs(total - 100) > 0.01) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Rubric criteria weights must total 100%',
      path: ['criteria'],
    });
  }
});

const GradeBody = z.object({
  rubricId: uuid,
  feedback: safeText(5000).optional(),
  scores: z.array(z.object({
    criterionId: uuid,
    score: z.number().min(0).max(100),
    comment: safeText(2000).optional(),
  })).min(1).max(20),
}).superRefine((body, ctx) => {
  const ids = body.scores.map((item) => item.criterionId);
  if (new Set(ids).size !== ids.length) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'A criterion can only be scored once',
      path: ['scores'],
    });
  }
});

const ReviewCommentBody = z.object({
  submissionId: uuid,
  filePath: safeText(500).pipe(z.string().min(1)),
  lineNumber: z.number().int().min(1),
  body: safeText(5000).pipe(z.string().min(1)),
});

const gradingRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', authenticated);

  app.post('/rubrics', {
    preHandler: requireRole(Role.MANAGER, Role.ADMIN),
  }, async (req, reply) => {
    const user = currentUser(req);
    const body = RubricBody.parse(req.body);

    const rubric = await prisma.rubric.create({
      data: {
        name: body.name,
        description: body.description,
        createdById: user.id,
        criteria: {
          create: body.criteria,
        },
      },
      include: { criteria: true },
    });

    audit(req, 'rubric.created', 'Rubric', rubric.id);
    return reply.code(201).send(rubric);
  });

  app.get('/rubrics', async () => {
    return prisma.rubric.findMany({
      include: { criteria: true },
      orderBy: { createdAt: 'desc' },
    });
  });

  app.post('/:id/grade', {
    preHandler: requireRole(Role.MANAGER, Role.ADMIN),
  }, async (req, reply) => {
    const user = currentUser(req);
    const { id } = idParams.parse(req.params);
    const body = GradeBody.parse(req.body);

    const task = await findVisibleTask(id, user);
    assertTaskManager(user, task);

    if (task.status !== TaskStatus.SUBMITTED) {
      throw conflict('Only submitted tasks can be graded');
    }

    const submission = await prisma.submission.findFirst({
      where: { taskId: id },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });

    if (!submission) {
      throw badRequest('No submission was found for this task');
    }

    const existingGrade = await prisma.grade.findUnique({
      where: { submissionId: submission.id },
    });

    if (existingGrade) {
      throw conflict('This submission has already been graded');
    }

    const rubric = await prisma.rubric.findUnique({
      where: { id: body.rubricId },
      include: { criteria: true },
    });

    if (!rubric) throw badRequest('Rubric not found');

    const expectedIds = new Set(rubric.criteria.map((item) => item.id));
    const suppliedIds = new Set(body.scores.map((item) => item.criterionId));

    if (
      expectedIds.size !== suppliedIds.size ||
      [...expectedIds].some((criterionId) => !suppliedIds.has(criterionId))
    ) {
      throw badRequest('Provide a score for every criterion in the rubric');
    }

    const weights = new Map(
      rubric.criteria.map((item) => [item.id, item.weight])
    );

    const totalScore = Math.round(
      body.scores.reduce(
        (sum, item) =>
          sum + item.score * (weights.get(item.criterionId)! / 100),
        0
      ) * 100
    ) / 100;

    const grade = await prisma.$transaction(async (tx) => {
      const updated = await tx.task.updateMany({
        where: { id, status: TaskStatus.SUBMITTED },
        data: {
          status: TaskStatus.GRADED,
          gradedAt: new Date(),
        },
      });

      if (updated.count === 0) {
        throw conflict('Task status changed. Reload and try again');
      }

      return tx.grade.create({
        data: {
          taskId: id,
          submissionId: submission.id,
          rubricId: rubric.id,
          gradedById: user.id,
          totalScore,
          feedback: body.feedback,
          scores: {
            create: body.scores.map((item) => ({
              criterionId: item.criterionId,
              score: item.score,
              comment: item.comment,
            })),
          },
        },
        include: {
          rubric: { include: { criteria: true } },
          scores: { include: { criterion: true } },
          gradedBy: { select: userSummarySelect },
        },
      });
    });

    audit(req, 'task.graded', 'Grade', grade.id, {
      taskId: id,
      submissionId: submission.id,
      totalScore,
    });

    return reply.code(201).send(grade);
  });

  app.get('/:id/grade', async (req) => {
    const user = currentUser(req);
    const { id } = idParams.parse(req.params);

    await findVisibleTask(id, user);

    return prisma.grade.findFirst({
      where: { taskId: id },
      include: {
        rubric: { include: { criteria: true } },
        scores: { include: { criterion: true } },
        gradedBy: { select: userSummarySelect },
      },
      orderBy: { createdAt: 'desc' },
    });
  });

  app.post('/:id/review-comments', {
    preHandler: requireRole(Role.MANAGER, Role.ADMIN),
  }, async (req, reply) => {
    const user = currentUser(req);
    const { id } = idParams.parse(req.params);
    const body = ReviewCommentBody.parse(req.body);

    const task = await findVisibleTask(id, user);
    assertTaskManager(user, task);

    const submission = await prisma.submission.findFirst({
      where: {
        id: body.submissionId,
        taskId: id,
      },
      select: { id: true },
    });

    if (!submission) {
      throw badRequest('Submission does not belong to this task');
    }

    const comment = await prisma.codeReviewComment.create({
      data: {
        submissionId: body.submissionId,
        authorId: user.id,
        filePath: body.filePath,
        lineNumber: body.lineNumber,
        body: body.body,
      },
      include: {
        author: { select: userSummarySelect },
      },
    });

    audit(req, 'code_review.comment_created', 'CodeReviewComment', comment.id);

    return reply.code(201).send(comment);
  });

  app.get('/:id/review-comments', async (req) => {
    const user = currentUser(req);
    const { id } = idParams.parse(req.params);

    await findVisibleTask(id, user);

    return prisma.codeReviewComment.findMany({
      where: { submission: { taskId: id } },
      include: {
        author: { select: userSummarySelect },
      },
      orderBy: [
        { filePath: 'asc' },
        { lineNumber: 'asc' },
      ],
    });
  });
};

export default gradingRoutes;
