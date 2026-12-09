import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { sortClassesNaturally } from '@/lib/class-sorter';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const classId = searchParams.get('classId');

    const [rawSetting, activeEvent, rawClasses] = await Promise.all([
      prisma.appSetting.findFirst({
        select: { title: true, subtitle: true, logo: true },
      }),
      prisma.event.findFirst({
        where: { active: true },
        orderBy: { createdAt: 'desc' },
        select: { id: true, name: true, date: true, startTime: true },
      }),
      prisma.class.findMany({
        where: { active: true },
        select: { id: true, name: true },
      }),
    ]);

    const setting = rawSetting || {
      title: 'Jadwal Pengambilan Rapor',
      subtitle: 'Silakan pilih jadwal pengambilan rapor Ananda',
      logo: '/mumtaz.png',
    };

    const classes = sortClassesNaturally(rawClasses);

    let students: { id: string; name: string }[] = [];
    let slots: { id: string; startTime: string; endTime: string; status: string }[] = [];
    let bookedRecap: any[] = [];

    if (activeEvent && classId) {
      const [allStudents, classSlots, rawBookings] = await Promise.all([
        prisma.student.findMany({
          where: { classId },
          orderBy: { name: 'asc' },
          select: { id: true, name: true },
        }),
        prisma.timeSlot.findMany({
          where: {
            eventId: activeEvent.id,
            classId: classId,
          },
          orderBy: { startTime: 'asc' },
          select: { id: true, startTime: true, endTime: true, status: true },
        }),
        prisma.booking.findMany({
          where: {
            eventId: activeEvent.id,
            classId: classId,
          },
          select: {
            id: true,
            studentId: true,
            status: true,
            student: { select: { name: true } },
            slot: { select: { startTime: true, endTime: true } },
          },
        }),
      ]);

      const bookedStudentIds = new Set(rawBookings.map((b) => b.studentId));
      students = allStudents.filter((s) => !bookedStudentIds.has(s.id));
      slots = classSlots;

      const className = classes.find((c) => c.id === classId)?.name || '';

      // Urutkan berdasarkan slot.startTime dari paling pagi ke paling siang
      rawBookings.sort((a, b) => (a.slot?.startTime || '').localeCompare(b.slot?.startTime || ''));

      bookedRecap = rawBookings.map((b, idx) => ({
        no: idx + 1,
        id: b.id,
        studentName: b.student.name,
        className,
        timeSlot: `${b.slot.startTime}–${b.slot.endTime}`,
        startTime: b.slot.startTime,
        endTime: b.slot.endTime,
        status: b.status,
      }));
    }

    return NextResponse.json({
      success: true,
      data: {
        setting,
        event: activeEvent,
        classes,
        students,
        slots,
        bookedRecap,
      },
    });
  } catch (error: any) {
    console.error('Error fetching public data:', error);
    return NextResponse.json({ success: false, message: 'Gagal memuat data' }, { status: 500 });
  }
}
