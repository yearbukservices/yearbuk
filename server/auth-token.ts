import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export interface AuthTokenClaims {
  userId: string;
  authVersion: number;
  issuedAt: number;
  expiresAt: number;
}

const TOKEN_LIFETIME_SECONDS = 7 * 24 * 60 * 60;

function getAuthTokenSecret(): string {
  const secret = process.env.AUTH_TOKEN_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_TOKEN_SECRET must be configured with at least 32 characters");
  }
  return secret;
}

function sign(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

export function issueAuthToken(user: { id: string; authVersion?: number | null }): string {
  const now = Math.floor(Date.now() / 1000);
  const claims: AuthTokenClaims = {
    userId: user.id,
    authVersion: Number(user.authVersion ?? 0),
    issuedAt: now,
    expiresAt: now + TOKEN_LIFETIME_SECONDS,
  };
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signedValue = `v1.${payload}`;
  return `${signedValue}.${sign(signedValue, getAuthTokenSecret())}`;
}

export function verifyAuthToken(token: string): AuthTokenClaims | null {
  try {
    const [version, payload, suppliedSignature, extra] = token.split(".");
    if (version !== "v1" || !payload || !suppliedSignature || extra !== undefined) return null;

    const signedValue = `${version}.${payload}`;
    const expected = Buffer.from(sign(signedValue, getAuthTokenSecret()));
    const supplied = Buffer.from(suppliedSignature);
    if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;

    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as AuthTokenClaims;
    const now = Math.floor(Date.now() / 1000);
    if (
      typeof claims.userId !== "string" || !claims.userId ||
      !Number.isInteger(claims.authVersion) || claims.authVersion < 0 ||
      !Number.isInteger(claims.issuedAt) ||
      !Number.isInteger(claims.expiresAt) ||
      claims.issuedAt > now + 60 ||
      claims.expiresAt <= now ||
      claims.expiresAt - claims.issuedAt > TOKEN_LIFETIME_SECONDS
    ) return null;

    return claims;
  } catch {
    return null;
  }
}
