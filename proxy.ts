import { NextResponse, type NextRequest } from 'next/server';

// Fase 0: area risultati protetta da una password unica (ADMIN_PASSWORD). L'autenticazione vera arriva in Fase 1.
export function proxy(req: NextRequest) {
  const pass = process.env.ADMIN_PASSWORD;
  if (!pass) {
    if (process.env.NODE_ENV === 'production') return new NextResponse('ADMIN_PASSWORD non configurata', { status: 503 });
    return NextResponse.next();
  }
  const auth = req.headers.get('authorization') ?? '';
  if (auth.startsWith('Basic ')) {
    const decoded = atob(auth.slice(6));
    const given = decoded.slice(decoded.indexOf(':') + 1);
    if (given === pass) return NextResponse.next();
  }
  return new NextResponse('Autenticazione richiesta', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="Visitor Hub", charset="UTF-8"' },
  });
}

export const config = { matcher: ['/results/:path*'] };
