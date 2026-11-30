import { supabase } from './supabase';

const apiBase = import.meta.env.VITE_API_URL?.replace(/\/$/, '') || 'http://localhost:8000';

export type AcademicSubject = {
  id: string;
  code: string;
  name: string;
  departments?: { name: string } | null;
  regulations?: { name: string } | null;
  semesters?: { number: number } | null;
  syllabus_versions?: Array<{ id: string; version_label: string; source_url: string | null; approved_at: string | null; syllabus_units?: Array<{ id: string; unit_number: number; title: string; syllabus_topics?: Array<{ id: string; title: string }> }> }>;
};
export type PendingPaper = { id: string; subject_id: string; exam_year: number | null; exam_session: string | null; paper_format: string | null; source_name: string | null; source_url: string | null; permission_confirmed: boolean; analysis_jobs?: Array<{ id: string; status: string; error_code: string | null }> };
export type SimilarGroup = { id: string; label: string; reason: string; confidence: number; question_group_members: Array<{ question_id: string; extracted_questions: { question_number: string | null; question_text: string; question_papers: { exam_year: number | null } | Array<{ exam_year: number | null }> } | Array<{ question_number: string | null; question_text: string; question_papers: { exam_year: number | null } | Array<{ exam_year: number | null }> }> }> };
export type ExtractedQuestion = { id: string; question_number: string | null; part: 'A' | 'B' | 'C' | null; marks: number | null; question_text: string; extraction_method: string; question_analysis?: { verification_status: string; syllabus_unit_id: string | null; topic_id: string | null; confidence: number | null; priority: string | null; priority_reason: { ai_suggestion_rationale?: string; [key: string]: unknown } | null } | null };

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error('Sign in before using admin tools.');
  const headers = new Headers(options.headers);
  headers.set('Authorization', `Bearer ${data.session.access_token}`);
  const response = await fetch(`${apiBase}${path}`, {
    ...options,
    headers,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.detail || `Request failed (${response.status}).`);
  return payload as T;
}

export async function checkAdmin() {
  try { await request('/api/admin/me'); return true; }
  catch { return false; }
}
export const getAdminSubjects = () => request<AcademicSubject[]>('/api/academic/subjects');
function safeExternalUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch { return null; }
}
export async function getPendingPapers(): Promise<PendingPaper[]> {
  const papers = await request<PendingPaper[]>('/api/admin/papers');
  return papers.map(paper => ({ ...paper, source_url: safeExternalUrl(paper.source_url) }));
}
export const getSimilarGroups = (subjectId: string) => request<SimilarGroup[]>(`/api/admin/subjects/${subjectId}/similar-groups`);
export const analyzeSimilarGroups = (subjectId: string) => request<{ groups_suggested: number; questions_considered: number; provider_calls: number; status: string }>(`/api/admin/subjects/${subjectId}/similarity-analysis`, { method: 'POST' });
export const reviewSimilarGroup = (groupId: string, verification_status: 'verified' | 'rejected') => request(`/api/admin/similar-groups/${groupId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ verification_status }) });
export const confirmPaperPermission = (paperId: string) => request(`/api/admin/papers/${paperId}/permission`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ permission_confirmed: true }) });
export const getPaperQuestions = (paperId: string) => request<ExtractedQuestion[]>(`/api/admin/papers/${paperId}/questions`);
export const analyzeQuestion = (questionId: string) => request<{ cached: boolean; syllabus_unit_id: string | null; topic_id: string | null; confidence: number; priority_reason: { ai_suggestion_rationale?: string } }>(`/api/admin/questions/${questionId}/analyze`, { method: 'POST' });
export const addManualQuestion = (paperId: string, body: { question_number: string; part: string | null; marks: number | null; question_text: string }) => request(`/api/admin/papers/${paperId}/questions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const getJob = (jobId: string) => request<{ status: string; error_code: string | null }>(`/api/admin/jobs/${jobId}`);
export const publishPaper = (paperId: string) => request<{ published_question_count: number; rejected_question_count: number }>(`/api/admin/papers/${paperId}/publish`, { method: 'POST' });
export const createSubject = (subject: Record<string, string | number>) => request<{ subject: { id: string; code: string; name: string } }>('/api/admin/subjects', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(subject) });
export const createSyllabus = (subjectId: string, versionLabel: string, sourceUrl: string, units: Array<{ unit_number: number; title: string; topics: string[] }>) => request<{ syllabus_version_id: string }>('/api/admin/syllabi', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subject_id: subjectId, version_label: versionLabel, source_url: sourceUrl, units }) });
export const approveSyllabus = (versionId: string) => request(`/api/admin/syllabi/${versionId}/approve`, { method: 'POST' });

export async function uploadPaper(subjectId: string, file: File, examYear: string, examSession: string, paperFormat: string, sourceName: string, sourceUrl: string, permissionConfirmed: boolean) {
  const form = new FormData();
  form.set('subject_id', subjectId);
  form.set('file', file);
  form.set('permission_confirmed', String(permissionConfirmed));
  if (examYear) form.set('exam_year', examYear);
  if (examSession) form.set('exam_session', examSession);
  if (paperFormat) form.set('paper_format', paperFormat);
  if (sourceName) form.set('source_name', sourceName);
  if (sourceUrl) form.set('source_url', sourceUrl);
  return request<{ paper: { id: string }; job_id: string; message: string }>('/api/admin/papers', { method: 'POST', body: form });
}

export async function saveQuestionReview(question: ExtractedQuestion, unitId: string, topicId: string, confidence: string, priority: string, verificationStatus: 'needs_review' | 'verified' | 'rejected') {
  return request(`/api/admin/questions/${question.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      question_text: question.question_text,
      question_number: question.question_number,
      part: question.part,
      marks: question.marks,
      syllabus_unit_id: unitId || null,
      topic_id: topicId || null,
      confidence: confidence ? Number(confidence) : null,
      priority: priority || null,
      verification_status: verificationStatus,
    }),
  });
}
