import type { AppRole } from "@voicebridge/shared";

export interface AuthContext {
  userId: string;
  email: string | null;
  role: AppRole;
  token: string;
}

declare global {
  namespace Express {
    interface Request {
      rawBody?: Buffer;
      auth?: AuthContext;
      id?: string;
    }
  }
}

export {};
