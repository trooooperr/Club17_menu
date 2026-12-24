import { NextResponse } from "next/server";
import { posDbConnect } from "@/lib/db";

function getISTBusinessDateStr(now = new Date()) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    hour12: false
  });
  const parts = formatter.formatToParts(now);
  const dateParts = {};
  parts.forEach(p => { dateParts[p.type] = parseInt(p.value, 10); });

  let year = dateParts.year;
  let month = dateParts.month - 1;
  let day = dateParts.day;
  const hour = dateParts.hour;

  if (hour < 5) {
    const tempDate = new Date(Date.UTC(year, month, day));
    tempDate.setUTCDate(tempDate.getUTCDate() - 1);
    year = tempDate.getUTCFullYear();
    month = tempDate.getUTCMonth();
    day = tempDate.getUTCDate();
  }

  const monthStr = String(month + 1).padStart(2, "0");
  const dayStr = String(day).padStart(2, "0");
  return `${year}-${monthStr}-${dayStr}`;
}

function getISTBusinessDayBoundary() {
  const dateStr = getISTBusinessDateStr(new Date());
  return new Date(`${dateStr}T05:00:00.000+05:30`);
}

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const waiterName = (searchParams.get("waiterName") || "").trim();

    const posConn = await posDbConnect();
    const kotsCol = posConn.collection("kots");
    const boundary = getISTBusinessDayBoundary();

    const query = {
      createdAt: { $gte: boundary },
      printCount: { $gt: 0 }
    };

    if (waiterName && waiterName.toLowerCase() !== "all") {
      const escaped = waiterName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      query.waiterName = { $regex: new RegExp(`^${escaped}$`, "i") };
    }

    const kots = await kotsCol
      .find(query)
      .sort({ createdAt: -1 })
      .limit(150)
      .toArray();

    return NextResponse.json({ success: true, kots });
  } catch (err) {
    console.error("waiter-kots GET error:", err);
    return NextResponse.json({ success: false, message: err.message, kots: [] }, { status: 500 });
  }
}
