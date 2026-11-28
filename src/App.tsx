import { useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { supabase, supabaseConfigured } from './lib/supabase';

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

const initialTasks = [
  { title: 'Revise differentiation', subject: 'Mathematics', time: '09:00 – 10:00', done: true, color: 'bg-[#eee8fb] text-[#7053a1]' },
  { title: 'Data structures · Unit 3', subject: 'Computer Science', time: '10:30 – 11:30', done: false, color: 'bg-[#e5efe6] text-[#476b4f]' },
  { title: 'Practice problem set', subject: 'Physics', time: '14:00 – 15:00', done: false, color: 'bg-[#f9eddc] text-[#8c652e]' },
];
const control = 'w-full min-h-12 rounded-lg border border-[#e4e2e9] bg-white px-3.5 text-sm text-[#292535] outline-none transition focus:border-[#8460c4] focus-visible:ring-2 focus-visible:ring-[#bda4e3]/40 placeholder:text-[#827d8b]';
const focus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9872cc] focus-visible:ring-offset-2';
type StudyRecord = { id: string; subject: string; department: string; regulation: string; checks: Record<string, boolean> };
function readStudies(): StudyRecord[] {
  try {
    const value = JSON.parse(localStorage.getItem('bloom-studies-v1') || '[]');
    return Array.isArray(value) ? value.filter(item => item && typeof item.id === 'string' && typeof item.subject === 'string' && typeof item.department === 'string' && typeof item.regulation === 'string' && item.checks && typeof item.checks === 'object') : [];
  } catch { return []; }
}
const questionUnits = [
  { title: 'Foundations & complexity', a: ['Define an abstract data type with an example.', 'What is the difference between time and space complexity?'], b: ['Explain Big O, Big Ω and Big Θ notation with suitable examples.'], c: ['Compare two algorithms for finding duplicate elements and justify your choice using time and space analysis.'] },
  { title: 'Lists, stacks & queues', a: ['State two differences between an array and a linked list.', 'Define stack overflow and stack underflow.'], b: ['Explain insertion and deletion in a singly linked list with algorithms.'], c: ['Design a queue using two stacks. Trace enqueue and dequeue operations and analyse their complexity.'] },
  { title: 'Trees', a: ['Define a binary search tree.', 'What is the balance factor of a node in an AVL tree?'], b: ['Explain inorder, preorder and postorder traversals with an example.'], c: ['Construct an AVL tree for the keys 30, 20, 10, 25, 28, 40 and 50. Explain each rotation.'] },
  { title: 'Graphs', a: ['Differentiate directed and undirected graphs.', 'What is a spanning tree?'], b: ['Compare breadth-first and depth-first search with algorithms and complexity.'], c: ['Use Dijkstra’s algorithm on a weighted graph of your choice. Show every iteration and discuss its limitations.'] },
  { title: 'Searching, sorting & hashing', a: ['What precondition is required for binary search?', 'Define a hash collision and name two resolution techniques.'], b: ['Explain merge sort with an example and derive its time complexity.'], c: ['Design a hash table for student records. Compare chaining and open addressing and justify a collision strategy.'] },
];
const questionCount = questionUnits.reduce((sum, unit) => sum + unit.a.length + unit.b.length + unit.c.length, 0);
function studyPercentage(checks: Record<string, boolean>) {
  return Math.round(Object.entries(checks).filter(([key, value]) => key.includes('-q-') && value).length / questionCount * 100);
}

