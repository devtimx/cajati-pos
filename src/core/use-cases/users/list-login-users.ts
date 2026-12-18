import type { UserRole } from '../../domain/entities';
import type { CheckoutRepositories } from '../../ports/repositories';

export interface LoginUserSummary {
  id: string;
  name: string;
  role: UserRole;
  /** True when the account can also sign in with a password. */
  hasPassword: boolean;
}

/** Sanitized directory for the login screen (never exposes hashes). */
export class ListLoginUsers {
  constructor(private readonly repositories: CheckoutRepositories) {}

  async execute(): Promise<LoginUserSummary[]> {
    const users = await this.repositories.users.list();
    return users
      .filter((user) => user.active)
      .map((user) => ({
        id: user.id,
        name: user.name,
        role: user.role,
        hasPassword: user.passwordHash !== null,
      }))
      .sort((left, right) => left.name.localeCompare(right.name, 'es-MX'));
  }
}
