import { NextResponse } from "next/server";
import { addDrivers, deleteDriver, renameDriver } from "@/lib/db";
import { parseManyNames } from "@/lib/text";

export const runtime = "nodejs";

export async function POST(request) {
  try {
    const body = await request.json();
    await addDrivers(parseManyNames(body.names || body.name || ""));
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error.message || "Không thêm được tài xế." }, { status: 400 });
  }
}

export async function PUT(request) {
  try {
    const body = await request.json();
    if (!body.oldName || !body.name) return NextResponse.json({ error: "Thiếu tên tài xế cần sửa." }, { status: 400 });
    return NextResponse.json({ ok: true, driver: await renameDriver(body.oldName, body.name) });
  } catch (error) {
    return NextResponse.json({ error: error.message || "Không lưu được tài xế." }, { status: 400 });
  }
}

export async function DELETE(request) {
  try {
    const name = new URL(request.url).searchParams.get("name");
    if (!name) return NextResponse.json({ error: "Thiếu tên tài xế." }, { status: 400 });
    await deleteDriver(name);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error.message || "Không xóa được tài xế." }, { status: 400 });
  }
}
