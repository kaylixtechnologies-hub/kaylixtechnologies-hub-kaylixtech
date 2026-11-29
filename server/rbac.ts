import type { Request, Response, NextFunction } from 'express';
import { db } from './db.ts';
import { verifySessionToken } from './crypto.ts';

export interface AuthContext {
  userId: number;
  email: string;
  fullName: string;
  roleId: number;
  roleCode:
    | 'director_admin'
    | 'location_manager'
    | 'front_desk_staff'
    | 'accountant'
    | 'recreational_bar_staff'
    | 'accessories_health_staff'
    | 'standard_member'
    | (string & {});
  roleName: string;
  hierarchyLevel: number;
  memberId: number | null;
  permissions: Set<string>;
  scopedLocationIds: number[] | 'ALL';
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export function loadAuthContextForUserId(userId: number): AuthContext | null {
  const user = db
    .prepare(
      `SELECT u.id, u.email, u.full_name, u.role_id, u.member_id, u.status,
              r.code as role_code, r.name as role_name, r.hierarchy_level
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE u.id = ? AND u.status = 'active'`
    )
    .get(userId) as
    | {
        id: number;
        email: string;
        full_name: string;
        role_id: number;
        member_id: number | null;
        status: string;
        role_code: AuthContext['roleCode'];
        role_name: string;
        hierarchy_level: number;
      }
    | undefined;

  if (!user) return null;

  const permRows = db
    .prepare(
      `SELECT p.code
       FROM role_permissions rp
       JOIN permissions p ON p.id = rp.permission_id
       WHERE rp.role_id = ?`
    )
    .all(user.role_id) as Array<{ code: string }>;

  const permissions = new Set(permRows.map((p) => p.code));

  let scopedLocationIds: number[] | 'ALL' = 'ALL';
  if (user.role_code !== 'director_admin') {
    const scopeRows = db
      .prepare('SELECT location_id FROM user_location_scopes WHERE user_id = ?')
      .all(user.id) as Array<{ location_id: number }>;
    scopedLocationIds = scopeRows.map((r) => r.location_id);
  }

  return {
    userId: user.id,
    email: user.email,
    fullName: user.full_name,
    roleId: user.role_id,
    roleCode: user.role_code,
    roleName: user.role_name,
    hierarchyLevel: user.hierarchy_level,
    memberId: user.member_id,
    permissions,
    scopedLocationIds,
  };
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  // Support SSE EventSource token via query param only for GET /api/events/stream
  if (req.method === 'GET' && req.path === '/api/events/stream' && typeof req.query.token === 'string') {
    return req.query.token;
  }
  return null;
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Missing Bearer token.' });
    return;
  }
  const claims = verifySessionToken(token);
  if (!claims) {
    res.status(401).json({ error: 'Session token is invalid or expired.' });
    return;
  }

  const ctx = loadAuthContextForUserId(claims.sub);
  if (!ctx) {
    res.status(401).json({ error: 'User account is inactive or unavailable.' });
    return;
  }

  req.auth = ctx;
  next();
}

export function requirePermission(permissionCode: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!req.auth.permissions.has(permissionCode)) {
      db.prepare(
        `INSERT INTO rbac_audit_logs (
          actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details
        ) VALUES (?, ?, ?, ?, ?, 'DENIED', ?)`
      ).run(
        req.auth.userId,
        req.auth.email,
        req.auth.roleCode,
        `${req.method} ${req.originalUrl}`,
        permissionCode,
        `Role '${req.auth.roleName}' lacks required permission '${permissionCode}'.`
      );
      res.status(403).json({
        error: `Forbidden: Your role (${req.auth.roleName}) does not have the '${permissionCode}' permission.`,
        requiredPermission: permissionCode,
        currentRole: req.auth.roleCode,
      });
      return;
    }
    next();
  };
}

export function getAuthorizedLocationClause(
  auth: AuthContext,
  columnName = 'location_id'
): { clause: string; params: number[] } {
  if (auth.scopedLocationIds === 'ALL') {
    return { clause: '1=1', params: [] };
  }
  if (auth.scopedLocationIds.length === 0) {
    return { clause: '1=0', params: [] };
  }
  const placeholders = auth.scopedLocationIds.map(() => '?').join(', ');
  return {
    clause: `${columnName} IN (${placeholders})`,
    params: auth.scopedLocationIds,
  };
}
