export type Role = 'ADMIN' | 'MANAGER' | 'EMPLOYEE';

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface UserSummary {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export interface Paged<T> {
  total: number;
  page: number;
  pageSize: number;
  items: T[];
}

export type Priority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type TaskStatus = 'ASSIGNED' | 'IN_PROGRESS' | 'SUBMITTED' | 'GRADED';

export interface Team {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  manager: UserSummary;
  members: UserSummary[];
}

export interface TaskSummary {
  id: string;
  title: string;
  priority: Priority;
  status: TaskStatus;
  dueAt: string;
  createdAt: string;
  startedAt: string | null;
  submittedAt: string | null;
  gradedAt: string | null;
  createdBy: UserSummary;
  team: { id: string; name: string } | null;
  assignees: UserSummary[];
  _count: { comments: number };
}

export interface TaskComment {
  id: string;
  body: string;
  createdAt: string;
  author: UserSummary;
}

export interface TaskDetail extends TaskSummary {
  description: string;
  files: StoredFile[];
  comments: TaskComment[];
  permissions: { canManage: boolean; isAssignee: boolean };
}

export interface Assignable {
  teams: { id: string; name: string; memberCount: number }[];
  employees: UserSummary[];
}

export interface StoredFile {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  createdAt: string;
  uploadedBy: UserSummary;
}

export interface Submission {
  id: string;
  version: number;
  notes: string;
  createdAt: string;
  submittedBy: UserSummary;
  files: StoredFile[];
  snapshot: { id: string; label: string; createdAt: string } | null;
}

export type CollabAccess = 'write' | 'read';

export interface CodeFile {
  id: string;
  path: string;
  language: string;
  lastEditedAt: string | null;
  updatedAt: string;
}

export interface SnapshotSummary {
  id: string;
  label: string;
  createdAt: string;
  createdBy: UserSummary;
}

export interface SnapshotDetail extends SnapshotSummary {
  files: { path: string; language: string; content: string }[];
}

export interface WorkspaceData {
  id: string;
  task: { id: string; title: string; status: TaskStatus };
  access: CollabAccess;
  me: { id: string; color: string };
  files: CodeFile[];
  snapshots: SnapshotSummary[];
}
