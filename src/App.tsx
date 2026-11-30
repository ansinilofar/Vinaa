import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { supabase, supabaseConfigured } from './lib/supabase';
import { getAcademicCatalog, getPublishedQuestions, getQuestionProgress, getStudentDashboard, getStudentProfile, recordSubjectAccess, saveQuestionProgress, updateStudentProfile, questionAnalysis, type CatalogSubject, type PublishedQuestion, type QuestionProgressStatus, type StudentAcademicProfile, type StudentDashboardSubject } from './lib/academic';
import { createStudyPlan, loadStudyPlan, setPlanTaskStatus, type PlanMode, type SavedPlan } from './lib/studyPlans';
import { checkAdmin } from './lib/admin';
import AdminPaperManager from './components/AdminPaperManager';

type IconName = 'book' | 'arrow' | 'check' | 'eye' | 'eyeoff' | 'spark' | 'calendar' | 'clock' | 'chevron' | 'plus' | 'leaf';
function Icon({ name, className = 'w-5 h-5' }: { name: IconName; className?: string }) {
  const paths: Record<IconName, ReactNode> = {
    book: <><path d="M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Z" /><path d="M12 6v14" /></>,
    arrow: <><path d="M4 12h15m-6-6 6 6-6 6" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    eye: <><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>,
    eyeoff: <><path d="m3 3 18 18M10 5c7-1 12 7 12 7a19 19 0 0 1-4 4M6 6a21 21 0 0 0-4 6s4 7 10 7c2 0 3-1 4-1" /></>,
    spark: <><path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z" /></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v5m10-5v5M3 11h18" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    chevron: <path d="m8 5 7 7-7 7" />,
    plus: <path d="M12 5v14M5 12h14" />,
    leaf: <><path d="M20 3C6 1 2 10 7 16s15 0 13-13Z" /><path d="M4 21 15 9" /></>,
  };
  return <svg className={`${className} shrink-0`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

type StudyTask = { title: string; subject: string; time: string; done: boolean; color: string };
const control = 'w-full min-h-12 rounded-lg border border-[#e4e2e9] bg-white px-3.5 text-sm text-[#292535] outline-none transition focus:border-[#8460c4] focus-visible:ring-2 focus-visible:ring-[#bda4e3]/40 placeholder:text-[#827d8b]';
const focus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9872cc] focus-visible:ring-offset-2';
const localDateValue = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
type StudyRecord = { id: string; subject: string; department: string; regulation: string; catalogId?: string; subjectName?: string; lastAccessedAt?: string; totalQuestions?: number; completedQuestions?: number; revisionQuestions?: number; difficultQuestions?: number };
type ProfileDraft = { full_name: string; college_name: string; degree_name: string; department_name: string; regulation_name: string; semester_number: string };
function mergeDashboardHistory(records: StudentDashboardSubject[], local: StudyRecord[]): StudyRecord[] {
  const cloudIds = new Set(records.map(record => record.id));
  return [
    ...records.map(record => ({ id: record.id, catalogId: record.id, subject: record.code, subjectName: record.name, department: record.department, regulation: record.regulation, lastAccessedAt: record.last_accessed_at, totalQuestions: Number(record.total_questions), completedQuestions: Number(record.completed_questions), revisionQuestions: Number(record.need_revision_questions), difficultQuestions: Number(record.difficult_questions) })),
    ...local.filter(record => !cloudIds.has(record.catalogId || record.id)),
  ];
}
function readStudies(): StudyRecord[] {
  try {
    const value = JSON.parse(localStorage.getItem('bloom-studies-v1') || '[]');
    return Array.isArray(value) ? value.filter(item => item && typeof item.id === 'string' && typeof item.subject === 'string' && typeof item.department === 'string' && typeof item.regulation === 'string') : [];
  } catch { return []; }
}

function App() {
  const [tab, setTab] = useState<'signup' | 'login'>('signup');
  const [visible, setVisible] = useState(false);
  const [dashboard, setDashboard] = useState(false);
  const [name, setName] = useState('');
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [activeDay, setActiveDay] = useState(2);
  const [running, setRunning] = useState(false);
  const [seconds, setSeconds] = useState(25 * 60);
  const [newTask, setNewTask] = useState('');
  const [notice, setNotice] = useState('');
  const [department, setDepartment] = useState('');
  const [regulation, setRegulation] = useState('');
  const [catalogSubjects, setCatalogSubjects] = useState<CatalogSubject[]>([]);
  const [catalogUniversityId, setCatalogUniversityId] = useState('');
  const [catalogDegreeId, setCatalogDegreeId] = useState('');
  const [catalogDepartmentId, setCatalogDepartmentId] = useState('');
  const [catalogRegulationId, setCatalogRegulationId] = useState('');
  const [catalogSemesterId, setCatalogSemesterId] = useState('');
  const [selectedCatalogId, setSelectedCatalogId] = useState('');
  const [catalogError, setCatalogError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const [studentProfile, setStudentProfile] = useState<StudentAcademicProfile | null>(null);
  const [profileDraft, setProfileDraft] = useState<ProfileDraft>({ full_name: '', college_name: '', degree_name: '', department_name: '', regulation_name: '', semester_number: '' });
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileNotice, setProfileNotice] = useState('');
  const [dashboardSummary, setDashboardSummary] = useState({ subjects: 0, questions: 0, completed: 0, revision: 0, difficult: 0 });
  const [started, setStarted] = useState(false);
  const [view, setView] = useState<'overview' | 'questions' | 'revisions' | 'planner' | 'admin'>('overview');
  const [studies, setStudies] = useState<StudyRecord[]>(readStudies);
  const [activeId, setActiveId] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const passwordRecoveryRef = useRef(false);
  const [college, setCollege] = useState('');
  const [degree, setDegree] = useState('');
  const [semester, setSemester] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [publishedQuestions, setPublishedQuestions] = useState<PublishedQuestion[]>([]);
  const [questionsLoading, setQuestionsLoading] = useState(false);
  const [questionsError, setQuestionsError] = useState('');
  const [questionProgress, setQuestionProgress] = useState<Record<string, QuestionProgressStatus>>({});
  const [progressError, setProgressError] = useState('');
  const [savedPlan, setSavedPlan] = useState<SavedPlan | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [planBusy, setPlanBusy] = useState(false);
  const [planError, setPlanError] = useState('');
  const [planMessage, setPlanMessage] = useState('');
  const [planNeedsRefresh, setPlanNeedsRefresh] = useState(false);
  const [examDate, setExamDate] = useState(() => localDateValue(new Date(Date.now() + 14 * 86400000)));
  const [studyHours, setStudyHours] = useState('2');
  const [planMode, setPlanMode] = useState<PlanMode>('regular');
  const activeStudy = studies.find(item => item.id === activeId);
  const catalogUniversities = [...new Map(catalogSubjects.map(item => [item.universityId, item.university])).entries()].filter(([id, label]) => id && label).sort((a, b) => a[1]!.localeCompare(b[1]!));
  const universitySubjects = catalogSubjects.filter(item => item.universityId === catalogUniversityId);
  const catalogDegrees = [...new Map(universitySubjects.map(item => [item.degreeId, item.degree])).entries()].filter(([id, label]) => id && label).sort((a, b) => a[1]!.localeCompare(b[1]!));
  const degreeSubjects = universitySubjects.filter(item => item.degreeId === catalogDegreeId);
  const catalogDepartments = [...new Map(degreeSubjects.map(item => [item.departmentId, item.department])).entries()].filter(([id, label]) => id && label).sort((a, b) => a[1]!.localeCompare(b[1]!));
  const departmentSubjects = degreeSubjects.filter(item => item.departmentId === catalogDepartmentId);
  const catalogRegulations = [...new Map(departmentSubjects.map(item => [item.regulationId, item.regulation])).entries()].filter(([id, label]) => id && label).sort((a, b) => a[1]!.localeCompare(b[1]!));
  const regulationSubjects = departmentSubjects.filter(item => item.regulationId === catalogRegulationId);
  const catalogSemesters = [...new Map(regulationSubjects.map(item => [item.semesterId, item.semester])).entries()].filter(([id, number]) => id && number !== null).sort((a, b) => Number(a[1]) - Number(b[1]));
  const semesterSubjects = regulationSubjects.filter(item => item.semesterId === catalogSemesterId);
  const overduePlanTasks = savedPlan?.study_plan_tasks.filter(task => task.status === 'pending' && task.scheduled_for < localDateValue(new Date())) || [];
  function applyDashboardRecords(records: StudentDashboardSubject[]) {
    setStudies(local => mergeDashboardHistory(records, local));
    setDashboardSummary({
      subjects: records.length,
      questions: records.reduce((sum, record) => sum + Number(record.total_questions), 0),
      completed: records.reduce((sum, record) => sum + Number(record.completed_questions), 0),
      revision: records.reduce((sum, record) => sum + Number(record.need_revision_questions), 0),
      difficult: records.reduce((sum, record) => sum + Number(record.difficult_questions), 0),
    });
    setHistoryError('');
  }
  async function refreshStudentDashboard() { applyDashboardRecords(await getStudentDashboard()); }
  useEffect(() => {
    try { localStorage.setItem('bloom-studies-v1', JSON.stringify(studies)); }
    catch { /* Keep the session usable if browser storage is disabled. */ }
  }, [studies]);
  useEffect(() => {
    const authClient = supabase;
    if (!authClient) return;
    let active = true;
    const { data: listener } = authClient.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY' && session) {
        passwordRecoveryRef.current = true;
        setPasswordRecovery(true); setTab('login'); setDashboard(false); setNotice('Enter and confirm your new password.');
        return;
      }
      if (session) {
        if (passwordRecoveryRef.current) return;
        setName(String(session.user.user_metadata.full_name || ''));
        setDashboard(true);
        checkAdmin().then(setIsAdmin);
      } else {
        setDashboard(false); setIsAdmin(false);
        if (event === 'SIGNED_OUT') { passwordRecoveryRef.current = false; setPasswordRecovery(false); }
      }
    });
    authClient.auth.consumeRecoveryLink().then(recovery => {
      if (!active || recovery) return;
      return authClient.auth.getSession().then(({ data }) => {
        if (!active || !data.session) return;
        setName(String(data.session.user.user_metadata.full_name || ''));
        setDashboard(true);
        checkAdmin().then(setIsAdmin);
      });
    }).catch(error => { if (active) { setTab('login'); setNotice(error instanceof Error ? error.message : 'Could not open the password reset link.'); } });
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, []);
  useEffect(() => {
    if (!dashboard || !supabase) return;
    let current = true;
    getAcademicCatalog().then(items => {
      if (!current) return;
      setCatalogSubjects(items);
      setCatalogUniversityId(''); setCatalogDegreeId(''); setCatalogDepartmentId(''); setCatalogRegulationId(''); setCatalogSemesterId(''); setSelectedCatalogId('');
      setCatalogError('');
    }).catch(error => { if (current) setCatalogError(error instanceof Error ? error.message : 'Could not load the academic catalog.'); });
    return () => { current = false; };
  }, [dashboard]);
  useEffect(() => {
    if (!dashboard) return;
    let current = true;
    refreshStudentDashboard().catch(error => { if (current) setHistoryError(error instanceof Error ? error.message : 'Cloud subject history is unavailable.'); });
    return () => { current = false; };
  }, [dashboard]);
  useEffect(() => {
    if (!dashboard) return;
    let current = true;
    getStudentProfile().then(profile => {
      if (!current) return;
      setStudentProfile(profile);
      if (profile) {
        setName(profile.full_name);
        setProfileDraft({ full_name: profile.full_name, college_name: profile.college_name || '', degree_name: profile.degree_name || '', department_name: profile.department_name || '', regulation_name: profile.regulation_name || '', semester_number: profile.semester_number?.toString() || '' });
      }
    }).catch(() => { if (current) setStudentProfile(null); });
    return () => { current = false; };
  }, [dashboard]);
  useEffect(() => {
    if (!started || !['questions', 'planner'].includes(view) || !activeStudy) return;
    let current = true;
    setQuestionsLoading(true);
    setQuestionsError('');
    setProgressError('');
    setQuestionProgress({});
    getPublishedQuestions(activeStudy.subject, activeStudy.department, activeStudy.regulation, activeStudy.catalogId).then(async questions => {
      if (!current) return;
      setPublishedQuestions(questions);
      try {
        const progress = await getQuestionProgress(questions.map(question => question.id));
        if (current) setQuestionProgress(progress);
      } catch (error) {
        if (current) setProgressError(error instanceof Error ? error.message : 'Could not load your saved progress.');
      }
    }).catch(error => {
      if (current) setQuestionsError(error instanceof Error ? error.message : 'Could not load verified questions.');
    }).finally(() => { if (current) setQuestionsLoading(false); });
    return () => { current = false; };
  }, [started, view, activeStudy?.id]);
  useEffect(() => {
    if (!started || view !== 'planner' || !activeStudy?.catalogId) return;
    let current = true;
    setPlanLoading(true); setPlanError(''); setSavedPlan(null); setPlanNeedsRefresh(false);
    loadStudyPlan(activeStudy.catalogId).then(plan => {
      if (!current) return;
      setSavedPlan(plan);
      setPlanNeedsRefresh(false);
      if (plan) {
        if (plan.exam_date) setExamDate(plan.exam_date);
        setStudyHours(String(plan.available_hours_per_day));
        setPlanMode(plan.mode);
      }
    })
      .catch(error => { if (current) setPlanError(error instanceof Error ? error.message : 'Could not load your saved study plan.'); })
      .finally(() => { if (current) setPlanLoading(false); });
    return () => { current = false; };
  }, [started, view, activeStudy?.catalogId]);
  async function updateQuestionProgress(questionId: string, status: QuestionProgressStatus) {
    const previous = questionProgress[questionId];
    setQuestionProgress(current => ({ ...current, [questionId]: status }));
    setProgressError('');
    try {
      await saveQuestionProgress(questionId, status);
      if (savedPlan && previous !== status) setPlanNeedsRefresh(true);
      const relatedTasks = savedPlan?.study_plan_tasks.filter(task => task.question_id === questionId) || [];
      const taskStatus = status === 'completed' ? 'completed' : 'pending';
      const changedTasks = relatedTasks.filter(task => task.status !== taskStatus);
      if (changedTasks.length) {
        setSavedPlan(current => current ? { ...current, study_plan_tasks: current.study_plan_tasks.map(task => task.question_id === questionId ? { ...task, status: taskStatus } : task) } : current);
        try { await Promise.all(changedTasks.map(task => setPlanTaskStatus(task.id, taskStatus))); }
        catch (error) {
          if (activeStudy?.catalogId) loadStudyPlan(activeStudy.catalogId).then(setSavedPlan).catch(() => undefined);
          setProgressError(error instanceof Error ? error.message : 'Question progress saved, but the matching plan task could not be synced.');
        }
      }
    }
    catch (error) {
      setQuestionProgress(current => {
        const next = { ...current };
        if (previous) next[questionId] = previous;
        else delete next[questionId];
        return next;
      });
      setProgressError(error instanceof Error ? error.message : 'Your progress could not be synced.');
    }
  }
  async function refreshPlan() {
    if (!activeStudy?.catalogId) { setPlanError('Select a catalog subject before creating a cloud-saved plan.'); return; }
    setPlanBusy(true); setPlanError(''); setPlanMessage('');
    try {
      const plan = await createStudyPlan(activeStudy.catalogId, examDate, Number(studyHours), planMode, publishedQuestions, questionProgress);
      setSavedPlan(plan);
      setPlanNeedsRefresh(false);
      setPlanMessage(`${plan.note || 'Your schedule is ready.'} Your plan is saved to your account and will sync when you sign in on another device.`);
    } catch (error) { setPlanError(error instanceof Error ? error.message : 'Could not create your study plan.'); }
    finally { setPlanBusy(false); }
  }
  async function generatePlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await refreshPlan();
  }
  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!studentProfile) return;
    if (!profileDraft.full_name.trim()) { setProfileNotice('Enter your full name.'); return; }
    setProfileSaving(true); setProfileNotice('');
    const updated: StudentAcademicProfile = {
      id: studentProfile.id,
      full_name: profileDraft.full_name.trim(),
      college_name: profileDraft.college_name.trim() || null,
      degree_name: profileDraft.degree_name.trim() || null,
      department_name: profileDraft.department_name.trim() || null,
      regulation_name: profileDraft.regulation_name.trim() || null,
      semester_number: profileDraft.semester_number ? Number(profileDraft.semester_number) : null,
    };
    try {
      await updateStudentProfile({ full_name: updated.full_name, college_name: updated.college_name, degree_name: updated.degree_name, department_name: updated.department_name, regulation_name: updated.regulation_name, semester_number: updated.semester_number });
      setStudentProfile(updated); setName(updated.full_name); setProfileNotice('Your academic profile has been saved.');
    } catch (error) { setProfileNotice(error instanceof Error ? error.message : 'Could not save your profile.'); }
    finally { setProfileSaving(false); }
  }
  async function togglePlanTask(taskId: string, completed: boolean) {
    if (!savedPlan) return;
    const task = savedPlan.study_plan_tasks.find(item => item.id === taskId);
    if (task?.question_id) {
      await updateQuestionProgress(task.question_id, completed ? 'not_started' : 'completed');
      return;
    }
    const nextStatus = completed ? 'pending' : 'completed';
    setPlanNeedsRefresh(true);
    setSavedPlan({ ...savedPlan, study_plan_tasks: savedPlan.study_plan_tasks.map(task => task.id === taskId ? { ...task, status: nextStatus } : task) });
    try { await setPlanTaskStatus(taskId, nextStatus); }
    catch (error) {
      setSavedPlan(current => current ? { ...current, study_plan_tasks: current.study_plan_tasks.map(task => task.id === taskId ? { ...task, status: completed ? 'completed' : 'pending' } : task) } : current);
      setPlanError(error instanceof Error ? error.message : 'Could not save task progress.');
    }
  }
  const completed = tasks.filter(task => task.done).length;
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setSeconds(value => {
      if (value <= 1) { setRunning(false); return 0; }
      return value - 1;
    }), 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) { setNotice('Connect Supabase to create an account or log in. Copy .env.example to .env.local and add your project URL and anon key.'); return; }
    setAuthBusy(true);
    setNotice('');
    try {
      if (passwordRecovery) {
        if (password !== passwordConfirmation) { setNotice('The passwords do not match.'); return; }
        const result = await supabase.auth.updateUser({ password });
        if (result.error) throw result.error;
        passwordRecoveryRef.current = false;
        await supabase.auth.signOut();
        setPasswordRecovery(false); setPassword(''); setPasswordConfirmation(''); setTab('login');
        setNotice('Your password was updated. Log in with your new password.');
        return;
      }
      const result = tab === 'signup'
        ? await supabase.auth.signUp({ email, password, options: { data: { full_name: name.trim(), college_name: college.trim(), degree_name: degree, department_name: department, regulation_name: regulation, semester_number: semester } } })
        : await supabase.auth.signInWithPassword({ email, password });
      if (result.error) throw result.error;
      if (tab === 'signup' && !result.data.session) {
        setNotice('Account created. Check your email to verify the address, then log in.');
      } else {
        setName(String(result.data.user?.user_metadata.full_name || name || 'student'));
        setDashboard(true);
        setStarted(false);
        setView('overview');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Authentication failed. Please try again.');
    } finally { setAuthBusy(false); }
  }
  function startStudy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const catalogSubject = catalogSubjects.find(item => item.id === selectedCatalogId);
    if (!catalogSubject) { setNotice('Choose a subject that an administrator has added to the academic catalog.'); return; }
    const subject = catalogSubject.code;
    setDepartment(catalogSubject.department);
    setRegulation(catalogSubject.regulation);
    const id = catalogSubject.id;
    setStudies(current => current.some(item => item.id === id) ? current.map(item => item.id === id ? { ...item, lastAccessedAt: new Date().toISOString() } : item) : [...current, { id, catalogId: id, subject, subjectName: catalogSubject.name, department: catalogSubject.department, regulation: catalogSubject.regulation, lastAccessedAt: new Date().toISOString() }]);
    recordSubjectAccess(id).then(refreshStudentDashboard).catch(error => setHistoryError(error instanceof Error ? error.message : 'Could not sync subject history.'));
    setActiveId(id);
    setView('questions');
    setRunning(false);
    setSeconds(1500);
    setStarted(true);
  }
  function addTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!newTask.trim()) return;
    setTasks([...tasks, { title: newTask.trim(), subject: activeStudy?.subject || 'Independent study', time: 'Your next session', done: false, color: 'bg-[#eee8fb] text-[#7053a1]' }]);
    setNewTask('');
  }
  const brand = <a href="#" onClick={event => { event.preventDefault(); setDashboard(false); }} className={`inline-flex items-center gap-2.5 ${focus} rounded-md`} aria-label="வினா, Vinaa home">
    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#7955ad] text-white"><Icon name="book" className="h-6 w-6" /></span>
    <span className="flex flex-col"><span lang="ta" className="text-xl font-bold text-[#705193]">வினா</span><span className="text-xs font-semibold tracking-[0.12em]">Vinaa</span></span>
  </a>;
  return (
    <div className="min-h-screen bg-[#eae5f0] font-sans text-[#2d2938] selection:bg-[#e2d3f7]">
    <div className="relative mx-auto min-h-screen w-full max-w-[480px] overflow-x-hidden bg-[#faf9fc] shadow-[0_0_80px_#35234712]">
      <header className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-[#eee8f4] bg-[#faf9fc]/95 px-5 py-4 backdrop-blur-lg">
        {brand}
        {dashboard ? <div className="flex min-w-0 flex-col items-end">
          <span className="text-xs font-medium text-[#736d7e]">YOUR STUDY SPACE</span>
          <button onClick={async () => { setRunning(false); await supabase?.auth.signOut(); setTab('login'); setNotice(''); window.scrollTo({ top: 0 }); }} className={`flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm font-medium text-[#705193] ${focus}`}><Icon name="arrow" className="h-4 w-4 rotate-180" />Log out</button>
        </div> : <div className="flex items-center gap-2 text-sm text-[#736d7e]">
          <span className="text-xs font-medium">LEARN. PLAN. GROW.</span>
          <Icon name="spark" className="h-4 w-4 text-[#8762b3]" />
        </div>}
      </header>

      {dashboard ? (
        <main className="px-4 pb-24 pt-4">
          <div className="mb-3 rounded-2xl bg-[#eae0f5] px-4 py-4">
            <h1 className="break-words text-xl font-semibold">Hi, {name.trim() || 'student'}!</h1>
            <p className="mt-1 text-sm text-[#655078]">{studentProfile ? [studentProfile.college_name, studentProfile.degree_name, studentProfile.department_name, studentProfile.regulation_name, studentProfile.semester_number ? `Semester ${studentProfile.semester_number}` : null].filter(Boolean).join(' · ') || 'Your academic profile is saved.' : 'Ready? Pick a subject and start.'}</p>
          </div>
          <p className="mb-5 px-1 text-sm leading-5 text-[#736d7e]">Your verified question progress, study plans, and catalog-subject history sync to your account.</p>
          {studentProfile && <details className="mb-5 rounded-xl border border-[#e7e2ed] bg-white p-4"><summary className="cursor-pointer text-sm font-semibold text-[#705193]">Edit my academic profile</summary><form onSubmit={saveProfile} className="mt-4 grid gap-4 sm:grid-cols-2"><Field label="Full name"><input className={control} required maxLength={200} value={profileDraft.full_name} onChange={event => setProfileDraft(current => ({ ...current, full_name: event.target.value }))} /></Field><Field label="College name"><input className={control} maxLength={200} value={profileDraft.college_name} onChange={event => setProfileDraft(current => ({ ...current, college_name: event.target.value }))} /></Field><Field label="Degree"><input className={control} maxLength={100} value={profileDraft.degree_name} onChange={event => setProfileDraft(current => ({ ...current, degree_name: event.target.value }))} /></Field><Field label="Department"><input className={control} maxLength={200} value={profileDraft.department_name} onChange={event => setProfileDraft(current => ({ ...current, department_name: event.target.value }))} /></Field><Field label="Regulation"><input className={control} maxLength={100} value={profileDraft.regulation_name} onChange={event => setProfileDraft(current => ({ ...current, regulation_name: event.target.value }))} /></Field><Field label="Current semester"><select className={control} value={profileDraft.semester_number} onChange={event => setProfileDraft(current => ({ ...current, semester_number: event.target.value }))}><option value="">Not set</option>{Array.from({ length: 12 }, (_, index) => String(index + 1)).map(value => <option key={value} value={value}>Semester {value}</option>)}</select></Field><button disabled={profileSaving} className={`min-h-11 rounded-lg bg-[#8059b0] px-4 text-sm font-semibold text-white disabled:opacity-50 ${focus}`}>{profileSaving ? 'Saving…' : 'Save profile'}</button>{profileNotice && <p role="status" className="self-center text-sm text-[#705193]">{profileNotice}</p>}</form></details>}
          {dashboardSummary.subjects > 0 ? <section aria-label="Preparation summary" className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4"><Metric label="Verified questions" value={dashboardSummary.questions} /><Metric label="Completed" value={dashboardSummary.completed} detail={dashboardSummary.questions ? `${Math.round(dashboardSummary.completed / dashboardSummary.questions * 100)}%` : '0%'} /><Metric label="Need revision" value={dashboardSummary.revision} /><Metric label="Difficult" value={dashboardSummary.difficult} /></section> : <p className="mb-5 rounded-xl bg-white p-4 text-sm leading-6 text-[#736d7e]">Your progress summary will appear after you open a subject with published verified questions.</p>}
          <nav aria-label="Student workspace" className={`fixed bottom-0 left-1/2 z-30 grid w-full max-w-[520px] -translate-x-1/2 ${isAdmin ? 'grid-cols-5' : 'grid-cols-4'} gap-1 border-t border-[#e4daef] bg-white/95 px-2 pt-2 pb-[max(12px,env(safe-area-inset-bottom))] shadow-[0_-8px_25px_#49335d08] backdrop-blur-xl`}>
            {([{ key: 'overview', label: 'Dashboard', icon: 'book' }, { key: 'questions', label: 'Questions', icon: 'spark' }, { key: 'revisions', label: 'Top Revision', icon: 'check' }, { key: 'planner', label: 'Study planner', icon: 'calendar' }, ...(isAdmin ? [{ key: 'admin' as const, label: 'Admin', icon: 'check' as const }] : [])] as const).map(item => <button key={item.key} aria-current={view === item.key ? 'page' : undefined} onClick={() => { if (item.key === 'admin') { setView('admin'); setNotice(''); } else if (item.key !== 'overview' && !started) { setNotice('Start or resume a subject to open questions, revisions, and the study planner.'); setView('overview'); } else { setView(item.key); setNotice(''); } window.scrollTo({ top: 0, behavior: 'smooth' }); }} className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl px-1 text-xs font-semibold ${focus} ${view === item.key ? 'bg-[#f1eaf8] text-[#705193]' : 'text-[#736d7e]'}`}><Icon name={item.icon} className="h-5 w-5" />{item.label}</button>)}
          </nav>
          {isAdmin && view === 'admin' && <AdminPaperManager />}
          {notice && <p role="status" className="mb-4 rounded-xl bg-[#eee6f6] p-4 text-sm text-[#655078]">{notice}</p>}
          {view === 'overview' && <section className="mb-6 rounded-2xl border border-[#e7e2ed] bg-white p-5">
            <h2 className="text-xl font-semibold">Recently opened subjects</h2><p className="mt-2 text-sm text-[#736d7e]">Your signed-in subject history syncs across devices.</p>
            {historyError && <p role="alert" className="mt-3 rounded-lg bg-[#fcf7ee] p-3 text-sm text-[#785b2f]">{historyError}</p>}
            {studies.length === 0 ? <p className="mt-5 rounded-xl bg-[#f7f3fb] p-5 text-sm text-[#655078]">No subjects opened yet. Choose one from the academic catalog below.</p> : <div className="mt-5 space-y-3">{studies.map(item => <article key={item.id} className="rounded-xl border border-[#e7e2ed] p-4"><div className="mb-3"><h3 className="break-words text-base font-semibold">{item.subject}{item.subjectName ? ` · ${item.subjectName}` : ''}</h3><p className="mt-1 text-sm text-[#736d7e]">{item.department} · {item.regulation}{item.lastAccessedAt ? ` · Last opened ${new Date(item.lastAccessedAt).toLocaleDateString()}` : ''}</p><p className="mt-2 text-xs text-[#736d7e]">{item.totalQuestions !== undefined ? `${item.completedQuestions || 0} of ${item.totalQuestions} verified questions complete · ${item.revisionQuestions || 0} need revision · ${item.difficultQuestions || 0} marked difficult` : 'Open to load published verified questions and your saved progress.'}</p></div><button className={`flex min-h-11 w-full items-center justify-between rounded-lg bg-[#f7f3fb] px-3 text-sm font-semibold text-[#705193] ${focus}`} onClick={() => { setActiveId(item.id); setDepartment(item.department); setRegulation(item.regulation); setStarted(true); setView('questions'); if (item.catalogId) { const accessed = new Date().toISOString(); setStudies(current => current.map(record => record.id === item.id ? { ...record, lastAccessedAt: accessed } : record)); recordSubjectAccess(item.catalogId).then(refreshStudentDashboard).catch(error => setHistoryError(error instanceof Error ? error.message : 'Could not sync subject history.')); } window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Open subject<Icon name="arrow" className="h-4 w-4" /></button></article>)}</div>}
          </section>}
          <section className={`${view !== 'overview' ? 'hidden' : ''} mb-7 overflow-hidden rounded-2xl border border-[#e7e2ed] bg-white`}>
            <div className="grid">
              <div className="bg-[#eee6f6] p-5">
                <span className="mb-5 flex h-12 w-12 items-center justify-center rounded-xl bg-white text-[#7955ad]"><Icon name="book" className="h-6 w-6" /></span>
                <h2 className="font-serif text-3xl">Your next small step.</h2>
                <p className="mt-3 text-sm leading-6 text-[#655078]">Tell us what you’re studying and start a focused session, one topic at a time.</p>
                <p className="mt-6 flex items-center gap-2 text-sm font-medium text-[#655078]"><Icon name="spark" className="h-4 w-4" /> A little effort goes a long way.</p>
              </div>
              <form onSubmit={startStudy} className="min-w-0 space-y-5 p-5">
                <div><h2 className="text-xl font-semibold">Set up your study session</h2><p className="mt-1 text-sm text-[#736d7e]">Choose a subject available in the verified academic catalog.</p></div>
                {catalogError && <p role="alert" className="rounded-lg bg-[#fcf7ee] p-3 text-sm text-[#785b2f]">{catalogError}</p>}
                <Field label="University"><select className={control} required value={catalogUniversityId} onChange={event => { setCatalogUniversityId(event.target.value); setCatalogDegreeId(''); setCatalogDepartmentId(''); setCatalogRegulationId(''); setCatalogSemesterId(''); setSelectedCatalogId(''); }}><option value="">{catalogUniversities.length ? 'Select a university' : 'No universities in catalog'}</option>{catalogUniversities.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></Field>
                <Field label="Degree"><select className={control} required disabled={!catalogUniversityId} value={catalogDegreeId} onChange={event => { setCatalogDegreeId(event.target.value); setCatalogDepartmentId(''); setCatalogRegulationId(''); setCatalogSemesterId(''); setSelectedCatalogId(''); }}><option value="">Select a degree</option>{catalogDegrees.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></Field>
                <Field label="Department"><select className={control} required disabled={!catalogDegreeId} value={catalogDepartmentId} onChange={event => { setCatalogDepartmentId(event.target.value); setCatalogRegulationId(''); setCatalogSemesterId(''); setSelectedCatalogId(''); }}><option value="">Select a department</option>{catalogDepartments.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></Field>
                <Field label="Regulation"><select className={control} required disabled={!catalogDepartmentId} value={catalogRegulationId} onChange={event => { setCatalogRegulationId(event.target.value); setCatalogSemesterId(''); setSelectedCatalogId(''); }}><option value="">Select a regulation</option>{catalogRegulations.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></Field>
                <Field label="Semester"><select className={control} required disabled={!catalogRegulationId} value={catalogSemesterId} onChange={event => { setCatalogSemesterId(event.target.value); setSelectedCatalogId(''); }}><option value="">Select a semester</option>{catalogSemesters.map(([id, number]) => <option key={id} value={id}>Semester {number}</option>)}</select></Field>
                <Field label="Subject code · subject"><select className={control} required disabled={!catalogSemesterId} value={selectedCatalogId} onChange={event => setSelectedCatalogId(event.target.value)}><option value="">{catalogSubjects.length ? 'Select a subject' : 'No catalog subjects available'}</option>{semesterSubjects.map(item => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</select></Field>
                {catalogSubjects.length === 0 && <p className="text-sm leading-6 text-[#736d7e]">An administrator must add academic catalog records first. Free-typed codes are not matched to question data.</p>}
                <button type="submit" className={`flex min-h-12 w-full items-center justify-center gap-3 rounded-lg bg-[#8059b0] px-6 text-sm font-semibold text-white transition hover:bg-[#6d469c] ${focus}`}>Start<Icon name="arrow" className="h-4 w-4" /></button>
              </form>
            </div>
          </section>
          {started && <>
          {view !== 'overview' && <div className="mb-5 flex flex-wrap items-center gap-2 text-sm text-[#655078]"><Icon name="book" className="h-4 w-4" /><span className="font-semibold">{activeStudy?.subject}</span><span>· {activeStudy?.department} · {activeStudy?.regulation}</span></div>}
          {activeStudy && <div className={view === 'overview' ? 'hidden' : ''}><UnitPlanner key={activeId} subject={activeStudy.subject} view={view} questions={publishedQuestions} progress={questionProgress} onProgressChange={updateQuestionProgress} progressError={progressError} loading={questionsLoading} error={questionsError} /></div>}
          <div className={`${view !== 'planner' ? 'hidden' : 'grid'} gap-6`}>
            <section className="min-w-0 rounded-2xl border border-[#e7e2ed] bg-white p-6 md:p-8">
              <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-xl font-semibold">Your study plan</h2><p className="mt-1 text-sm text-[#736d7e]">Build a schedule from published verified questions and your completed-question progress.</p></div>{savedPlan && <span className="text-sm text-[#736d7e]">{savedPlan.study_plan_tasks.filter(task => task.status === 'completed').length} of {savedPlan.study_plan_tasks.length} complete</span>}</div>
              {savedPlan && savedPlan.study_plan_tasks.length > 0 && <div className="my-5 h-2 overflow-hidden rounded-full bg-[#eee9f4]"><div className="h-full rounded-full bg-[#9671c5] transition-all" style={{ width: `${savedPlan.study_plan_tasks.filter(task => task.status === 'completed').length / savedPlan.study_plan_tasks.length * 100}%` }} /></div>}
              {planError && <p role="alert" className="my-4 rounded-lg bg-[#fcf7ee] p-3 text-sm text-[#785b2f]">{planError}</p>}
              {planMessage && <p role="status" className="my-4 rounded-lg bg-[#f0f4ec] p-3 text-sm text-[#4d6845]">{planMessage}</p>}
              {savedPlan && planNeedsRefresh && <p role="status" className="my-4 rounded-lg bg-[#f7f3fb] p-3 text-sm text-[#655078]">Your progress or planner settings changed. Refresh the plan to reorder questions using the latest details.</p>}
              {overduePlanTasks.length > 0 && <div className="my-4 rounded-xl border border-[#ead7b5] bg-[#fcf7ee] p-4"><p className="text-sm text-[#785b2f]">You have {overduePlanTasks.length} unfinished task{overduePlanTasks.length === 1 ? '' : 's'} from earlier days. Refreshing the plan will reschedule those questions across the days remaining before your exam.</p><button type="button" disabled={planBusy || planLoading || questionsLoading} onClick={refreshPlan} className={`mt-3 min-h-10 rounded-lg bg-[#8059b0] px-4 text-sm font-semibold text-white disabled:opacity-50 ${focus}`}>{planBusy ? 'Rescheduling…' : 'Reschedule overdue tasks'}</button></div>}
              {questionsLoading || planLoading ? <p role="status" className="my-4 rounded-lg bg-[#f7f3fb] p-3 text-sm text-[#655078]">Loading your verified questions and saved plan…</p> : <form onSubmit={generatePlan} className="mt-5 grid gap-4 sm:grid-cols-2">
                <Field label="Exam date"><input className={control} type="date" required min={localDateValue(new Date())} value={examDate} onChange={event => { setExamDate(event.target.value); setPlanNeedsRefresh(true); }} /></Field>
                <Field label="Available study hours per day"><input className={control} type="number" min="0.5" max="16" step="0.5" required value={studyHours} onChange={event => { setStudyHours(event.target.value); setPlanNeedsRefresh(true); }} /></Field>
                <Field label="Preparation mode"><select className={control} value={planMode} onChange={event => { setPlanMode(event.target.value as PlanMode); setPlanNeedsRefresh(true); }}><option value="regular">Regular preparation</option><option value="quick_revision">Quick revision</option><option value="last_minute">Last-minute preparation</option></select></Field>
                <div className="flex items-end"><button disabled={planBusy || questionsLoading || publishedQuestions.length === 0 || !activeStudy?.catalogId} className={`min-h-12 w-full rounded-lg bg-[#8059b0] px-4 text-sm font-semibold text-white disabled:opacity-50 ${focus}`}>{planBusy ? 'Building and saving…' : savedPlan ? 'Refresh my plan' : 'Create my plan'}</button></div>
              </form>}
              {savedPlan && <div className="mt-6 space-y-4"><p className="text-xs text-[#736d7e]">Saved · {savedPlan.mode.replace('_', ' ')} · exam {savedPlan.exam_date}</p>{savedPlan.study_plan_tasks.length === 0 ? <p className="rounded-lg bg-[#f7f3fb] p-4 text-sm text-[#655078]">No pending questions needed scheduling when this plan was made.</p> : Object.entries(savedPlan.study_plan_tasks.reduce<Record<string, typeof savedPlan.study_plan_tasks>>((days, task) => { (days[task.scheduled_for] ||= []).push(task); return days; }, {})).map(([day, dayTasks]) => <section key={day} className="overflow-hidden rounded-xl border border-[#e7e2ed]"><h3 className="bg-[#f5f0fa] px-4 py-3 text-sm font-semibold text-[#705193]">{new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</h3><div className="divide-y divide-[#eeeaf2]">{dayTasks.map(task => <label key={task.id} className="flex items-start gap-3 p-4 text-sm"><input type="checkbox" className="mt-1" checked={task.status === 'completed'} onChange={() => togglePlanTask(task.id, task.status === 'completed')} /><span className={task.status === 'completed' ? 'text-[#82798b] line-through' : 'text-[#40394c]'}>{task.title}<span className="mt-1 block text-xs text-[#82798b]">{task.estimated_minutes || 15} minutes</span></span></label>)}</div></section>)}</div>}
              <p className="mt-5 text-xs leading-5 text-[#736d7e]">Schedules are deterministic study suggestions, not exam predictions. Rebuilding creates a fresh plan using your current question progress.</p>
            </section>
            <section className="rounded-2xl bg-[#eae1f4] p-8 text-center">
              <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-white/70 text-[#7955ad]"><Icon name="leaf" /></span>
              <h2 className="text-xl font-semibold">A moment to focus</h2><p className="mt-2 text-sm text-[#685b79]">One thing at a time. You’ve got this.</p>
              <div className="py-9 text-6xl font-light tabular-nums">{Math.floor(seconds / 60).toString().padStart(2, '0')}:{(seconds % 60).toString().padStart(2, '0')}</div>
              <button onClick={() => setRunning(!running)} aria-pressed={running} className={`min-h-12 w-full rounded-lg bg-[#7955ad] font-medium text-white ${focus}`}>{running ? 'Pause session' : 'Start focus session'}</button>
              <button onClick={() => { setRunning(false); setSeconds(1500); }} className={`mt-2 min-h-11 px-6 text-sm text-[#655078] ${focus}`}>Reset timer</button>
            </section>
          </div>
          </>}
        </main>
      ) : (
        <main className="grid gap-5 px-4 pb-8 pt-5">
          <section className="hidden">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-[#e4daef] bg-[#f1eaf8] px-3.5 py-1.5 text-xs font-semibold tracking-[0.06em] text-[#7955a5]"><Icon name="spark" className="h-3.5 w-3.5" /> YOUR NEXT CHAPTER STARTS HERE</div>
            <h1 className="max-w-lg font-serif text-[52px] leading-[1.13] tracking-[-1.8px] md:text-[62px]">Big dreams.<br />Little plans.<br /><span className="italic text-[#8b68b4]">Better you.</span></h1>
            <p className="mt-5 max-w-[385px] text-base leading-7 text-[#77717f]">Meet your all-in-one study companion. Bring your classes, goals, and focus together — and make every study session count.</p>

            <div className="relative mt-9 max-w-[440px] pb-7 pr-4 sm:ml-2">
              <div className="absolute inset-x-3 bottom-3 top-3 rotate-[-4deg] rounded-2xl bg-[#e8def2]" />
              <div className="relative rounded-2xl border border-[#e6e0ed] bg-white p-5 shadow-[0_10px_35px_-18px_#6d537e44] sm:p-6">
                <div className="mb-5 flex items-center justify-between"><div><h2 className="text-base font-semibold">A little progress, every day</h2><p className="mt-1 text-xs text-[#797180]">Your week, a little more intentional.</p></div><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#f1ebf7] text-[#8861b6]"><Icon name="calendar" className="h-4 w-4" /></span></div>
                <div className="mb-5 grid grid-cols-7 gap-1">{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day, index) => <button key={index} onClick={() => setActiveDay(index)} aria-label={`${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][index]}, ${12 + index} May`} aria-pressed={activeDay === index} className={`min-h-[61px] rounded-xl py-2 text-xs transition ${focus} ${activeDay === index ? 'bg-[#8c69b8] text-white shadow-md shadow-[#8c69b8]/20' : 'text-[#797180] hover:bg-[#f4eff9]'}`}><span className="block">{day}</span><span className="mt-1 block text-sm font-semibold">{12 + index}</span></button>)}</div>
                <div className="space-y-2">{tasks.slice(0, 2).map((task, index) => <Task compact key={index} task={task} toggle={() => setTasks(tasks.map((item, i) => i === index ? { ...item, done: !item.done } : item))} />)}</div>
                <div className="mt-4 flex items-center gap-2 text-xs text-[#756580]"><span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#ecf2e9] text-[#59754f]"><Icon name="check" className="h-3 w-3" /></span> Small steps. Real progress.</div>
              </div>
              <span className="absolute -right-1 bottom-0 flex items-center gap-2 rounded-xl border border-[#e9e2f0] bg-white px-3 py-3 text-xs font-medium text-[#715489] shadow-[0_5px_20px_#47335f0d]"><Icon name="spark" className="h-4 w-4" /> Made for the way you learn</span>
            </div>
            <div className="mt-6 flex flex-wrap gap-x-6 gap-y-3 text-xs text-[#77717f]">{['Plan with purpose', 'Stay in focus', 'Grow at your pace'].map(text => <span key={text} className="flex items-center gap-1.5"><Icon name="check" className="h-3.5 w-3.5 text-[#8c6ba9]" />{text}</span>)}</div>
          </section>

          <section className="min-w-0 self-start rounded-[22px] border border-[#e8e3ed] bg-white p-5 shadow-[0_8px_40px_-16px_#42305212]">
            {!passwordRecovery && <div role="tablist" aria-label="Account access" className="mb-7 grid grid-cols-2 rounded-xl bg-[#f4f1f7] p-1">
              {(['signup', 'login'] as const).map(value => <button key={value} role="tab" aria-selected={tab === value} aria-controls="account-panel" id={`${value}-tab`} onClick={() => { setTab(value); setNotice(''); }} className={`min-h-11 rounded-lg text-sm font-medium transition ${focus} ${tab === value ? 'bg-white text-[#705193] shadow-sm' : 'text-[#77717f] hover:text-[#705193]'}`}>{value === 'signup' ? 'Create account' : 'Log in'}</button>)}
            </div>}
            <div role="tabpanel" id="account-panel" aria-labelledby={`${tab}-tab`}>
              <h2 className="text-[27px] font-semibold tracking-[-0.8px]">{passwordRecovery ? 'Choose a new password.' : tab === 'signup' ? <span className="fg-inline-bold font-bold">One App Between You and Your Arrear.</span> : 'Welcome back, bright mind.'}</h2>
              <p className="mb-7 mt-2 text-sm leading-6 text-[#797180]">{passwordRecovery ? 'Use at least 8 characters, then confirm the new password.' : tab === 'signup' ? <span className="fg-inline-font-normal font-normal" data-fge-id="fge-183">Because Engineering Isn't Hard Enough Already.</span> : 'Your goals, plans, and next chapter are waiting for you.'}</p>
              <form onSubmit={submit} className="space-y-4">
                {tab === 'signup' && <Field label="Full name"><input className={control} required autoComplete="name" placeholder="What should we call you?" value={name} onChange={event => setName(event.target.value)} /></Field>}
                {!passwordRecovery && <Field label="Email address"><input className={control} type="email" required autoComplete="email" placeholder="you@college.edu" value={email} onChange={event => setEmail(event.target.value)} /></Field>}
                <Field label={passwordRecovery ? 'New password' : 'Password'}><div className="relative"><input className={`${control} pr-12`} type={visible ? 'text' : 'password'} required minLength={8} autoComplete={passwordRecovery || tab === 'signup' ? 'new-password' : 'current-password'} placeholder={passwordRecovery ? 'Choose a new password' : tab === 'signup' ? 'Create a strong password' : 'Enter your password'} value={password} onChange={event => setPassword(event.target.value)} /><button type="button" aria-label={visible ? 'Hide password' : 'Show password'} aria-pressed={visible} onClick={() => setVisible(!visible)} className={`absolute right-0 top-0 flex h-12 w-12 items-center justify-center rounded-lg text-[#82798e] ${focus}`}><Icon name={visible ? 'eyeoff' : 'eye'} className="h-[18px] w-[18px]" /></button></div></Field>
                {passwordRecovery && <Field label="Confirm new password"><input className={control} type="password" required minLength={8} autoComplete="new-password" placeholder="Enter the new password again" value={passwordConfirmation} onChange={event => setPasswordConfirmation(event.target.value)} /></Field>}
                {tab === 'signup' && <>
                  <Field label="College name"><input className={control} required autoComplete="organization" placeholder="Your college or university" value={college} onChange={event => setCollege(event.target.value)} /></Field>
                  <div className="grid gap-4">
                    <Field label="Degree"><input className={control} required placeholder="B.E. or B.Tech" value={degree} onChange={event => setDegree(event.target.value)} /></Field>
                    <Field label="Department"><input className={control} required placeholder="Your department" value={department} onChange={event => setDepartment(event.target.value)} /></Field>
                  </div>
                  <Field label="Regulation"><input className={control} required placeholder="e.g. Regulation 2021" value={regulation} onChange={event => setRegulation(event.target.value)} /></Field>
                  <Field label="Current semester"><select className={control} required value={semester} onChange={event => setSemester(event.target.value)}><option value="" disabled>Select semester</option>{Array.from({ length: 8 }, (_, i) => String(i + 1)).map(value => <option key={value} value={value}>Semester {value}</option>)}</select></Field>
                  <p className="flex items-start gap-2 text-xs leading-5 text-[#82798b]"><Icon name="spark" className="mt-0.5 h-3.5 w-3.5 text-[#8b66b2]" />Academic catalog choices are being connected; enter your details as they appear at your university.</p>
                </>}
                {tab === 'login' && !passwordRecovery && <div className="flex items-center justify-end text-sm"><button type="button" className={`min-h-11 text-[#7955ad] ${focus}`} onClick={async () => { if (!supabase || !email) { setNotice(!email ? 'Enter your email address first.' : 'Connect Supabase before requesting a password reset.'); return; } const { error } = await supabase.auth.resetPasswordForEmail(email); setNotice(error ? error.message : 'If an account exists for this email, a password reset link has been sent.'); }}>Forgot password?</button></div>}
                <button type="submit" disabled={authBusy} className={`flex min-h-[50px] w-full items-center justify-center gap-3 rounded-lg bg-[#8059b0] px-4 text-sm font-semibold text-white shadow-[0_4px_10px_#8059b025] transition hover:bg-[#6d469c] disabled:opacity-60 ${focus}`}>{authBusy ? 'Connecting…' : passwordRecovery ? 'Update password' : tab === 'signup' ? 'Create my study space' : 'Enter my study space'}<Icon name="arrow" className="h-4 w-4" /></button>
                {notice && <p role="status" className="text-sm text-[#705193]">{notice}</p>}
              </form>
              <p className="mt-4 text-center text-xs leading-5 text-[#82798b]">{supabaseConfigured ? 'Secure account access powered by Supabase Auth.' : 'Authentication is unavailable until Supabase is configured.'}</p>
              {!passwordRecovery && <div className="mt-6 border-t border-[#eeeaf2] pt-5 text-center text-sm text-[#797180]">{tab === 'signup' ? 'Already growing with us?' : 'New to Vinaa?'} <button onClick={() => setTab(tab === 'signup' ? 'login' : 'signup')} className={`min-h-11 px-1 font-semibold text-[#8059aa] ${focus}`}>{tab === 'signup' ? 'Log in' : 'Create an account'}</button></div>}
            </div>
          </section>
        </main>
      )}
      <footer className={`flex flex-col items-center gap-3 px-5 pt-4 text-center text-xs text-[#736d7e] ${dashboard ? 'pb-28' : 'pb-6'}`}><span>© {new Date().getFullYear()} வினா, Vinaa. Built for your becoming.</span><span className="flex items-center gap-1.5"><Icon name="leaf" className="h-3.5 w-3.5" /> A calmer way to get there.</span></footer>
    </div>
    </div>
  );
}

function UnitPlanner({ subject, view, questions, progress, onProgressChange, progressError, loading, error }: { subject: string; view: string; questions: PublishedQuestion[]; progress: Record<string, QuestionProgressStatus>; onProgressChange: (questionId: string, status: QuestionProgressStatus) => void; progressError: string; loading: boolean; error: string }) {
  return <div className="mb-7 space-y-6">
    {view === 'questions' && <section className="min-w-0 rounded-2xl border border-[#e7e2ed] bg-white p-5">
      <p className="mb-2 text-xs font-semibold tracking-widest text-[#7955ad]">{subject} · QUESTION BANK</p>
      <h2 className="text-2xl font-semibold">Verified questions, by unit.</h2>
      {loading ? <p role="status" className="mt-4 rounded-xl bg-[#f7f3fb] p-4 text-sm text-[#655078]">Loading published questions…</p>
        : error ? <p role="alert" className="mt-4 rounded-xl border border-[#eadfcb] bg-[#fcf7ee] p-4 text-sm leading-6 text-[#785b2f]">{error}</p>
        : questions.length === 0 ? <><p className="mt-3 rounded-xl border border-[#eadfcb] bg-[#fcf7ee] p-4 text-sm leading-6 text-[#785b2f]">No verified questions are published for {subject} yet.</p><p className="mt-4 text-sm leading-6 text-[#736d7e]">Question papers must be added by an authorized administrator, then extracted, checked against the syllabus, and published before they appear here.</p></>
        : <div className="mt-5 space-y-4">{progressError && <p role="alert" className="rounded-xl border border-[#eadfcb] bg-[#fcf7ee] p-3 text-sm text-[#785b2f]">{progressError}</p>}<p className="text-xs leading-5 text-[#736d7e]">These are verified historical records. Repeat counts use exact normalized text; frequency is a preparation insight, not a promise about a future exam.</p>{Object.entries(questions.reduce<Record<string, PublishedQuestion[]>>((groups, question) => {
            const analysis = questionAnalysis(question);
            const unit = analysis?.syllabus_units?.unit_number;
            const label = unit ? `Unit ${unit} · ${analysis?.syllabus_units?.title || 'Syllabus unit'}` : 'Unit not assigned';
            (groups[label] ||= []).push(question);
            return groups;
          }, {})).map(([unit, items]) => <section key={unit} className="overflow-hidden rounded-xl border border-[#e7e2ed]"><h3 className="bg-[#f5f0fa] px-4 py-3 text-base font-semibold text-[#705193]">{unit}</h3><div className="divide-y divide-[#eeeaf2]">{items.map(question => {
              const analysis = questionAnalysis(question);
              return <article key={question.id} className="p-4"><div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-[#736d7e]"><span>Q{question.question_number || '—'}</span>{question.part && <span>Part {question.part}</span>}{question.marks !== null && <span>{question.marks} marks</span>}{question.source_exam_year && <span>{question.source_exam_year}{question.source_exam_session ? ` · ${question.source_exam_session}` : ''}{question.source_paper_format ? ` · ${question.source_paper_format}` : ''}</span>}{question.source_paper_url && <a href={question.source_paper_url} target="_blank" rel="noreferrer" className="text-[#705193] underline">Source{question.source_paper_name ? ` · ${question.source_paper_name}` : ''}</a>}{question.repetition_count > 1 && <span className="rounded-full bg-[#fcf0e9] px-2 py-1 font-semibold text-[#96482e]">Exact normalized repeat · {question.repetition_count} occurrences{question.related_exam_years.length ? ` · ${question.related_exam_years.join(', ')}` : ''}</span>}{question.similar_repetition_count > 1 && <span className="rounded-full bg-[#edf3e9] px-2 py-1 font-semibold text-[#4d6845]">Similar concept · {question.similar_repetition_count} questions{question.similar_concepts[0] ? ` · ${question.similar_concepts[0]}` : ''}</span>}{analysis?.priority && <span className="rounded-full bg-[#f1eaf8] px-2 py-1 font-semibold text-[#705193]">{analysis.priority} priority</span>}</div><p className="mb-3 text-sm leading-6 text-[#40394c]">{question.question_text}</p>{analysis?.priority_reason?.explanation?.length ? <p className="mb-3 text-xs leading-5 text-[#736d7e]">Why this priority: {analysis.priority_reason.explanation.join(' ')}</p> : null}<label className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#655078]">My progress<select className="min-h-10 rounded-lg border border-[#e4e2e9] bg-white px-3 text-sm" value={progress[question.id] || 'not_started'} onChange={event => onProgressChange(question.id, event.target.value as QuestionProgressStatus)}><option value="not_started">Not started</option><option value="completed">Completed</option><option value="need_revision">Need revision</option><option value="difficult">Difficult</option></select></label></article>;
            })}</div></section>)}</div>}
    </section>}
    {view === 'revisions' && <RevisionQuestions subject={subject} questions={questions} progress={progress} onProgressChange={onProgressChange} progressError={progressError} loading={loading} error={error} />}
    {view === 'planner' && <section className="min-w-0 rounded-2xl border border-[#e7e2ed] bg-white p-5">
      <div className="mb-3 flex items-center gap-2"><Icon name="calendar" className="h-5 w-5 text-[#7955ad]" /><h2 className="text-xl font-semibold">Study planner</h2></div>
      <p className="text-sm leading-6 text-[#736d7e]">Your personal tasks can be added below. A syllabus-based schedule for {subject} will become available when verified syllabus and question data are connected.</p>
    </section>}
  </div>;
}

function RevisionQuestions({ subject, questions, progress, onProgressChange, progressError, loading, error }: {
  subject: string;
  questions: PublishedQuestion[];
  progress: Record<string, QuestionProgressStatus>;
  onProgressChange: (questionId: string, status: QuestionProgressStatus) => void;
  progressError: string;
  loading: boolean;
  error: string;
}) {
  const [unit, setUnit] = useState('all');
  const [priority, setPriority] = useState('all');
  const [status, setStatus] = useState('all');
  const [part, setPart] = useState('all');
  const [category, setCategory] = useState('recommended');
  const units = [...new Set(questions.map(question => questionAnalysis(question)?.syllabus_units?.unit_number).filter((number): number is number => Boolean(number)))].sort((a, b) => a - b);
  const filtered = questions.filter(question => {
    const analysis = questionAnalysis(question);
    const savedStatus = progress[question.id] || 'not_started';
    const suggested = analysis?.priority === 'high' || question.repetition_count > 1 || question.similar_repetition_count > 1 || savedStatus === 'difficult' || savedStatus === 'need_revision';
    return (category === 'all' || (category === 'recommended' && suggested) || (category === 'repeat' && question.repetition_count > 1) || (category === 'similar' && question.similar_repetition_count > 1) || (category === 'difficult' && savedStatus === 'difficult') || (category === 'revision' && savedStatus === 'need_revision'))
      && (unit === 'all' || analysis?.syllabus_units?.unit_number === Number(unit))
      && (priority === 'all' || analysis?.priority === priority)
      && (part === 'all' || question.part === part)
      && (status === 'all' || savedStatus === status);
  });
  const filter = 'min-h-11 rounded-lg border border-[#e4e2e9] bg-white px-3 text-sm text-[#40394c]';
  return <section className="min-w-0 rounded-2xl border border-[#e7e2ed] bg-white p-5">
    <p className="mb-2 text-xs font-semibold tracking-widest text-[#7955ad]">{subject} · REVISION</p>
    <h2 className="text-2xl font-semibold">Top Revision Questions</h2>
    <p className="mt-2 text-sm leading-6 text-[#736d7e]">Historical patterns and your own progress help organize revision. These records are preparation insights, not predictions or guarantees.</p>
    {loading ? <p role="status" className="mt-4 rounded-xl bg-[#f7f3fb] p-4 text-sm text-[#655078]">Loading published questions…</p>
      : error ? <p role="alert" className="mt-4 rounded-xl bg-[#fcf7ee] p-4 text-sm text-[#785b2f]">{error}</p>
      : questions.length === 0 ? <p className="mt-4 rounded-xl bg-[#fcf7ee] p-4 text-sm text-[#785b2f]">No verified questions are published for this subject yet.</p>
      : <>
        {progressError && <p role="alert" className="mt-4 rounded-lg bg-[#fcf7ee] p-3 text-sm text-[#785b2f]">{progressError}</p>}
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-xs font-medium text-[#655078]">Question set<select className={filter} value={category} onChange={event => setCategory(event.target.value)}><option value="recommended">Recommended</option><option value="all">All verified</option><option value="repeat">Exact repeats</option><option value="similar">Similar concepts</option><option value="difficult">Marked difficult</option><option value="revision">Needs revision</option></select></label>
          <label className="grid gap-1 text-xs font-medium text-[#655078]">Unit<select className={filter} value={unit} onChange={event => setUnit(event.target.value)}><option value="all">All units</option>{units.map(number => <option key={number} value={number}>Unit {number}</option>)}</select></label>
          <label className="grid gap-1 text-xs font-medium text-[#655078]">Priority<select className={filter} value={priority} onChange={event => setPriority(event.target.value)}><option value="all">All priorities</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></label>
          <label className="grid gap-1 text-xs font-medium text-[#655078]">Exam part<select className={filter} value={part} onChange={event => setPart(event.target.value)}><option value="all">All parts</option><option value="A">Part A</option><option value="B">Part B</option><option value="C">Part C</option></select></label>
          <label className="grid gap-1 text-xs font-medium text-[#655078]">My progress<select className={filter} value={status} onChange={event => setStatus(event.target.value)}><option value="all">All statuses</option><option value="not_started">Not started</option><option value="completed">Completed</option><option value="need_revision">Need revision</option><option value="difficult">Difficult</option></select></label>
        </div>
        {filtered.length === 0 ? <p className="mt-5 rounded-xl bg-[#f7f3fb] p-4 text-sm text-[#655078]">No questions match these filters.</p> : <div className="mt-5 divide-y divide-[#eeeaf2] rounded-xl border border-[#e7e2ed]">{filtered.map(question => {
          const analysis = questionAnalysis(question);
          return <article key={question.id} className="p-4"><div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-[#736d7e]"><span>Q{question.question_number || '—'}</span>{analysis?.syllabus_units && <span>Unit {analysis.syllabus_units.unit_number}</span>}{question.source_exam_year && <span>{question.source_exam_year}{question.source_exam_session ? ` · ${question.source_exam_session}` : ''}{question.source_paper_format ? ` · ${question.source_paper_format}` : ''}</span>}{question.source_paper_url && <a href={question.source_paper_url} target="_blank" rel="noreferrer" className="text-[#705193] underline">Source{question.source_paper_name ? ` · ${question.source_paper_name}` : ''}</a>}{question.repetition_count > 1 && <span className="rounded-full bg-[#fcf0e9] px-2 py-1 font-semibold text-[#96482e]">Repeated {question.repetition_count}×</span>}{question.similar_repetition_count > 1 && <span className="rounded-full bg-[#edf3e9] px-2 py-1 font-semibold text-[#4d6845]">Similar concept · {question.similar_repetition_count} questions</span>}{analysis?.priority && <span className="rounded-full bg-[#f1eaf8] px-2 py-1 font-semibold text-[#705193]">{analysis.priority} priority</span>}</div><p className="mb-3 text-sm leading-6 text-[#40394c]">{question.question_text}</p>{analysis?.priority_reason?.explanation?.length ? <p className="mb-3 text-xs leading-5 text-[#736d7e]">Why this priority: {analysis.priority_reason.explanation.join(' ')}</p> : null}<label className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#655078]">My progress<select className={filter} value={progress[question.id] || 'not_started'} onChange={event => onProgressChange(question.id, event.target.value as QuestionProgressStatus)}><option value="not_started">Not started</option><option value="completed">Completed</option><option value="need_revision">Need revision</option><option value="difficult">Difficult</option></select></label></article>;
        })}</div>}
      </>}
  </section>;
}

function Metric({ label, value, detail }: { label: string; value: number; detail?: string }) {
  return <article className="rounded-xl border border-[#e7e2ed] bg-white p-4"><p className="text-xs font-medium text-[#736d7e]">{label}</p><p className="mt-2 text-2xl font-semibold tabular-nums text-[#40394c]">{value.toLocaleString()}</p>{detail && <p className="mt-1 text-xs text-[#736d7e]">{detail} of tracked questions</p>}</article>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block min-w-0"><span className="mb-2 block text-sm font-medium text-[#51495e]">{label}</span>{children}</label>;
}
function Task({ task, toggle, compact = false }: { task: StudyTask; toggle: () => void; compact?: boolean }) {
  return <button onClick={toggle} aria-pressed={task.done} className={`flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-3 text-left ${task.color} ${focus}`}>
    <span className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border ${task.done ? 'border-[#9475b8] bg-[#9475b8] text-white' : 'border-current'}`}>{task.done && <Icon name="check" className="h-3 w-3" />}</span>
    <span className="min-w-0 flex-1"><span className={`block ${compact ? 'text-xs' : 'text-sm'} font-medium ${task.done ? 'line-through' : ''}`}>{task.title}</span>{!compact && <span className="mt-1 block text-xs">{task.subject} · {task.time}</span>}</span>
    {compact && <Icon name={task.done ? 'check' : 'clock'} className="h-3.5 w-3.5" />}
  </button>;
}

export default App;
