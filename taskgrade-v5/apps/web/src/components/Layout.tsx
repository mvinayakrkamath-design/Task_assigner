import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import type { Role } from '../types';
import { initials } from './ui';

interface NavItem {
  to: string;
  label: string;
  roles?: Role[];
}

const NAV: NavItem[] = [
  { to: '/', label: 'Dashboard' },
  { to: '/tasks', label: 'Tasks' },
  { to: '/grade-history', label: 'Grade History', roles: ['EMPLOYEE'] },
  { to: '/teams', label: 'Teams' },
  { to: '/admin/users', label: 'Users', roles: ['ADMIN'] },
];

export function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  if (!user) return null;

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          Task<span>Grade</span>
        </div>
        <nav>
          {NAV.filter((n) => !n.roles || n.roles.includes(user.role)).map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
              {n.label}
            </NavLink>
          ))}
        </nav>
      </aside>
      <div className="main">
        <header className="topbar">
          <div className="spacer" />
          <div className="user-chip" title={user.email}>
            <span className="avatar">{initials(user.name)}</span>
            <span>
              {user.name}
              <small>{user.role.toLowerCase()}</small>
            </span>
          </div>
          <button className="btn btn-ghost" onClick={() => navigate('/change-password')}>
            Password
          </button>
          <button
            className="btn btn-ghost"
            onClick={async () => {
              await logout();
              navigate('/login');
            }}
          >
            Sign out
          </button>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
