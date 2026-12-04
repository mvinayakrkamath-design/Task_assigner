import { useAuth } from '../auth';
import { Card } from '../components/ui';

export function DashboardPage() {
  const { user } = useAuth();
  return (
    <>
      <h1>Welcome, {user?.name.split(' ')[0]}</h1>
      <Card title="Getting started">
        <p>
          You are signed in as <strong>{user?.role.toLowerCase()}</strong>. Task management, the collaborative code editor,
          grading and analytics arrive in the following versions.
        </p>
      </Card>
    </>
  );
}
