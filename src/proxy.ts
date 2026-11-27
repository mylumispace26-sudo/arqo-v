import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { isInvalidRefreshTokenError } from "@/lib/supabase/auth-errors";

const authCookiePattern = /^sb-.+-auth-token(?:\.\d+)?$/;
const protectedPaths = [
  "/",
  "/assistant",
  "/company",
  "/customers",
  "/products",
  "/profile",
  "/purchases",
  "/quotes",
  "/sales",
  "/templates",
];

export async function proxy(request: NextRequest) {
  if (!isSupabaseConfigured()) return NextResponse.next({ request });
  if (!request.cookies.getAll().some(({ name }) => authCookiePattern.test(name))) {
    return NextResponse.next({ request });
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set(name, value, options);
          });
        },
      },
    },
  );
  // Read the signed-in session locally first. Pages and server actions still
  // validate the user with getUser(); this proxy only needs to refresh cookies
  // near expiry and clear sessions whose refresh token is invalid.
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (session || !sessionError || sessionError.name === "AuthSessionMissingError") {
    return response;
  }

  const { error } = await supabase.auth.getUser();
  if (!error || !isInvalidRefreshTokenError(error)) return response;

  const isProtected = protectedPaths.some((path) =>
    path === "/" ? request.nextUrl.pathname === "/" :
      request.nextUrl.pathname === path || request.nextUrl.pathname.startsWith(`${path}/`),
  );
  if (isProtected && request.nextUrl.pathname !== "/login") {
    response = NextResponse.redirect(new URL("/login?error=session-expired", request.url));
  }

  for (const { name } of request.cookies.getAll()) {
    if (!authCookiePattern.test(name)) continue;
    request.cookies.delete(name);
    response.cookies.set(name, "", {
      httpOnly: true,
      maxAge: 0,
      path: "/",
      sameSite: "lax",
      secure: request.nextUrl.protocol === "https:",
    });
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
