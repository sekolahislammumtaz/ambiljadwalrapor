import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getUserFromRequest } from '@/lib/auth';

export const dynamic = 'force-dynamic';

function checkAdmin(req: NextRequest) {
  const user = getUserFromRequest(req);
  return user && user.role === 'ADMIN';
}

export async function GET(req: NextRequest) {
  if (!checkAdmin(req)) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const eventIdParam = searchParams.get('eventId');

    const [requestedEvent, fallbackEvent, totalEvents, totalClasses, totalStudents] = await Promise.all([
      eventIdParam ? prisma.event.findUnique({ where: { id: eventIdParam } }) : Promise.resolve(null),
      prisma.event.findFirst({
        where: { active: true },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.event.count(),
      prisma.class.count({ where: { active: true } }),
      prisma.student.count(),
    ]);

    const activeEvent = requestedEvent || fallbackEvent;

    let totalSlots = 0;
    let slotsFilled = 0;
    let slotsAvailable = 0;
    let totalBookings = 0;

    if (activeEvent) {
      const [slotGroups, bookingsCount] = await Promise.all([
        prisma.timeSlot.groupBy({
          by: ['status'],
          where: { eventId: activeEvent.id },
          _count: true,
        }),
        prisma.booking.count({
          where: { eventId: activeEvent.id },
        }),
      ]);

      for (const group of slotGroups) {
        totalSlots += group._count;
        if (group.status === 'BOOKED') {
          slotsFilled = group._count;
        } else if (group.status === 'AVAILABLE') {
          slotsAvailable = group._count;
        }
      }
      totalBookings = bookingsCount;
    }

    const fillPercentage = totalSlots > 0 ? Math.round((slotsFilled / totalSlots) * 100) : 0;

    return NextResponse.json({
      success: true,
      stats: {
        totalEvents,
        totalClasses,
        totalStudents,
        totalSlots,
        slotsFilled,
        slotsAvailable,
        totalBookings,
        fillPercentage,
      },
      activeEvent,
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
