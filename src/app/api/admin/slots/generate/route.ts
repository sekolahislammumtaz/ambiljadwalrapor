import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import prisma from '@/lib/prisma';
import { getUserFromRequest } from '@/lib/auth';
import { generateTimeSlots, parseTimeToMinutes } from '@/lib/slot-generator';

export async function POST(req: NextRequest) {
  const user = getUserFromRequest(req);
  if (!user || user.role !== 'ADMIN') {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const {
      eventId,
      classId,
      durationMinutes = 15,
      studentCount,
      startTime,
      breakStart,
      breakEnd,
      save = false,
      overwrite = false,
    } = body;

    if (!eventId || !classId) {
      return NextResponse.json({
        success: false,
        message: 'Event dan Kelas wajib dipilih',
      }, { status: 400 });
    }

    const event = await prisma.event.findUnique({
      where: { id: eventId },
    });
    if (!event) {
      return NextResponse.json({ success: false, message: 'Event tidak ditemukan' }, { status: 404 });
    }

    const targetClass = await prisma.class.findUnique({
      where: { id: classId },
      include: {
        _count: {
          select: { students: true },
        },
      },
    });
    if (!targetClass) {
      return NextResponse.json({ success: false, message: 'Kelas tidak ditemukan' }, { status: 404 });
    }

    // Hitung jumlah slot yang akan digenerate
    const count = Number(studentCount) > 0 ? Number(studentCount) : targetClass._count.students;
    if (count <= 0) {
      return NextResponse.json({
        success: false,
        message: 'Jumlah siswa di kelas ini 0. Tambahkan siswa terlebih dahulu atau tentukan jumlah slot secara manual.',
      }, { status: 400 });
    }

    const effectiveStartTime = startTime || event.startTime || '08:00';
    const effectiveBreakStart = breakStart || event.breakStart || '11:45';
    const effectiveBreakEnd = breakEnd || event.breakEnd || '13:00';
    const timeRegex = /^\d{2}:\d{2}$/;
    if (typeof effectiveStartTime !== 'string' || !timeRegex.test(effectiveStartTime)) {
      return NextResponse.json({
        success: false,
        message: 'Format jam mulai tidak valid (gunakan HH:MM).',
      }, { status: 400 });
    }
    if (
      typeof effectiveBreakStart !== 'string' ||
      typeof effectiveBreakEnd !== 'string' ||
      !timeRegex.test(effectiveBreakStart) ||
      !timeRegex.test(effectiveBreakEnd) ||
      parseTimeToMinutes(effectiveBreakStart) >= parseTimeToMinutes(effectiveBreakEnd)
    ) {
      return NextResponse.json({
        success: false,
        message: 'Waktu mulai istirahat harus lebih awal dari waktu selesai istirahat.',
      }, { status: 400 });
    }

    const generated = generateTimeSlots({
      startTime: effectiveStartTime,
      breakStart: effectiveBreakStart,
      breakEnd: effectiveBreakEnd,
      durationMinutes: Number(durationMinutes),
      studentCount: count,
    });

    // Jika hanya preview
    if (!save) {
      return NextResponse.json({
        success: true,
        preview: true,
        totalSlots: generated.length,
        slots: generated,
        startTime: effectiveStartTime,
        breakStart: effectiveBreakStart,
        breakEnd: effectiveBreakEnd,
        studentCountInClass: targetClass._count.students,
        discrepancyWarning: count !== targetClass._count.students
          ? `Perhatian: Jumlah slot (${count}) berbeda dengan jumlah siswa yang terdaftar (${targetClass._count.students}).`
          : null,
      });
    }

    // Jika simpan ke database
    // Cek apakah ada booking aktif di kelas ini
    const existingBookings = await prisma.booking.count({
      where: { eventId, classId },
    });

    if (existingBookings > 0 && !overwrite) {
      return NextResponse.json({
        success: false,
        message: `Terdapat ${existingBookings} jadwal yang sudah dibooking pada kelas ini. Menghasilkan ulang slot akan memengaruhi jadwal yang ada. Harap konfirmasi opsi overwrite atau hapus booking terlebih dahulu.`,
        hasBookings: true,
      }, { status: 409 });
    }

    await prisma.event.update({
      where: { id: eventId },
      data: {
        startTime: effectiveStartTime,
        breakStart: effectiveBreakStart,
        breakEnd: effectiveBreakEnd,
      },
    });

    // Hapus slot yang belum dibooking (status AVAILABLE)
    await prisma.timeSlot.deleteMany({
      where: {
        eventId,
        classId,
        status: 'AVAILABLE',
      },
    });

    // Ambil slot yang sudah ter-booking pada kelas & event ini agar tidak bertabrakan
    const bookedSlots = await prisma.timeSlot.findMany({
      where: {
        eventId,
        classId,
        status: 'BOOKED',
      },
      select: { startTime: true, endTime: true },
    });
    const bookedSet = new Set(bookedSlots.map((b) => `${b.startTime}-${b.endTime}`));

    // Filter hanya slot yang belum pernah dibooking
    const slotsToInsert = generated
      .filter((s) => !bookedSet.has(`${s.startTime}-${s.endTime}`))
      .map((s) => ({
        id: randomUUID(),
        eventId,
        classId,
        startTime: s.startTime,
        endTime: s.endTime,
        status: 'AVAILABLE',
      }));

    if (slotsToInsert.length > 0) {
      await prisma.timeSlot.createMany({
        data: slotsToInsert,
      });
    }

    const currentSlots = await prisma.timeSlot.findMany({
      where: { eventId, classId },
      orderBy: { startTime: 'asc' },
    });

    return NextResponse.json({
      success: true,
      message: `Berhasil membuat ${generated.length} slot jadwal untuk kelas ${targetClass.name}.`,
      slots: currentSlots,
    });
  } catch (error: any) {
    console.error('Error generating slots:', error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
