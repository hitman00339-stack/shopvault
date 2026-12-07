import 'dotenv/config';
import { prisma } from '../prisma';

async function getCounts() {
  const [
    orders,
    commissions,
    products,
    brands,
    notifications,
    supportTickets,
    users,
    admins,
  ] = await Promise.all([
    prisma.order.count(),
    prisma.productMediatorCommission.count(),
    prisma.product.count(),
    prisma.brand.count(),
    prisma.notification.count(),
    prisma.supportTicket.count(),
    prisma.user.count(),
    prisma.user.count({
      where: { role: { in: ['admin', 'ADMIN'] } },
    }),
  ]);

  return {
    orders,
    commissions,
    products,
    brands,
    notifications,
    supportTickets,
    users,
    admins,
  };
}

async function resetData(): Promise<void> {
  const isDryRun = process.argv.includes('--dry-run');

  try {
    const counts = await getCounts();
    console.log('Current database record counts:', counts);

    if (isDryRun) {
      console.log(
        'Dry run complete. No records were deleted. Re-run without --dry-run to execute cleanup.',
      );
      return;
    }

    const deletedOrders = await prisma.order.deleteMany();
    const deletedCommissions =
      await prisma.productMediatorCommission.deleteMany();
    const deletedProducts = await prisma.product.deleteMany();
    const deletedBrands = await prisma.brand.deleteMany();
    const deletedNotifications = await prisma.notification.deleteMany();
    const deletedTickets = await prisma.supportTicket.deleteMany();

    console.log('Deleted counts:', {
      orders: deletedOrders.count,
      commissions: deletedCommissions.count,
      products: deletedProducts.count,
      brands: deletedBrands.count,
      notifications: deletedNotifications.count,
      supportTickets: deletedTickets.count,
    });
    console.log('Database cleared successfully. Users kept intact.');
  } finally {
    await prisma.$disconnect();
  }
}

resetData().catch((err) => {
  console.error('Database cleanup failed:', err);
  process.exit(1);
});
