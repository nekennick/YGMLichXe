import { NextResponse } from "next/server";
import { addLoaders, deleteLoader, getCatalog, renameLoader } from "@/lib/db";
import { parseManyNames } from "@/lib/text";

export const runtime = "nodejs";

export async function GET() {
  const catalog = await getCatalog();
  return NextResponse.json(catalog.loaders || []);
}

export async function POST(request) {
  try {
    const body = await request.json();
    await addLoaders(parseManyNames(body.names || body.name || ""));
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error.message || "Không thêm được người lên hàng." }, { status: 400 });
  }
}

export async function PUT(request) {
  try {
    const body = await request.json();
    if (!body.oldName || !body.name) return NextResponse.json({ error: "Thiếu tên cần sửa." }, { status: 400 });
    return NextResponse.json({ ok: true, loader: await renameLoader(body.oldName, body.name) });
  } catch (error) {
    return NextResponse.json({ error: error.message || "Không lưu được người lên hàng." }, { status: 400 });
  }
}

export async function DELETE(request) {
  try {
    const name = new URL(request.url).searchParams.get("name");
    if (!name) return NextResponse.json({ error: "Thiếu tên người lên hàng." }, { status: 400 });
    await deleteLoader(name);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error.message || "Không xóa được người lên hàng." }, { status: 400 });
  }
}
