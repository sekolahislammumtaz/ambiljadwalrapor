import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getUserFromRequest } from '@/lib/auth';

export const dynamic = 'force-dynamic';

function checkAdmin(req: NextRequest) {
  const user = getUserFromRequest(req);
  return user && user.role === 'ADMIN';
}

export async function POST(req: NextRequest) {
  if (!checkAdmin(req)) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const { studentIds } = body;

    if (!Array.isArray(studentIds) || studentIds.length === 0) {
      return NextResponse.json({
        success: false,
        message: 'Daftar siswa yang dipilih tidak boleh kosong',
      }, { status: 400 });
    }

    // Jika marked/hold = true -> active = false (ditandai)
    // Jika marked/hold = false -> active = true (hapus tanda)
    const shouldMark = typeof body.marked === 'boolean' ? body.marked : body.hold === true;
    const newActiveState = !shouldMark;

    const result = await prisma.student.updateMany({
      where: {
        id: {
          in: studentIds,
        },
      },
      data: {
        active: newActiveState,
      },
    });

    const actionText = shouldMark ? 'Ditandai' : 'Dihapus Tandanya';
    return NextResponse.json({
      success: true,
      message: `Berhasil mengubah ${result.count} siswa menjadi ${actionText}.`,
      count: result.count,
      active: newActiveState,
    });
  } catch (error: any) {
    console.error('Error updating student hold status:', error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