function App() {
  const [tab, setTab] = useState<'signup' | 'login'>('signup');
  const [visible, setVisible] = useState(false);
  const [dashboard, setDashboard] = useState(false);
  const [name, setName] = useState('');
  const [tasks, setTasks] = useState(initialTasks);
  const [activeDay, setActiveDay] = useState(2);
  const [running, setRunning] = useState(false);
  const [seconds, setSeconds] = useState(25 * 60);
  const [newTask, setNewTask] = useState('');
  const [notice, setNotice] = useState('');
  const [department, setDepartment] = useState('');
  const [regulation, setRegulation] = useState('');
  const [subjectCode, setSubjectCode] = useState('');
  const [started, setStarted] = useState(false);
  const [view, setView] = useState<'overview' | 'questions' | 'planner'>('overview');
  const [studies, setStudies] = useState<StudyRecord[]>(readStudies);
  const [activeId, setActiveId] = useState('');
  const [saveError, setSaveError] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [college, setCollege] = useState('');
  const [degree, setDegree] = useState('');
  const [semester, setSemester] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const activeStudy = studies.find(item => item.id === activeId);
  useEffect(() => {
    try { localStorage.setItem('bloom-studies-v1', JSON.stringify(studies)); setSaveError(false); }
    catch { setSaveError(true); }
  }, [studies]);
  useEffect(() => {
    if (!supabase) return;
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active || !data.session) return;
      setName(String(data.session.user.user_metadata.full_name || ''));
      setDashboard(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      if (session) {
        setName(String(session.user.user_metadata.full_name || ''));
        setDashboard(true);
      } else setDashboard(false);
    });
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, []);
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
    const subject = subjectCode.trim().toUpperCase();
    setSubjectCode(subject);
    const id = `${department}:${regulation}:${subject}`;
    setStudies(current => current.some(item => item.id === id) ? current : [...current, { id, subject, department, regulation, checks: {} }]);
    setActiveId(id);
    setView('questions');
    setTasks([
      { title: 'Review syllabus and choose key topics', subject, time: 'Session 1 · 25 minutes', done: false, color: 'bg-[#eee8fb] text-[#7053a1]' },
      { title: 'Revise notes and core concepts', subject, time: 'Session 2 · 25 minutes', done: false, color: 'bg-[#e5efe6] text-[#476b4f]' },
      { title: 'Practice questions and review mistakes', subject, time: 'Session 3 · 25 minutes', done: false, color: 'bg-[#f9eddc] text-[#8c652e]' },
    ]);
    setRunning(false);
    setSeconds(1500);
    setStarted(true);
  }
  function addTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!newTask.trim()) return;
    setTasks([...tasks, { title: newTask.trim(), subject: 'Independent study', time: 'Your next session', done: false, color: 'bg-[#eee8fb] text-[#7053a1]' }]);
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
            <p className="mt-1 text-sm text-[#655078]">Ready? Pick a subject and start.</p>
          </div>
          <p className="mb-5 px-1 text-sm leading-5 text-[#736d7e]">{saveError ? 'Preview · Storage unavailable; progress is temporary.' : 'Preview · Progress saved on this device. Calendar is temporary.'}</p>
          <nav aria-label="Student workspace" className="fixed bottom-0 left-1/2 z-30 grid w-full max-w-[480px] -translate-x-1/2 grid-cols-3 gap-1 border-t border-[#e4daef] bg-white/95 px-3 pt-2 pb-[max(12px,env(safe-area-inset-bottom))] shadow-[0_-8px_25px_#49335d08] backdrop-blur-xl">
            {([{ key: 'overview', label: 'Dashboard', icon: 'book' }, { key: 'questions', label: 'Questions', icon: 'spark' }, { key: 'planner', label: 'Study planner', icon: 'calendar' }] as const).map(item => <button key={item.key} aria-current={view === item.key ? 'page' : undefined} onClick={() => { if (item.key !== 'overview' && !started) { setNotice('Start or resume a subject to open questions and the study planner.'); setView('overview'); } else { setView(item.key); setNotice(''); } window.scrollTo({ top: 0, behavior: 'smooth' }); }} className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl px-1 text-xs font-semibold ${focus} ${view === item.key ? 'bg-[#f1eaf8] text-[#705193]' : 'text-[#736d7e]'}`}><Icon name={item.icon} className="h-5 w-5" />{item.label}</button>)}
          </nav>
          {notice && <p role="status" className="mb-4 rounded-xl bg-[#eee6f6] p-4 text-sm text-[#655078]">{notice}</p>}
          {view === 'overview' && <section className="mb-6 rounded-2xl border border-[#e7e2ed] bg-white p-5">
            <h2 className="text-xl font-semibold">Previously studied subjects</h2><p className="mt-2 text-sm text-[#736d7e]">Pick up where you left off. Percentage is based on questions checked as studied.</p>
            {studies.length === 0 ? <p className="mt-5 rounded-xl bg-[#f7f3fb] p-5 text-sm text-[#655078]">No subjects yet. Start a subject below to build your study history.</p> : <div className="mt-5 space-y-3">{studies.map(item => <article key={item.id} className="rounded-xl border border-[#e7e2ed] p-4"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="break-words text-base font-semibold">{item.subject}</h3><p className="mt-1 text-sm text-[#736d7e]">{item.department} · {item.regulation}</p></div><span className="shrink-0 rounded-lg bg-[#f1eaf8] px-2 py-1 text-sm font-semibold text-[#705193]">{studyPercentage(item.checks)}%</span></div><div className="my-3 h-1.5 overflow-hidden rounded-full bg-[#eee9f4]"><div className="h-full rounded-full bg-[#9671c5]" style={{ width: `${studyPercentage(item.checks)}%` }} /></div><button className={`flex min-h-11 w-full items-center justify-between rounded-lg bg-[#f7f3fb] px-3 text-sm font-semibold text-[#705193] ${focus}`} onClick={() => { setActiveId(item.id); setSubjectCode(item.subject); setDepartment(item.department); setRegulation(item.regulation); setStarted(true); setView('questions'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Continue studying<Icon name="arrow" className="h-4 w-4" /></button></article>)}</div>}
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
                <div><h2 className="text-xl font-semibold">Set up your study session</h2><p className="mt-1 text-sm text-[#736d7e]">Choose your academic details to get going.</p></div>
                <div className="grid gap-4">
                  <Field label="Department"><input className={control} required placeholder="e.g. Computer Science and Engineering" value={department} onChange={event => setDepartment(event.target.value)} /></Field>
                  <Field label="Subject code"><input className={control} required maxLength={24} pattern=".*\S.*" placeholder="e.g. CS3351" value={subjectCode} onChange={event => setSubjectCode(event.target.value)} /></Field>
                </div>
                <Field label="Regulation"><input className={control} required placeholder="e.g. Regulation 2021" value={regulation} onChange={event => setRegulation(event.target.value)} /></Field>
                <button type="submit" className={`flex min-h-12 w-full items-center justify-center gap-3 rounded-lg bg-[#8059b0] px-6 text-sm font-semibold text-white transition hover:bg-[#6d469c] ${focus}`}>Start<Icon name="arrow" className="h-4 w-4" /></button>
              </form>
            </div>
          </section>
          {started && <>
          {view !== 'overview' && <div className="mb-5 flex flex-wrap items-center gap-2 text-sm text-[#655078]"><Icon name="book" className="h-4 w-4" /><span className="font-semibold">{activeStudy?.subject}</span><span>· {activeStudy?.department} · {activeStudy?.regulation}</span></div>}
          {activeStudy && <div className={view === 'overview' ? 'hidden' : ''}><UnitPlanner key={activeId} subject={activeStudy.subject} view={view} checks={activeStudy.checks} setChecks={checks => setStudies(current => current.map(item => item.id === activeId ? { ...item, checks } : item))} /></div>}
          <div className={`${view !== 'planner' ? 'hidden' : 'grid'} gap-6`}>
            <section className="min-w-0 rounded-2xl border border-[#e7e2ed] bg-white p-6 md:p-8">
              <div className="flex items-center justify-between"><h2 className="text-xl font-semibold">Your study plan</h2><span className="text-sm text-[#736d7e]">{completed} of {tasks.length} complete</span></div>
              <div className="my-5 h-2 overflow-hidden rounded-full bg-[#eee9f4]"><div className="h-full rounded-full bg-[#9671c5] transition-all" style={{ width: `${completed / tasks.length * 100}%` }} /></div>
              <div className="space-y-3">{tasks.map((task, index) => <Task key={index} task={task} toggle={() => setTasks(tasks.map((item, i) => i === index ? { ...item, done: !item.done } : item))} />)}</div>
              <form onSubmit={addTask} className="mt-5 flex gap-2"><input required className={control} aria-label="New study task" placeholder="What will you work on next?" value={newTask} onChange={e => setNewTask(e.target.value)} /><button aria-label="Add task" className={`flex min-h-12 min-w-12 items-center justify-center rounded-lg bg-[#7955ad] text-white ${focus}`}><Icon name="plus" /></button></form>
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
            <div role="tablist" aria-label="Account access" className="mb-7 grid grid-cols-2 rounded-xl bg-[#f4f1f7] p-1">
              {(['signup', 'login'] as const).map(value => <button key={value} role="tab" aria-selected={tab === value} aria-controls="account-panel" id={`${value}-tab`} onClick={() => { setTab(value); setNotice(''); }} className={`min-h-11 rounded-lg text-sm font-medium transition ${focus} ${tab === value ? 'bg-white text-[#705193] shadow-sm' : 'text-[#77717f] hover:text-[#705193]'}`}>{value === 'signup' ? 'Create account' : 'Log in'}</button>)}
            </div>
            <div role="tabpanel" id="account-panel" aria-labelledby={`${tab}-tab`}>
              <h2 className="text-[27px] font-semibold tracking-[-0.8px]">{tab === 'signup' ? <span className="fg-inline-bold font-bold">One App Between You and Your Arrear.</span> : 'Welcome back, bright mind.'}</h2>
              <p className="mb-7 mt-2 text-sm leading-6 text-[#797180]">{tab === 'signup' ? <span className="fg-inline-font-normal font-normal" data-fge-id="fge-183">Because Engineering Isn't Hard Enough Already.</span> : 'Your goals, plans, and next chapter are waiting for you.'}</p>
              <form onSubmit={submit} className="space-y-4">
                {tab === 'signup' && <Field label="Full name"><input className={control} required autoComplete="name" placeholder="What should we call you?" value={name} onChange={event => setName(event.target.value)} /></Field>}
                <Field label="Email address"><input className={control} type="email" required autoComplete="email" placeholder="you@college.edu" value={email} onChange={event => setEmail(event.target.value)} /></Field>
                <Field label="Password"><div className="relative"><input className={`${control} pr-12`} type={visible ? 'text' : 'password'} required minLength={8} autoComplete={tab === 'signup' ? 'new-password' : 'current-password'} placeholder={tab === 'signup' ? 'Create a strong password' : 'Enter your password'} value={password} onChange={event => setPassword(event.target.value)} /><button type="button" aria-label={visible ? 'Hide password' : 'Show password'} aria-pressed={visible} onClick={() => setVisible(!visible)} className={`absolute right-0 top-0 flex h-12 w-12 items-center justify-center rounded-lg text-[#82798e] ${focus}`}><Icon name={visible ? 'eyeoff' : 'eye'} className="h-[18px] w-[18px]" /></button></div></Field>
                {tab === 'signup' ? <>
                  <Field label="College name"><input className={control} required autoComplete="organization" placeholder="Your college or university" value={college} onChange={event => setCollege(event.target.value)} /></Field>
                  <div className="grid gap-4">
                    <Field label="Degree"><input className={control} required placeholder="B.E. or B.Tech" value={degree} onChange={event => setDegree(event.target.value)} /></Field>
                    <Field label="Department"><input className={control} required placeholder="Your department" value={department} onChange={event => setDepartment(event.target.value)} /></Field>
                  </div>
                  <Field label="Regulation"><input className={control} required placeholder="e.g. Regulation 2021" value={regulation} onChange={event => setRegulation(event.target.value)} /></Field>
                  <Field label="Current semester"><select className={control} required value={semester} onChange={event => setSemester(event.target.value)}><option value="" disabled>Select semester</option>{Array.from({ length: 8 }, (_, i) => String(i + 1)).map(value => <option key={value} value={value}>Semester {value}</option>)}</select></Field>
                  <p className="flex items-start gap-2 text-xs leading-5 text-[#82798b]"><Icon name="spark" className="mt-0.5 h-3.5 w-3.5 text-[#8b66b2]" />Academic catalog choices are being connected; enter your details as they appear at your university.</p>
                </> : <div className="flex items-center justify-end text-sm"><button type="button" className={`min-h-11 text-[#7955ad] ${focus}`} onClick={async () => { if (!supabase || !email) { setNotice(!email ? 'Enter your email address first.' : 'Connect Supabase before requesting a password reset.'); return; } const { error } = await supabase.auth.resetPasswordForEmail(email); setNotice(error ? error.message : 'If an account exists for this email, a password reset link has been sent.'); }}>Forgot password?</button></div>}
                <button type="submit" disabled={authBusy} className={`flex min-h-[50px] w-full items-center justify-center gap-3 rounded-lg bg-[#8059b0] px-4 text-sm font-semibold text-white shadow-[0_4px_10px_#8059b025] transition hover:bg-[#6d469c] disabled:opacity-60 ${focus}`}>{authBusy ? 'Connecting…' : tab === 'signup' ? 'Create my study space' : 'Enter my study space'}<Icon name="arrow" className="h-4 w-4" /></button>
                {notice && <p role="status" className="text-sm text-[#705193]">{notice}</p>}
              </form>
              <p className="mt-4 text-center text-xs leading-5 text-[#82798b]">{supabaseConfigured ? 'Secure account access powered by Supabase Auth.' : 'Authentication is unavailable until Supabase is configured.'}</p>
              <div className="mt-6 border-t border-[#eeeaf2] pt-5 text-center text-sm text-[#797180]">{tab === 'signup' ? 'Already growing with us?' : 'New to Vinaa?'} <button onClick={() => setTab(tab === 'signup' ? 'login' : 'signup')} className={`min-h-11 px-1 font-semibold text-[#8059aa] ${focus}`}>{tab === 'signup' ? 'Log in' : 'Create an account'}</button></div>
            </div>
          </section>
        </main>
      )}
      <footer className={`flex flex-col items-center gap-3 px-5 pt-4 text-center text-xs text-[#736d7e] ${dashboard ? 'pb-28' : 'pb-6'}`}><span>© {new Date().getFullYear()} வினா, Vinaa. Built for your becoming.</span><span className="flex items-center gap-1.5"><Icon name="leaf" className="h-3.5 w-3.5" /> A calmer way to get there.</span></footer>
    </div>
    </div>
  );
}

const unitParts = ['Part A', 'Part B', 'Part C', 'Revision'];
const unitNumbers = [1, 2, 3, 4, 5];
function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function UnitPlanner({ subject, view, checks, setChecks }: { subject: string; view: string; checks: Record<string, boolean>; setChecks: (checks: Record<string, boolean>) => void }) {
  const [openUnit, setOpenUnit] = useState(1);
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [selected, setSelected] = useState(() => dateKey(new Date()));
  const [unit, setUnit] = useState('1');
  const [part, setPart] = useState('Part A');
  const [time, setTime] = useState('09:00');
  const [sessions, setSessions] = useState<{ id: number; date: string; unit: string; part: string; time: string }[]>([]);
  const [message, setMessage] = useState('');
  const total = questionCount;
  const done = Object.entries(checks).filter(([key, value]) => key.includes('-q-') && value).length;
  const revised = unitNumbers.filter(number => checks[`${number}-Revision`]).length;
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const offset = (month.getDay() + 6) % 7;
  const selectedSessions = sessions.filter(session => session.date === selected).sort((a, b) => a.time.localeCompare(b.time));
  function moveMonth(amount: number) {
    setMonth(new Date(month.getFullYear(), month.getMonth() + amount, 1));
  }
  function schedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sessions.some(session => session.date === selected && session.time === time)) {
      setMessage('You already have a session at this time. Please choose another time.');
      return;
    }
    setSessions([...sessions, { id: Date.now(), date: selected, unit, part, time }]);
    setMessage(`Unit ${unit} · ${part} scheduled for ${selected} at ${time}.`);
  }
  return <div className="mb-7 space-y-6">
    <section className={`${view !== 'questions' ? 'hidden' : ''} min-w-0 rounded-2xl border border-[#e7e2ed] bg-white p-4`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div><p className="mb-2 text-xs font-semibold tracking-widest text-[#7955ad]">{subject} · QUESTION BANK</p><h2 className="text-2xl font-semibold">Important questions, unit by unit.</h2><p className="mt-2 text-sm text-[#736d7e]">Open a unit, study its questions, and check each one off.</p></div>
        <div className="rounded-xl bg-[#f1eaf8] px-4 py-3 text-sm text-[#705193]"><span className="text-2xl font-semibold">{Math.round(done / total * 100)}%</span> complete</div>
      </div>
      <div className="my-5 h-2 overflow-hidden rounded-full bg-[#eee9f4]" role="progressbar" aria-label="Unit checklist completion" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}><div className="h-full rounded-full bg-[#9671c5] transition-all" style={{ width: `${done / total * 100}%` }} /></div>
      <p className="mb-5 rounded-xl border border-[#eadfcb] bg-[#fcf7ee] p-4 text-sm leading-6 text-[#785b2f]">Sample question bank: Data Structures. These demonstrate the app flow only; they are not matched to {subject} or your regulation and are not verified important exam questions.</p>
      <p className="mb-4 text-xs leading-5 text-[#736d7e]">Sample priorities: 1 = first, 2 = next, 3 = later. Priorities are illustrative, not exam predictions.</p>
      <div aria-label="Choose a unit" className="mb-6 flex gap-2 overflow-x-auto pb-2">{questionUnits.map((item, index) => {
        const number = index + 1;
        const count = Object.entries(checks).filter(([key, value]) => key.startsWith(`${number}-q-`) && value).length;
        const size = item.a.length + item.b.length + item.c.length;
        return <button key={number} aria-pressed={openUnit === number} onClick={() => setOpenUnit(number)} className={`min-h-20 min-w-[105px] shrink-0 rounded-xl border p-3 text-left ${focus} ${openUnit === number ? 'border-[#8059b0] bg-[#8059b0] text-white' : 'border-[#e7e2ed] bg-[#faf8fc] text-[#655078]'}`}><span className="block text-base font-semibold">Unit {number}</span><span className="mt-2 block text-xs">{count}/{size} · {Math.round(count / size * 100)}%</span></button>;
      })}</div>
      <h3 className="mb-4 text-xl font-semibold">Unit {openUnit} · {questionUnits[openUnit - 1].title}</h3>
      <div className="space-y-4">{(['a', 'b', 'c'] as const).map((partKey, partIndex) => {
        const questions = questionUnits[openUnit - 1][partKey];
        const count = questions.filter((_, index) => checks[`${openUnit}-q-${partKey}-${index}`]).length;
        return <section key={partKey} className="overflow-hidden rounded-xl border border-[#e7e2ed]"><div className="flex items-center justify-between gap-3 bg-[#f5f0fa] px-4 py-3"><h4 className="text-base font-semibold text-[#705193]">Part {partKey.toUpperCase()} <span className="ml-2 text-sm font-normal">{['Short answers', 'Detailed answers', 'Application & analysis'][partIndex]}</span></h4><span className="shrink-0 text-sm text-[#655078]">{count}/{questions.length}</span></div><div className="divide-y divide-[#eeeaf2]">{questions.map((question, index) => {
          const key = `${openUnit}-q-${partKey}-${index}`;
          const priority = partKey === 'a' ? index + 1 : partKey === 'b' ? 1 : 3;
          return <label key={key} className="flex min-h-14 cursor-pointer items-start gap-3 px-4 py-4 hover:bg-[#fcfaff]"><input type="checkbox" checked={!!checks[key]} onChange={event => setChecks({ ...checks, [key]: event.target.checked })} className="mt-1 h-5 w-5 shrink-0 accent-[#8059b0] focus-visible:ring-2 focus-visible:ring-[#9872cc]" /><span className="min-w-0 flex-1"><span className="mb-3 flex items-center justify-between gap-3"><span className="text-xs font-semibold text-[#736d7e]">QUESTION {index + 1}</span><span aria-label={`Sample priority ${priority}`} className={`shrink-0 rounded-md border px-2 py-1 text-xs font-semibold ${priority === 1 ? 'border-[#f0d3c7] bg-[#fcf0e9] text-[#96482e]' : priority === 2 ? 'border-[#e4d5f0] bg-[#f3ebfa] text-[#765096]' : 'border-[#d7e2cf] bg-[#eff4e9] text-[#506b3d]'}`}>Priority {priority}</span></span><span className={`block text-sm leading-6 ${checks[key] ? 'text-[#655078] line-through' : 'text-[#40394c]'}`}>{question}</span></span></label>;
        })}</div></section>;
      })}</div>
      <label className="mt-4 flex min-h-14 cursor-pointer items-center gap-3 rounded-xl bg-[#f0f4ec] p-4 text-sm font-medium text-[#4d6845]"><input type="checkbox" checked={!!checks[`${openUnit}-Revision`]} onChange={event => setChecks({ ...checks, [`${openUnit}-Revision`]: event.target.checked })} className="h-5 w-5 accent-[#59754f]" />Revision completed for Unit {openUnit}</label>
      <div aria-live="polite" className="mt-5 flex flex-wrap justify-between gap-2 text-sm text-[#655078]"><span>{done} of {total} questions studied · {studyPercentage(checks)}%</span><span>{revised} of {unitNumbers.length} units revised</span></div>
    </section>
    <section className={`${view !== 'planner' ? 'hidden' : 'grid'} min-w-0 overflow-hidden rounded-2xl border border-[#e7e2ed] bg-white`}>
      <div className="min-w-0 p-4">
        <div className="mb-5 flex items-center gap-2"><Icon name="calendar" className="h-5 w-5 text-[#7955ad]" /><h2 className="text-xl font-semibold">Study calendar</h2></div>
        <div className="mb-4 flex items-center justify-between gap-2">
          <button type="button" onClick={() => moveMonth(-1)} aria-label="Previous month" className={`flex h-11 w-11 items-center justify-center rounded-lg hover:bg-[#f1eaf8] ${focus}`}><Icon name="chevron" className="h-4 w-4 rotate-180" /></button>
          <h3 aria-live="polite" className="text-base font-semibold">{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h3>
          <button type="button" onClick={() => moveMonth(1)} aria-label="Next month" className={`flex h-11 w-11 items-center justify-center rounded-lg hover:bg-[#f1eaf8] ${focus}`}><Icon name="chevron" className="h-4 w-4" /></button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center">
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day, i) => <span key={`label-${i}`} className="py-2 text-xs font-medium text-[#736d7e]">{day}</span>)}
          {Array.from({ length: offset }, (_, i) => <span key={`blank-${i}`} />)}
          {Array.from({ length: days }, (_, i) => {
            const date = new Date(month.getFullYear(), month.getMonth(), i + 1);
            const key = dateKey(date);
            const hasSession = sessions.some(session => session.date === key);
            return <button key={key} type="button" aria-label={`${date.toLocaleDateString(undefined, { dateStyle: 'full' })}${hasSession ? ', study scheduled' : ''}`} aria-pressed={selected === key} aria-current={key === dateKey(new Date()) ? 'date' : undefined} onClick={() => { setSelected(key); setMessage(''); }} className={`flex min-h-11 min-w-0 flex-col items-center justify-center rounded-lg text-sm ${focus} ${selected === key ? 'bg-[#8059b0] text-white' : key === dateKey(new Date()) ? 'bg-[#eee6f6] font-semibold text-[#705193]' : 'text-[#51495e] hover:bg-[#f4eff9]'}`}>{i + 1}<span className={`mt-0.5 h-1 w-1 rounded-full ${hasSession ? selected === key ? 'bg-white' : 'bg-[#8059b0]' : 'bg-transparent'}`} /></button>;
          })}
        </div>
        <p className="mt-4 text-sm text-[#736d7e]">Select a date to plan a session. Dots mark scheduled days.</p>
      </div>
      <div className="min-w-0 border-t border-[#e7e2ed] bg-[#faf8fc] p-4">
        <h3 className="text-lg font-semibold">{new Date(`${selected}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</h3>
        <p className="mt-1 text-sm text-[#736d7e]">Make a little time for your next unit.</p>
        <form onSubmit={schedule} className="mt-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Unit"><select value={unit} onChange={event => setUnit(event.target.value)} className={control}>{unitNumbers.map(number => <option key={number} value={number}>Unit {number}</option>)}</select></Field>
            <Field label="Study / revision"><select value={part} onChange={event => setPart(event.target.value)} className={control}>{unitParts.map(label => <option key={label}>{label}</option>)}</select></Field>
          </div>
          <Field label="Start time"><input type="time" required className={control} value={time} onChange={event => setTime(event.target.value)} /></Field>
          <button className={`flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#8059b0] text-sm font-semibold text-white hover:bg-[#6d469c] ${focus}`}><Icon name="plus" className="h-4 w-4" />Schedule session</button>
          {message && <p role="status" className="text-sm text-[#655078]">{message}</p>}
        </form>
        <div className="mt-6 space-y-2">
          <h4 className="text-sm font-semibold">Planned sessions · {selectedSessions.length}</h4>
          {selectedSessions.length === 0 && <p className="py-2 text-sm text-[#736d7e]">A little breathing room. Add your first session above.</p>}
          {selectedSessions.map(session => <div key={session.id} className="flex items-center justify-between gap-2 rounded-lg border border-[#e7e2ed] bg-white p-3"><div className="min-w-0"><p className="text-sm font-medium">Unit {session.unit} · {session.part}</p><p className="mt-1 text-sm text-[#736d7e]">{session.time} · {subject}</p></div><button type="button" aria-label={`Remove Unit ${session.unit} ${session.part} session at ${session.time}`} onClick={() => { setSessions(sessions.filter(item => item.id !== session.id)); setMessage('Session removed.'); }} className={`min-h-11 rounded-lg px-2 text-sm text-[#7955ad] ${focus}`}>Remove</button></div>)}
        </div>
        <p className="mt-5 text-xs text-[#736d7e]">Calendar sessions are temporary. Question progress is saved in this browser.</p>
      </div>
    </section>
  </div>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block min-w-0"><span className="mb-2 block text-sm font-medium text-[#51495e]">{label}</span>{children}</label>;
}
function Task({ task, toggle, compact = false }: { task: typeof initialTasks[number]; toggle: () => void; compact?: boolean }) {
  return <button onClick={toggle} aria-pressed={task.done} className={`flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-3 text-left ${task.color} ${focus}`}>
    <span className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border ${task.done ? 'border-[#9475b8] bg-[#9475b8] text-white' : 'border-current'}`}>{task.done && <Icon name="check" className="h-3 w-3" />}</span>
    <span className="min-w-0 flex-1"><span className={`block ${compact ? 'text-xs' : 'text-sm'} font-medium ${task.done ? 'line-through' : ''}`}>{task.title}</span>{!compact && <span className="mt-1 block text-xs">{task.subject} · {task.time}</span>}</span>
    {compact && <Icon name={task.done ? 'check' : 'clock'} className="h-3.5 w-3.5" />}
  </button>;
}

export default App;
