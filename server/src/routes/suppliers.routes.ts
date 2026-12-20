import {
  createSupplierDeliverySchema,
  createSupplierPaymentSchema,
  createSupplierSchema,
  supplierListQuerySchema,
  supplierStatementQuerySchema,
  updateSupplierDeliverySchema,
  updateSupplierSchema,
  voidSupplierRecordSchema,
} from '@ziwani/shared';
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import {
  buildSupplierStatementCsv,
  createSupplier,
  createSupplierDelivery,
  createSupplierPayment,
  deactivateSupplier,
  getSupplierById,
  getSupplierStatement,
  listSupplierDeliveries,
  listSupplierPayments,
  listSuppliers,
  reactivateSupplier,
  updateSupplier,
  updateSupplierDelivery,
  voidSupplierDelivery,
  voidSupplierPayment,
} from '../services/supplier.service';

export const suppliersRouter = Router();

const idParam = z.coerce.number().int().positive('Invalid ID.');
const includeVoidedParam = z
  .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
  .default(true);

suppliersRouter.use(requireAuth);
suppliersRouter.use(requireRole('ADMIN', 'MANAGER'));

suppliersRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = supplierListQuerySchema.parse(req.query);
    res.json(await listSuppliers(query));
  }),
);

suppliersRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = createSupplierSchema.parse(req.body);
    const supplier = await createSupplier(input, req.auth!.user.id, req.ip);
    res.status(201).json({ supplier });
  }),
);

suppliersRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    res.json({ supplier: await getSupplierById(id) });
  }),
);

suppliersRouter.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = updateSupplierSchema.parse(req.body);
    const supplier = await updateSupplier(id, input, req.auth!.user.id, req.ip);
    res.json({ supplier });
  }),
);

suppliersRouter.post(
  '/:id/deactivate',
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const supplier = await deactivateSupplier(id, req.auth!.user.id, req.ip);
    res.json({ supplier });
  }),
);

suppliersRouter.post(
  '/:id/reactivate',
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const supplier = await reactivateSupplier(id, req.auth!.user.id, req.ip);
    res.json({ supplier });
  }),
);

suppliersRouter.get(
  '/:id/deliveries',
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const includeVoided = includeVoidedParam.parse(req.query.includeVoided);
    res.json({ deliveries: await listSupplierDeliveries(id, includeVoided) });
  }),
);

suppliersRouter.post(
  '/:id/deliveries',
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = createSupplierDeliverySchema.parse(req.body);
    const delivery = await createSupplierDelivery(id, input, req.auth!.user.id, req.ip);
    res.status(201).json({ delivery });
  }),
);

suppliersRouter.patch(
  '/:id/deliveries/:deliveryId',
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const deliveryId = idParam.parse(req.params.deliveryId);
    const input = updateSupplierDeliverySchema.parse(req.body);
    const delivery = await updateSupplierDelivery(id, deliveryId, input, req.auth!.user.id, req.ip);
    res.json({ delivery });
  }),
);

suppliersRouter.post(
  '/:id/deliveries/:deliveryId/void',
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const deliveryId = idParam.parse(req.params.deliveryId);
    const input = voidSupplierRecordSchema.parse(req.body);
    const delivery = await voidSupplierDelivery(id, deliveryId, input, req.auth!.user.id, req.ip);
    res.json({ delivery });
  }),
);

suppliersRouter.get(
  '/:id/payments',
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const includeVoided = includeVoidedParam.parse(req.query.includeVoided);
    res.json({ payments: await listSupplierPayments(id, includeVoided) });
  }),
);

suppliersRouter.post(
  '/:id/payments',
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = createSupplierPaymentSchema.parse(req.body);
    const payment = await createSupplierPayment(id, input, req.auth!.user.id, req.ip);
    res.status(201).json({ payment });
  }),
);

suppliersRouter.post(
  '/:id/payments/:paymentId/void',
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const paymentId = idParam.parse(req.params.paymentId);
    const input = voidSupplierRecordSchema.parse(req.body);
    const payment = await voidSupplierPayment(id, paymentId, input, req.auth!.user.id, req.ip);
    res.json({ payment });
  }),
);

suppliersRouter.get(
  '/:id/statement',
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const query = supplierStatementQuerySchema.parse(req.query);
    res.json(await getSupplierStatement(id, query));
  }),
);

suppliersRouter.get(
  '/:id/statement.csv',
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const query = supplierStatementQuerySchema.parse(req.query);
    const statement = await getSupplierStatement(id, query);
    const csv = buildSupplierStatementCsv(statement);
    const safeSlug = statement.supplierName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `supplier-${id}`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}-statement-${statement.from}-to-${statement.to}.csv"`);
    res.send(csv);
  }),
);
