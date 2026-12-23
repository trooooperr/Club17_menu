import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { posDbConnect } from "@/lib/db";

export async function POST(req) {
  try {
    const body = await req.json();
    const { username, password } = body || {};
    if (!username || !password) {
      return NextResponse.json(
        { success: false, error: "Username and password are required" },
        { status: 400 }
      );
    }

    const posConn = await posDbConnect();
    const usersCol = posConn.collection("users");
    const workersCol = posConn.collection("workers");

    const loginId = String(username).toLowerCase().trim();
    const user = await usersCol.findOne({
      $or: [{ username: loginId }, { email: loginId }]
    });

    if (!user) {
      return NextResponse.json(
        { success: false, error: "Invalid username or password" },
        { status: 401 }
      );
    }

    if (user.isActive === false) {
      return NextResponse.json(
        { success: false, error: "Account is disabled. Contact Admin." },
        { status: 403 }
      );
    }

    const isMatch = await bcrypt.compare(String(password), String(user.passwordHash || ""));
    if (!isMatch) {
      return NextResponse.json(
        { success: false, error: "Invalid username or password" },
        { status: 401 }
      );
    }

    const worker = await workersCol.findOne({ userId: user._id });
    const waiterName = String(worker?.name || user.name || user.username || "").trim();

    return NextResponse.json({
      success: true,
      waiter: {
        id: String(user._id),
        username: user.username,
        name: waiterName,
        role: user.role
      }
    });
  } catch (err) {
    console.error("waiter-login error:", err);
    return NextResponse.json(
      { success: false, error: err.message || "Login failed" },
      { status: 500 }
    );
  }
}
