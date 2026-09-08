import { NextResponse } from "next/server";
import { addVehicle, deleteVehicle, renameVehicle } from "@/lib/db";

export const runtime = "nodejs";

export async function POST(request) {
  try {
    const body = await request.json();
    await addVehicle(body.name, body.warehouse);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error.message || "Không thêm được xe." }, { status: 400 });
  }
}

export async function PUT(request) {
  try {
    const body = await request.json();
    if (!body.oldName || !body.name) return NextResponse.json({ error: "Thiếu tên xe cần sửa." }, { status: 400 });
    return NextResponse.json({ ok: true, vehicle: await renameVehicle(body.oldName, body.name, body.warehouse) });
  } catch (error) {
    return NextResponse.json({ error: error.message || "Không lưu được xe." }, { status: 400 });
  }
}

export async function DELETE(request) {
  try {
    const name = new URL(request.url).searchParams.get("name");
    if (!name) return NextResponse.json({ error: "Thiếu tên xe." }, { status: 400 });
    await deleteVehicle(name);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error.message || "Không xóa được xe." }, { status: 400 });
  }
}
