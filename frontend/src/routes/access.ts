// The route rule (ProtectedRoute, LoginPage's "return to the remembered page", menus) lives with the
// other role helpers in auth/roles.ts: any of the user's roles must be allowed.
export { isAllowed as isRoleAllowed } from '../auth/roles';
