import { reportExportLogSchema, reportQuerySchema, reportSlugSchema } from '@ziwani/shared';
import { Router } from 'express';
import { asyncHandler } from '../lib/asyncHandler';
import { summarizeError } from '../lib/redact';
import { requireAuth, requireRole } from '../middleware/auth';
import { audit } from '../services/audit.service';
import { buildReportCsv, generateReport } from '../services/reports.service';

export const reportsRouter = Router();

reportsRouter.use(requireAuth);
reportsRouter.use(requireRole('ADMIN', 'MANAGER'));

reportsRouter.get(
  '/:slug.csv',
  asyncHandler(async (req, res) => {
    const slug = reportSlugSchema.parse(req.params.slug);
    const query = reportQuerySchema.parse(req.query);
    const report = await generateReport(slug, query);
    const csv = buildReportCsv(report);

    try {
      await audit({
        userId: req.auth!.user.id,
        action: 'REPORT_EXPORTED',
        entity: 'Report',
        entityId: slug,
        detail: `format=CSV, from=${report.range.from}, to=${report.range.to}, rows=${report.rows.length}`,
        ipAddress: req.ip,
      });
    } catch (err) {
      console.error('[reports.routes] Failed to write REPORT_EXPORTED audit entry:', summarizeError(err));
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="ziwani-${slug}-${report.range.from}-to-${report.range.to}.csv"`,
    );
    res.send(csv);
  }),
);

reportsRouter.get(
  '/:slug',
  asyncHandler(async (req, res) => {
    const slug = reportSlugSchema.parse(req.params.slug);
    const query = reportQuerySchema.parse(req.query);
    res.json(await generateReport(slug, query));
  }),
);

reportsRouter.post(
  '/:slug/export-log',
  asyncHandler(async (req, res) => {
    const slug = reportSlugSchema.parse(req.params.slug);
    const body = reportExportLogSchema.parse(req.body);

    await audit({
      userId: req.auth!.user.id,
      action: 'REPORT_EXPORTED',
      entity: 'Report',
      entityId: slug,
      detail: `format=${body.format}, from=${body.from}, to=${body.to}${body.rowCount !== undefined ? `, rows=${body.rowCount}` : ''}`,
      ipAddress: req.ip,
    });

    res.status(204).end();
  }),
);
