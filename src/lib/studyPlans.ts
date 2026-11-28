import { supabase } from './supabase';
import type { PublishedQuestion, QuestionProgressStatus } from './academic';
import { questionAnalysis } from './academic';

const projectUrl = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, '');
const publicKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
const apiBase = import.meta.env.VITE_API_URL?.replace(/\/$/, '') || 'http://localhost:8000';
export type PlanMode = 'regular' | 'quick_revision' | 'last_minute';
export type SavedPlanTask = { id: string; scheduled_for: string; title: string; estimated_minutes: number | null; status: 'pending' | 'completed' | 'skipped'; question_id: string | null };
export type SavedPlan = { id: string; exam_date: string | null; available_hours_per_day: number; mode: PlanMode; study_plan_tasks: SavedPlanTask[]; note?: string };

async function credentials() {
  if (!projectUrl || !publicKey || !supabase) throw new Error('Supabase is not configured.');
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error('Sign in to create and sync a study plan.');
  return { userId: data.session.user.id, token: data.session.access_token };
}

async function database<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${projectUrl}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: publicKey!, Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers || {}) },
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`Study plan storage failed (${response.status}). Apply the migrations and check your student RLS policies.`);
  return body as T;
}

export async function loadStudyPlan(subjectId: string): Promise<SavedPlan | null> {
  const { token } = await credentials();
  const params = new URLSearchParams({
    select: 'id,exam_date,available_hours_per_day,mode,study_plan_tasks(id,scheduled_for,title,estimated_minutes,status,question_id)',
    subject_id: `eq.${subjectId}`, order: 'updated_at.desc', limit: '1',
    'study_plan_tasks.order': 'scheduled_for.asc',
  });
  const records = await database<SavedPlan[]>(`study_plans?${params}`, token);
  return records[0] || null;
}

export async function createStudyPlan(subjectId: string, examDate: string, hoursPerDay: number, mode: PlanMode, questions: PublishedQuestion[], progress: Record<string, QuestionProgressStatus>): Promise<SavedPlan> {
  const { token } = await credentials();
  if (!questions.length) throw new Error('This subject has no published verified questions to schedule yet.');
  const response = await fetch(`${apiBase}/api/plans/draft`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      exam_date: examDate, available_hours_per_day: hoursPerDay, mode,
      questions: questions.map(question => {
        const analysis = questionAnalysis(question);
        return { question_id: question.id, text: question.question_text, unit_number: analysis?.syllabus_units?.unit_number, marks: question.marks, exam_year: question.source_exam_year, priority: analysis?.priority || undefined, progress_status: progress[question.id] || 'not_started' };
      }),
      completed_question_ids: questions.filter(question => progress[question.id] === 'completed').map(question => question.id),
    }),
  });
  const draft = await response.json().catch(() => ({})) as { tasks?: Array<{ day: string; question_indexes: number[]; suggested_hours: number }>; note?: string; detail?: string };
  if (!response.ok) throw new Error(draft.detail || `Planner service failed (${response.status}).`);
  const taskRows = (draft.tasks || []).flatMap(day => day.question_indexes.map(index => {
    const question = questions[index];
    if (!question) return null;
    const analysis = questionAnalysis(question);
    const lead = question.question_text.replace(/\s+/g, ' ').trim();
    return {
      scheduled_for: day.day, question_id: question.id, unit_id: analysis?.syllabus_units?.id || null,
      title: `${analysis?.syllabus_units?.unit_number ? `Unit ${analysis.syllabus_units.unit_number} · ` : ''}Q${question.question_number || '—'} · ${lead.slice(0, 120)}${lead.length > 120 ? '…' : ''}`,
      estimated_minutes: 15, status: 'pending',
    };
  }).filter((task): task is NonNullable<typeof task> => task !== null));
  const rpcTasks = taskRows.map(({ scheduled_for, title, estimated_minutes, status, question_id, unit_id }) => ({ scheduled_for, title, estimated_minutes, status, question_id, unit_id }));
  const planId = await database<string>('rpc/save_study_plan', token, {
    method: 'POST', body: JSON.stringify({ p_subject_id: subjectId, p_exam_date: examDate, p_mode: mode, p_available_hours_per_day: hoursPerDay, p_tasks: rpcTasks }),
  });
  const saved = await loadStudyPlan(subjectId);
  if (!saved || saved.id !== planId) throw new Error('Plan creation did not return the saved plan. Refresh the planner and try again.');
  return { ...saved, note: draft.note };
}

export async function setPlanTaskStatus(taskId: string, status: SavedPlanTask['status']): Promise<void> {
  const { token } = await credentials();
  await database<null>(`study_plan_tasks?id=eq.${taskId}`, token, {
    method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status }),
  });
}
