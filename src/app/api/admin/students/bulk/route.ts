import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getUserFromRequest } from '@/lib/auth';

export async function POST(req: NextRequest) {
  const user = getUserFromRequest(req);
  if (!user || user.role !== 'ADMIN') {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const { classId, namesText } = body;

    if (!classId || !namesText) {
      return NextResponse.json({
        success: false,
        message: 'Kelas dan teks daftar nama siswa wajib diisi',
      }, { status: 400 });
    }

    // Split per line
    const lines = namesText
      .split('\n')
      .map((l: string) => l.trim())
      .filter((l: string) => l.length > 0);

    if (lines.length === 0) {
      return NextResponse.json({
        success: false,
        message: 'Tidak ada nama siswa yang valid ditemukan',
      }, { status: 400 });
    }

    // Deduplikasi nama input (mempertahankan urutan, duplikat dihitung dilewati)
    const seenNames = new Set<string>();
    const uniqueNames: string[] = [];
    let skippedCount = 0;

    for (const name of lines) {
      const key = name.toLowerCase();
      if (seenNames.has(key)) {
        skippedCount++;
        continue;
      }
      seenNames.add(key);
      uniqueNames.push(name);
    }

    // Ambil siswa yang sudah ada di kelas tersebut dalam satu query
    const existing = await prisma.student.findMany({
      where: { classId, name: { in: uniqueNames } },
      select: { name: true },
    });
    const existingNames = new Set(existing.map((s) => s.name.toLowerCase()));

    const toCreate: string[] = [];
    for (const name of uniqueNames) {
      if (existingNames.has(name.toLowerCase())) {
        skippedCount++;
      } else {
        toCreate.push(name);
      }
    }

    if (toCreate.length > 0) {
      await prisma.student.createMany({
        data: toCreate.map((name) => ({
          name,
          classId,
          active: true,
        })),
      });
    }

    const addedCount = toCreate.length;

    return NextResponse.json({
      success: true,
      message: `Berhasil menambahkan ${addedCount} siswa (${skippedCount} dilewati karena sudah ada).`,
      addedCount,
      skippedCount,
    });
  } catch (error: any) {
    console.error('Bulk import error:', error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
