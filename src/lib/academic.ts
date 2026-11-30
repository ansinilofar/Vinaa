import { supabase } from './supabase';

const projectUrl = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, '');
const publicKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

function safeExternalUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch { return null; }
}

export type CatalogSubject = {
  id: string;
  code: string;
  name: string;
  universityId?: string;
  university?: string;
  degreeId?: string;
  degree?: string;
  departmentId?: string;
  department: string;
  regulationId?: string;
  regulation: string;
  semesterId?: string;
  semester: number | null;
};
export type StudentDashboardSubject = CatalogSubject & { last_accessed_at: string; total_questions: number; completed_questions: number; need_revision_questions: number; difficult_questions: number };
export type StudentAcademicProfile = { id: string; full_name: string; college_name: string | null; degree_name: string | null; department_name: string | null; regulation_name: string | null; semester_number: number | null; degree_id: string | null; department_id: string | null; regulation_id: string | null; semester_id: string | null };

export async function getAcademicCatalog(): Promise<CatalogSubject[]> {
  if (!projectUrl || !publicKey) throw new Error('Supabase is not configured.');
  const params = new URLSearchParams({ select: 'id,code,name,university_id,degree_id,department_id,regulation_id,semester_id,universities(name),degrees(name),departments(name),regulations(name),semesters(number)', order: 'code,id' });
  params.set('limit', '500');
  const raw: Array<{ id: string; code: string; name: string; university_id: string; degree_id: string; department_id: string; regulation_id: string; semester_id: string; universities?: { name: string } | Array<{ name: string }> | null; degrees?: { name: string } | Array<{ name: string }> | null; departments?: { name: string } | Array<{ name: string }> | null; regulations?: { name: string } | Array<{ name: string }> | null; semesters?: { number: number } | Array<{ number: number }> | null }> = [];
  for (let from = 0; ; from += 500) {
    params.set('offset', String(from));
    const response = await fetch(`${projectUrl}/rest/v1/subjects?${params}`, { headers: { apikey: publicKey } });
    if (!response.ok) throw new Error(`Could not load subjects (${response.status}). Check the catalog migration and read policies.`);
    const page = await response.json() as typeof raw;
    raw.push(...page);
    if (page.length < 500) break;
  }
  type Related<T> = T | T[] | null | undefined;
  const first = <T,>(value: Related<T>): T | null => Array.isArray(value) ? value[0] || null : value || null;
  return raw.map(row => ({
    id: row.id, code: row.code, name: row.name,
    universityId: row.university_id,
    university: first(row.universities)?.name || 'University unavailable',
    degreeId: row.degree_id,
    degree: first(row.degrees)?.name || 'Degree unavailable',
    departmentId: row.department_id,
    department: first(row.departments)?.name || 'Department unavailable',
    regulationId: row.regulation_id,
    regulation: first(row.regulations)?.name || 'Regulation unavailable',
    semesterId: row.semester_id,
    semester: first(row.semesters)?.number ?? null,
  }));
}

export async function recordSubjectAccess(subjectId: string): Promise<void> {
  const { userId, token } = await studentAccess();
  const response = await fetch(`${projectUrl}/rest/v1/subject_history?on_conflict=student_id,subject_id`, {
    method: 'POST',
    headers: { apikey: publicKey!, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ student_id: userId, subject_id: subjectId, last_accessed_at: new Date().toISOString() }),
  });
  if (!response.ok) throw new Error(`Could not save subject history (${response.status}). Check the subject-history migration and RLS policies.`);
}

