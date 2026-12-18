import { useEffect, useState } from 'react';
import { primaryRole } from '../../auth/roles';
import { GraduationCap, LayoutGrid, Presentation, UserCheck, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, Spinner } from '../../components/atoms';
import { StatCard } from '../../components/molecules';
import type { StatCardTone } from '../../components/molecules';
import { useAuth } from '../../context/AuthContext';
import { navItemsForRoles, navItems } from '../../routes/routeRegistry';
import { identityService } from '../../services/identityService';
import type { Role } from '../../types/auth';

const roleIntro: Record<Role, string> = {
  ADMIN: "Here's an overview of the people on your platform.",
  TRAINER: 'Your courses and learners are waiting — jump back in below.',
  LEARNER: 'Keep up the momentum and pick up where you left off.',
};

/** Quick links per role (only shown if the role may open the route). */
const quickLinks: Record<Exclude<Role, 'ADMIN'>, { path: string; caption: string }[]> = {
  TRAINER: [
    { path: '/courses', caption: 'Manage your courses' },
    { path: '/learn', caption: 'Course content' },
    { path: '/notifications', caption: 'Latest updates' },
    { path: '/dashboard', caption: 'Reports & analytics' },
  ],
  LEARNER: [
    { path: '/courses', caption: 'Browse the catalog' },
    { path: '/learn', caption: 'Continue learning' },
    { path: '/enrollments', caption: 'Your enrolled courses' },
    { path: '/notifications', caption: 'Latest updates' },
  ],
};
const quickLinkTones: StatCardTone[] = ['primary', 'green', 'amber', 'sky'];

interface UserStats {
  total: number;
  active: number;
  trainers: number;
  learners: number;
}

/** Admin stats use only data M1 owns (identityService). */
function AdminStats() {
  const [stats, setStats] = useState<UserStats | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const count = (filter: { role?: Role; status?: 'ACTIVE' }) =>
      identityService.listUsers({ page: 0, size: 1, ...filter }).then((page) => page.totalElements);
    Promise.all([
      count({}),
      count({ status: 'ACTIVE' }),
      count({ role: 'TRAINER' }),
      count({ role: 'LEARNER' }),
    ])
      .then(([total, active, trainers, learners]) => {
        if (!cancelled) setStats({ total, active, trainers, learners });
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  if (failed) {
    return (
      <div className="space-y-3">
        <Alert variant="error">Couldn't load the user statistics.</Alert>
        <Button
          variant="secondary"
          onClick={() => {
            setFailed(false);
            setAttempt((count) => count + 1);
          }}
        >
          Retry
        </Button>
      </div>
    );
  }
  if (!stats) {
    return (
      <div className="flex justify-center p-8">
        <Spinner label="Loading statistics…" />
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Users} label="Total users" value={stats.total} />
        <StatCard
          icon={UserCheck}
          tone="green"
          label="Active users"
          value={stats.active}
          subText={`${stats.total - stats.active} inactive`}
        />
        <StatCard icon={Presentation} tone="sky" label="Trainers" value={stats.trainers} />
        <StatCard icon={GraduationCap} tone="amber" label="Learners" value={stats.learners} />
      </div>
      <Link
        to="/admin/users"
        className="inline-block font-medium text-primary-600 hover:text-primary-700 hover:underline"
      >
        Manage users
      </Link>
    </div>
  );
}

function QuickLinks({ role }: { role: Exclude<Role, 'ADMIN'> }) {
  const allowed = navItemsForRoles(navItems, [role]);
  const links = quickLinks[role].flatMap((link) => {
    const item = allowed.find((candidate) => candidate.path === link.path);
    return item ? [{ ...link, label: item.label, icon: item.icon ?? LayoutGrid }] : [];
  });

  return (
    <nav aria-label="Quick links" className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
      {links.map((link, index) => (
        <Link
          key={link.path}
          to={link.path}
          className="block rounded-card transition-transform hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:outline-none"
        >
          <StatCard
            icon={link.icon}
            tone={quickLinkTones[index % quickLinkTones.length]}
            label={link.caption}
            value={link.label}
            className="h-full"
          />
        </Link>
      ))}
    </nav>
  );
}

/** Home page at "/": welcome card + role-specific StatCards. */
export default function DashboardPage() {
  const { user } = useAuth();
  if (!user) return null;
  // A user can have several roles; the dashboard shows the highest one (ADMIN > TRAINER > LEARNER).
  const role = primaryRole(user);

  return (
    <div className="space-y-6">
      <Card className="flex items-center justify-between gap-6">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Welcome back, {user.firstName}</h1>
          <p className="mt-2 text-gray-600">{roleIntro[role]}</p>
        </div>
        <span className="hidden h-20 w-20 shrink-0 items-center justify-center rounded-full bg-primary-100 text-primary-600 sm:flex">
          <GraduationCap aria-hidden="true" className="h-10 w-10" />
        </span>
      </Card>

      <section aria-labelledby="dashboard-overview" className="space-y-4">
        <h2 id="dashboard-overview" className="text-lg font-semibold text-gray-900">
          {role === 'ADMIN' ? 'Users at a glance' : 'Quick links'}
        </h2>
        {role === 'ADMIN' ? <AdminStats /> : <QuickLinks role={role} />}
      </section>
    </div>
  );
}
