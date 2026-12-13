// Reads and writes the users table. Rows come back in camelCase; the password
// hash only leaves this file inside the object the login code asks for.

const COLUMNS = `id, email, password_hash, full_name, role, is_active, must_change_password, last_login_at, created_at`;

function toUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    fullName: row.full_name,
    role: row.role,
    isActive: row.is_active,
    mustChangePassword: row.must_change_password,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
  };
}

// What the admin's user list shows.
export function toAdminUser(user) {
  return {
    ...toPublicUser(user),
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
}

// Makes % and _ in a search box mean themselves in an ILIKE pattern.
function likePattern(text) {
  return `%${text.replace(/[\\%_]/g, '\\$&')}%`;
}

const UPDATABLE = { email: 'email', fullName: 'full_name', role: 'role', isActive: 'is_active' };
const LIST_LIMIT = 500;

// What the browser may see about a user.
export function toPublicUser(user) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    mustChangePassword: user.mustChangePassword,
  };
}

export function createUsersService(pool) {
  return {
    async findById(id) {
      const { rows } = await pool.query(`SELECT ${COLUMNS} FROM users WHERE id = $1`, [id]);
      return toUser(rows[0]);
    },

    async findByEmail(email) {
      const { rows } = await pool.query(
        `SELECT ${COLUMNS} FROM users WHERE lower(email) = lower($1)`,
        [email],
      );
      return toUser(rows[0]);
    },

    async recordLogin(id) {
      await pool.query('UPDATE users SET last_login_at = now() WHERE id = $1', [id]);
    },

    // A password the person chose ends the "choose a new password" requirement;
    // a temporary one from an admin starts it.
    async setPassword(id, passwordHash, { mustChangePassword = false } = {}) {
      await pool.query(
        'UPDATE users SET password_hash = $2, must_change_password = $3 WHERE id = $1',
        [id, passwordHash, mustChangePassword],
      );
    },

    async list({ q, role } = {}) {
      const { rows } = await pool.query(
        `SELECT ${COLUMNS} FROM users
         WHERE ($1::text IS NULL OR role = $1)
           AND ($2::text IS NULL OR full_name ILIKE $2 OR email ILIKE $2)
         ORDER BY full_name, id
         LIMIT ${LIST_LIMIT}`,
        [role ?? null, q ? likePattern(q) : null],
      );
      return rows.map(toUser);
    },

    // Throws the database's unique-violation error when the email is taken.
    async create({ email, passwordHash, fullName, role }) {
      const { rows } = await pool.query(
        `INSERT INTO users (email, password_hash, full_name, role, must_change_password)
         VALUES ($1, $2, $3, $4, true) RETURNING ${COLUMNS}`,
        [email, passwordHash, fullName, role],
      );
      return toUser(rows[0]);
    },

    // Only email, fullName, role and isActive can change here; anything else is ignored.
    async update(id, changes) {
      const sets = [];
      const values = [id];
      for (const [key, column] of Object.entries(UPDATABLE)) {
        if (changes[key] === undefined) continue;
        values.push(changes[key]);
        sets.push(`${column} = $${values.length}`);
      }
      if (sets.length === 0) return this.findById(id);
      const { rows } = await pool.query(
        `UPDATE users SET ${sets.join(', ')} WHERE id = $1 RETURNING ${COLUMNS}`,
        values,
      );
      return toUser(rows[0]);
    },

    // Signs the account out on every device.
    async revokeSessions(id) {
      await pool.query(`DELETE FROM session WHERE sess->>'userId' = $1::text`, [id]);
    },

    async pruneExpiredSessions() {
      await pool.query('DELETE FROM session WHERE expire < now()');
    },
  };
}