export async function getStudentDashboard(): Promise<StudentDashboardSubject[]> {
  const { token } = await studentAccess();
  const response = await fetch(`${projectUrl}/rest/v1/rpc/get_student_dashboard`, {
    method: 'POST',
    headers: { apikey: publicKey!, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (!response.ok) throw new Error(`Could not load your dashboard statistics (${response.status}). Apply the dashboard migration and check your RLS policies.`);
  return await response.json() as StudentDashboardSubject[];
}

export type PublishedQuestion = {
  id: string;
  question_number: string | null;
  part: 'A' | 'B' | 'C' | null;
  marks: number | null;
  question_text: string;
  source_exam_year?: number | null;
  source_exam_session?: string | null;
  source_paper_format?: string | null;
  source_paper_name?: string | null;
  source_paper_url?: string | null;
  repetition_count: number;
  related_exam_years: number[];
  similar_repetition_count: number;
  similar_concepts: string[];
  question_analysis: {
    verification_status: string;
    priority: 'high' | 'medium' | 'low' | null;
    confidence: number | null;
    priority_reason?: { priority_source?: string; priority_score?: number; explanation?: string[]; ai_suggestion_rationale?: string };
    syllabus_units?: { id: string; unit_number: number; title: string } | null;
  } | Array<{
    verification_status: string;
    priority: 'high' | 'medium' | 'low' | null;
    confidence: number | null;
    priority_reason?: { priority_source?: string; priority_score?: number; explanation?: string[]; ai_suggestion_rationale?: string };
    syllabus_units?: { id: string; unit_number: number; title: string } | null;
  }> | null;
};

export async function getPublishedQuestions(subjectCode: string, departmentName?: string, regulationName?: string, subjectId?: string): Promise<PublishedQuestion[]> {
  if (!projectUrl || !publicKey) throw new Error('Supabase is not configured. Add the project URL and public key to .env.local, then restart Vite.');
  const headers = { apikey: publicKey };
  const subjectParams = new URLSearchParams({ select: 'id,departments(name),regulations(name)', ...(subjectId ? { id: `eq.${subjectId}` } : { code: `eq.${subjectCode.trim().toUpperCase()}` }) });
  if (!subjectId && departmentName) subjectParams.set('departments.name', `eq.${departmentName.trim()}`);
  if (!subjectId && regulationName) subjectParams.set('regulations.name', `eq.${regulationName.trim()}`);
  const subjectResponse = await fetch(`${projectUrl}/rest/v1/subjects?${subjectParams}`, { headers });
  if (!subjectResponse.ok) throw new Error(`Could not read the academic catalog (${subjectResponse.status}). Apply the Supabase migration and check the project URL/key.`);
  const subjects = await subjectResponse.json() as Array<{ id: string }>;
  if (!subjects[0]) return [];
  if (subjects.length > 1) throw new Error('This subject code matches multiple catalog entries. Select the exact university, department, regulation, and semester record.');

  const paperParams = new URLSearchParams({
    select: 'id,exam_year,exam_session,paper_format,source_name,source_url,extracted_questions(id,question_number,part,marks,question_text,question_analysis(verification_status,priority,confidence,priority_reason,syllabus_units(id,unit_number,title)))',
    subject_id: `eq.${subjects[0].id}`,
    status: 'eq.approved',
    order: 'exam_year.desc',
  });
  const paperResponse = await fetch(`${projectUrl}/rest/v1/question_papers?${paperParams}`, { headers });
  if (!paperResponse.ok) throw new Error(`Could not load published question papers (${paperResponse.status}). Check the database migration and read policies.`);
  const papers = await paperResponse.json() as Array<{ exam_year: number | null; exam_session: string | null; paper_format: string | null; source_name: string | null; source_url: string | null; extracted_questions?: PublishedQuestion[] }>;
  const published = papers.flatMap(paper => (paper.extracted_questions || []).map(question => ({ ...question, source_exam_year: paper.exam_year, source_exam_session: paper.exam_session, source_paper_format: paper.paper_format, source_paper_name: paper.source_name, source_paper_url: safeExternalUrl(paper.source_url), repetition_count: 1, related_exam_years: [] as number[], similar_repetition_count: 1, similar_concepts: [] as string[] }))).filter(question => {
    const analysis = Array.isArray(question.question_analysis) ? question.question_analysis[0] : question.question_analysis;
    return analysis?.verification_status === 'verified';
  });
  const groupParams = new URLSearchParams({
    select: 'question_group_members(question_id,extracted_questions(question_papers(exam_year)))',
    subject_id: `eq.${subjects[0].id}`,
    group_type: 'eq.exact',
    verification_status: 'eq.verified',
  });
  const groupResponse = await fetch(`${projectUrl}/rest/v1/question_groups?${groupParams}`, { headers });
  if (!groupResponse.ok) throw new Error(`Could not load verified repetition groups (${groupResponse.status}).`);
  type Group = { question_group_members?: Array<{ question_id: string; extracted_questions?: { question_papers?: { exam_year: number | null } | Array<{ exam_year: number | null }> } | Array<{ question_papers?: { exam_year: number | null } | Array<{ exam_year: number | null }> }> }> };
  const groups = await groupResponse.json() as Group[];
  const repetitionByQuestion = new Map<string, { count: number; years: Set<number> }>();
  for (const group of groups) {
    const members = group.question_group_members || [];
    const years = new Set<number>();
    for (const member of members) {
      const extracted = Array.isArray(member.extracted_questions) ? member.extracted_questions : member.extracted_questions ? [member.extracted_questions] : [];
      for (const question of extracted) {
        const papers = Array.isArray(question.question_papers) ? question.question_papers : question.question_papers ? [question.question_papers] : [];
        for (const paper of papers) if (paper.exam_year) years.add(paper.exam_year);
      }
    }
    for (const member of members) repetitionByQuestion.set(member.question_id, { count: members.length, years });
  }
  const similarParams = new URLSearchParams({
    select: 'label,question_group_members(question_id)',
    subject_id: `eq.${subjects[0].id}`,
    group_type: 'eq.similar',
    verification_status: 'eq.verified',
  });
  const similarResponse = await fetch(`${projectUrl}/rest/v1/question_groups?${similarParams}`, { headers });
  if (!similarResponse.ok) throw new Error(`Could not load verified similar question groups (${similarResponse.status}).`);
  const similarGroups = await similarResponse.json() as Array<{ label: string | null; question_group_members?: Array<{ question_id: string }> }>;
  const similarityByQuestion = new Map<string, { count: number; concepts: string[] }>();
  for (const group of similarGroups) {
    const members = group.question_group_members || [];
    for (const member of members) {
      const current = similarityByQuestion.get(member.question_id) || { count: 1, concepts: [] };
      current.count = Math.max(current.count, members.length);
      if (group.label && !current.concepts.includes(group.label)) current.concepts.push(group.label);
      similarityByQuestion.set(member.question_id, current);
    }
  }
  return published.map(question => {
    const repetition = repetitionByQuestion.get(question.id);
    const similarity = similarityByQuestion.get(question.id);
    return {
      ...question,
      ...(repetition ? { repetition_count: repetition.count, related_exam_years: [...repetition.years].sort() } : {}),
      ...(similarity ? { similar_repetition_count: similarity.count, similar_concepts: similarity.concepts } : {}),
    };
  });
}

export function questionAnalysis(question: PublishedQuestion) {
  return Array.isArray(question.question_analysis) ? question.question_analysis[0] : question.question_analysis;
}
export type QuestionProgressStatus = 'not_started' | 'completed' | 'need_revision' | 'difficult';

async function studentAccess() {
  if (!projectUrl || !publicKey || !supabase) throw new Error('Supabase is not configured.');
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error('Sign in to sync question progress.');
  return { userId: data.session.user.id, token: data.session.access_token };
}

export async function getStudentProfile(): Promise<StudentAcademicProfile | null> {
  const { userId, token } = await studentAccess();
  const params = new URLSearchParams({ select: 'id,full_name,college_name,degree_name,department_name,regulation_name,semester_number,degree_id,department_id,regulation_id,semester_id', id: `eq.${userId}`, limit: '1' });
  const response = await fetch(`${projectUrl}/rest/v1/student_profiles?${params}`, { headers: { apikey: publicKey!, Authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error(`Could not load your student profile (${response.status}). Apply the profile migration and check your RLS policies.`);
  const profiles = await response.json() as StudentAcademicProfile[];
  return profiles[0] || null;
}

export async function updateStudentProfile(profile: Omit<StudentAcademicProfile, 'id'>): Promise<void> {
  const { userId, token } = await studentAccess();
  const response = await fetch(`${projectUrl}/rest/v1/student_profiles?id=eq.${userId}`, {
    method: 'PATCH',
    headers: { apikey: publicKey!, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify(profile),
  });
  if (!response.ok) throw new Error(`Could not save your profile (${response.status}). Check the profile migration and your RLS policy.`);
}

export async function getQuestionProgress(questionIds: string[]): Promise<Record<string, QuestionProgressStatus>> {
  if (!questionIds.length) return {};
  const { userId, token } = await studentAccess();
  const params = new URLSearchParams({
    select: 'question_id,status',
    student_id: `eq.${userId}`,
    question_id: `in.(${questionIds.join(',')})`,
  });
  const response = await fetch(`${projectUrl}/rest/v1/student_question_progress?${params}`, {
    headers: { apikey: publicKey!, Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`Could not load your progress (${response.status}). Check the migration and student data access policies.`);
  const records = await response.json() as Array<{ question_id: string; status: QuestionProgressStatus }>;
  return Object.fromEntries(records.map(record => [record.question_id, record.status]));
}

export async function saveQuestionProgress(questionId: string, status: QuestionProgressStatus): Promise<void> {
  const { userId, token } = await studentAccess();
  const response = await fetch(`${projectUrl}/rest/v1/student_question_progress?on_conflict=student_id,question_id`, {
    method: 'POST',
    headers: {
      apikey: publicKey!,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify({ student_id: userId, question_id: questionId, status, updated_at: new Date().toISOString() }),
  });
  if (!response.ok) throw new Error(`Could not save your progress (${response.status}). Your status was not synced.`);
}
