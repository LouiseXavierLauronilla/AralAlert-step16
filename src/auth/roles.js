// The three roles and the page each one lands on after signing in.

export const ROLES = ['admin', 'adviser', 'student'];

const ROLE_HOME = {
  admin: '/admin/dashboard',
  adviser: '/adviser/dashboard',
  student: '/student/status',
};

export const CHANGE_PASSWORD_PAGE = '/change-password';

export function homeFor(role) {
  return ROLE_HOME[role] ?? '/';
}

// Where to send someone right after sign-in or when they open /login while signed in.
export function landingFor(user) {
  return user.mustChangePassword ? CHANGE_PASSWORD_PAGE : homeFor(user.role);
}
