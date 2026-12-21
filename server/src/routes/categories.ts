import jwt from 'jsonwebtoken';
import { Router, type Request, type Response } from 'express';
import { prisma } from '../prisma';
import {
  authenticate,
  requireRole,
  type AuthenticatedRequest,
  type AuthPayload,
} from '../middleware/auth';

export const DEFAULT_CATEGORIES = [
  'Electronics',
  'Fashion',
  'Home Decor',
  'Storage & Organizers',
  'Solar & Lighting',
  'Kitchen',
  'Other',
] as const;

export function toCategorySlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

let seededOnce = false;

export async function ensureDefaultCategories(): Promise<void> {
  if (seededOnce) return;
  try {
    const count = await prisma.category.count();
    if (count === 0) {
      for (let i = 0; i < DEFAULT_CATEGORIES.length; i += 1) {
        const name = DEFAULT_CATEGORIES[i];
        const slug = toCategorySlug(name);
        await prisma.category.upsert({
          where: { slug },
          update: {},
          create: {
            name,
            slug,
            sortOrder: i,
            isActive: true,
          },
        });
      }
      console.log(`Seeded ${DEFAULT_CATEGORIES.length} default categories.`);
    }
    seededOnce = true;
  } catch (err) {
    console.warn('Default category seed warning:', err);
  }
}

function getOptionalAdmin(req: Request): boolean {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return false;
  try {
    const secret = process.env.JWT_SECRET || 'shapvault-super-secret-key';
    const decoded = jwt.verify(header.slice(7).trim(), secret) as AuthPayload;
    return decoded.role.toLowerCase() === 'admin';
  } catch {
    return false;
  }
}

const router = Router();

/**
 * GET /api/categories (Public)
 * Returns active categories sorted by sortOrder asc, name asc.
 * Admins may pass ?includeInactive=true to inspect all categories + product counts.
 */
router.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    await ensureDefaultCategories();
    const includeInactive =
      String(req.query.includeInactive ?? '').toLowerCase() === 'true' &&
      getOptionalAdmin(req);

    const rows = await prisma.category.findMany({
      where: includeInactive ? undefined : { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });

    if (includeInactive) {
      const grouped = await prisma.product.groupBy({
        by: ['category'],
        _count: { _all: true },
      });
      const countByLowerName = new Map<string, number>();
      for (const g of grouped) {
        const key = (g.category ?? '').trim().toLowerCase();
        countByLowerName.set(key, (countByLowerName.get(key) ?? 0) + g._count._all);
      }
      res.json(
        rows.map((c) => ({
          id: c.id,
          name: c.name,
          slug: c.slug,
          sortOrder: c.sortOrder,
          isActive: c.isActive,
          createdAt: c.createdAt.toISOString(),
          productCount: countByLowerName.get(c.name.trim().toLowerCase()) ?? 0,
        })),
      );
      return;
    }

    res.json(
      rows.map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        sortOrder: c.sortOrder,
        isActive: c.isActive,
        createdAt: c.createdAt.toISOString(),
      })),
    );
  } catch (err) {
    console.error('Get categories error:', err);
    res.status(500).json({ error: 'Failed to load categories.' });
  }
});

/**
 * POST /api/categories (Admin only)
 */
router.post(
  '/',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const body = (req.body ?? {}) as {
        name?: string;
        sortOrder?: number;
        isActive?: boolean;
      };
      const name = String(body.name ?? '').trim();
      if (name.length < 2 || name.length > 60) {
        res.status(400).json({
          error: 'Category name must be between 2 and 60 characters.',
        });
        return;
      }
      const slug = toCategorySlug(name);
      if (!slug) {
        res.status(400).json({ error: 'Invalid category name.' });
        return;
      }

      const duplicate = await prisma.category.findFirst({
        where: {
          OR: [
            { slug },
            { name: { equals: name, mode: 'insensitive' } },
          ],
        },
        select: { id: true },
      });
      if (duplicate) {
        res.status(409).json({ error: 'A category with that name already exists.' });
        return;
      }

      const last = await prisma.category.findFirst({
        orderBy: { sortOrder: 'desc' },
        select: { sortOrder: true },
      });
      const sortOrder =
        typeof body.sortOrder === 'number' && Number.isFinite(body.sortOrder)
          ? Math.round(body.sortOrder)
          : (last?.sortOrder ?? -1) + 1;

      const created = await prisma.category.create({
        data: {
          name,
          slug,
          sortOrder,
          isActive: body.isActive !== false,
        },
      });
      res.status(201).json({
        id: created.id,
        name: created.name,
        slug: created.slug,
        sortOrder: created.sortOrder,
        isActive: created.isActive,
        createdAt: created.createdAt.toISOString(),
        productCount: 0,
      });
    } catch (err) {
      console.error('Create category error:', err);
      res.status(500).json({ error: 'Failed to create category.' });
    }
  },
);

