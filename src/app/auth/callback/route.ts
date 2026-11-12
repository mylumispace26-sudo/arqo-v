import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const next = request.nextUrl.searchParams.get("next");
      const destination = next ? new URL(next, request.url) : null;
      if (destination?.origin === request.nextUrl.origin) {
        return NextResponse.redirect(destination);
      }
      return NextResponse.redirect(new URL("/", request.url));
    }
  }

  const next = request.nextUrl.searchParams.get("next");
  if (next === "/reset-password") {
    return NextResponse.redirect(
      new URL("/reset-password?error=invalid-link", request.url),
    );
  }
  return NextResponse.redirect(new URL("/login?error=confirmation", request.url));
}
