import { NextResponse, type NextRequest } from "next/server";

// One shared password in front of the whole tool (pages, files and API).
// Any user name works. Without a proper password the tool stays closed.
const MIN_LENGTH = 12;

export const config = {
  // Render's health check has no password and only learns "ok".
  matcher: ["/((?!api/health$).*)"],
};

export function middleware(req: NextRequest) {
  const password = process.env.TOOL_PASSWORD ?? "";
  if (password.length < MIN_LENGTH) {
    if (process.env.NODE_ENV !== "production") return NextResponse.next();
    return new NextResponse(
      `Das Tool ist gesperrt. Bitte bei Render unter „Environment“ den Wert TOOL_PASSWORD setzen (mindestens ${MIN_LENGTH} Zeichen).`,
      { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } },
    );
  }
  if (sameText(sentPassword(req), password)) return NextResponse.next();
  return new NextResponse("Bitte Passwort eingeben.", {
    status: 401,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "WWW-Authenticate": 'Basic realm="Referenzen", charset="UTF-8"',
    },
  });
}

function sentPassword(req: NextRequest): string {
  const [scheme, value] = (req.headers.get("authorization") ?? "").split(" ");
  if (scheme?.toLowerCase() !== "basic" || !value) return "";
  try {
    const bytes = Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
    const text = new TextDecoder().decode(bytes);
    return text.slice(text.indexOf(":") + 1);
  } catch {
    return "";
  }
}

// Compares in constant time so the answer does not reveal matching characters.
function sameText(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < y.length; i++) diff |= (x[i] ?? 0) ^ y[i];
  return diff === 0;
}