/**
 * PATCH /api/categories/:id (Admin only)
 * Supports rename (safely updating matching Product.category values), isActive toggle, and sortOrder.
 */
router.patch(
  '/:id',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id ?? '').trim();
      const existing = await prisma.category.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({ error: 'Category not found.' });
        return;
      }

      const body = (req.body ?? {}) as {
        name?: string;
        sortOrder?: number;
        isActive?: boolean;
      };

      const nextName =
        body.name !== undefined ? String(body.name).trim() : existing.name;
      if (nextName.length < 2 || nextName.length > 60) {
        res.status(400).json({
          error: 'Category name must be between 2 and 60 characters.',
        });
        return;
      }
      const nextSlug = toCategorySlug(nextName);
      if (!nextSlug) {
        res.status(400).json({ error: 'Invalid category name.' });
        return;
      }

      if (nextName.toLowerCase() !== existing.name.toLowerCase()) {
        const clash = await prisma.category.findFirst({
          where: {
            id: { not: id },
            OR: [
              { slug: nextSlug },
              { name: { equals: nextName, mode: 'insensitive' } },
            ],
          },
          select: { id: true },
        });
        if (clash) {
          res.status(409).json({ error: 'Another category already uses this name.' });
          return;
        }
      }

      const nextSortOrder =
        typeof body.sortOrder === 'number' && Number.isFinite(body.sortOrder)
          ? Math.round(body.sortOrder)
          : existing.sortOrder;
      const nextActive =
        typeof body.isActive === 'boolean' ? body.isActive : existing.isActive;

      const updated = await prisma.$transaction(async (tx) => {
        const cat = await tx.category.update({
          where: { id },
          data: {
            name: nextName,
            slug: nextSlug,
            sortOrder: nextSortOrder,
            isActive: nextActive,
          },
        });
        if (nextName !== existing.name) {
          await tx.product.updateMany({
            where: {
              category: { equals: existing.name, mode: 'insensitive' },
            },
            data: { category: nextName },
          });
        }
        return cat;
      });

      const productCount = await prisma.product.count({
        where: { category: { equals: updated.name, mode: 'insensitive' } },
      });

      res.json({
        id: updated.id,
        name: updated.name,
        slug: updated.slug,
        sortOrder: updated.sortOrder,
        isActive: updated.isActive,
        createdAt: updated.createdAt.toISOString(),
        productCount,
      });
    } catch (err) {
      console.error('Update category error:', err);
      res.status(500).json({ error: 'Failed to update category.' });
    }
  },
);

/**
 * DELETE /api/categories/:id (Admin only)
 * Blocks deletion if products reference it unless ?reassign=other is supplied.
 */
router.delete(
  '/:id',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id ?? '').trim();
      const reassignToOther =
        String(req.query.reassign ?? '').toLowerCase() === 'other';

      const existing = await prisma.category.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({ error: 'Category not found.' });
        return;
      }

      const refCount = await prisma.product.count({
        where: { category: { equals: existing.name, mode: 'insensitive' } },
      });

      if (refCount > 0 && !reassignToOther) {
        res.status(400).json({
          error: `${refCount} product(s) currently use "${existing.name}". Reassign them to "Other" to delete this category.`,
          productCount: refCount,
        });
        return;
      }

      if (refCount > 0 && existing.name.toLowerCase() === 'other') {
        res.status(400).json({
          error: 'Cannot delete the fallback "Other" category while products reference it.',
          productCount: refCount,
        });
        return;
      }

      await prisma.$transaction(async (tx) => {
        if (refCount > 0 && reassignToOther) {
          await tx.category.upsert({
            where: { slug: 'other' },
            update: { isActive: true },
            create: {
              name: 'Other',
              slug: 'other',
              sortOrder: 99,
              isActive: true,
            },
          });
          await tx.product.updateMany({
            where: {
              category: { equals: existing.name, mode: 'insensitive' },
            },
            data: { category: 'Other' },
          });
        }
        await tx.category.delete({ where: { id } });
      });

      res.json({ deleted: true, reassignedCount: reassignToOther ? refCount : 0 });
    } catch (err) {
      console.error('Delete category error:', err);
      res.status(500).json({ error: 'Failed to delete category.' });
    }
  },
);

export default router;
