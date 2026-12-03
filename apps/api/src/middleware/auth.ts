import type { NextFunction, Request, Response } from "express";
import type { AppRole } from "@voicebridge/shared";
import { getSupabaseAdmin, db } from "../lib/supabase";
import { ForbiddenError, UnauthorizedError } from "../lib/errors";

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) {
      throw new UnauthorizedError();
    }
    const token = header.slice("Bearer ".length).trim();
    if (!token) throw new UnauthorizedError();

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) {
      throw new UnauthorizedError("Invalid or expired access token");
    }

    let profile: { role: AppRole; email: string | null } | null = null;
    const { data: profileRow, error: profileError } = await db()
      .from("profiles")
      .select("role,email")
      .eq("id", data.user.id)
      .maybeSingle();

    if (profileError) throw profileError;

    if (!profileRow) {
      const role: AppRole = "operator";
      const { data: inserted, error: insertError } = await db()
        .from("profiles")
        .insert({
          id: data.user.id,
          email: data.user.email ?? null,
          full_name: data.user.user_metadata?.full_name ?? null,
          role,
        })
        .select("role,email")
        .single();
      if (insertError) throw insertError;
      profile = inserted as { role: AppRole; email: string | null };
    } else {
      profile = profileRow as { role: AppRole; email: string | null };
    }

    req.auth = {
      userId: data.user.id,
      email: profile.email ?? data.user.email ?? null,
      role: profile.role,
      token,
    };
    next();
  } catch (error) {
    next(error);
  }
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth) return next(new UnauthorizedError());
  if (req.auth.role !== "admin") {
    return next(new ForbiddenError("Administrator role required"));
  }
  next();
}

export function getAuth(req: Request) {
  if (!req.auth) throw new UnauthorizedError();
  return req.auth;
}

/** Admin users can view platform-wide data; operators only their own. */
export function ownerScope(req: Request): string | null {
  const auth = getAuth(req);
  return auth.role === "admin" ? null : auth.userId;
}
