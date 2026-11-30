import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  getAdminSubjects,
  addManualQuestion,
  confirmPaperPermission,
  analyzeQuestion,
  analyzeSimilarGroups,
  getJob,
  getPaperQuestions,
  getPendingPapers,
  getSimilarGroups,
  approveSyllabus,
  createSubject,
  createSyllabus,
  publishPaper,
  saveQuestionReview,
  reviewSimilarGroup,
  uploadPaper,
  type AcademicSubject,
  type ExtractedQuestion,
  type PendingPaper,
  type SimilarGroup,
} from '../lib/admin';

const control = 'min-h-11 w-full rounded-lg border border-[#e4e2e9] bg-white px-3 text-sm text-[#292535] outline-none focus:border-[#8460c4] focus-visible:ring-2 focus-visible:ring-[#bda4e3]/40';
type ReviewForm = { unitId: string; topicId: string; confidence: string; priority: string; verificationStatus: 'needs_review' | 'verified' | 'rejected'; rationale: string };

export default function AdminPaperManager() {
  const [subjects, setSubjects] = useState<AcademicSubject[]>([]);
  const [papers, setPapers] = useState<PendingPaper[]>([]);
  const [similarGroups, setSimilarGroups] = useState<SimilarGroup[]>([]);
  const [subjectId, setSubjectId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [year, setYear] = useState('');
  const [session, setSession] = useState('');
  const [paperFormat, setPaperFormat] = useState('');
  const [source, setSource] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [permissionConfirmed, setPermissionConfirmed] = useState(false);
  const [subjectDraft, setSubjectDraft] = useState({ university_name: 'Anna University', degree_name: 'B.E.', degree_level: 'UG', department_name: '', department_code: '', regulation_name: 'Regulation 2021', semester_number: '1', subject_code: '', subject_name: '' });
  const [syllabusLabel, setSyllabusLabel] = useState('');
  const [syllabusSource, setSyllabusSource] = useState('');
  const [unitLines, setUnitLines] = useState('');
  const [manualQuestion, setManualQuestion] = useState('');
  const [manualNumber, setManualNumber] = useState('');
  const [activePaper, setActivePaper] = useState('');
  const [questions, setQuestions] = useState<ExtractedQuestion[]>([]);
  const [reviews, setReviews] = useState<Record<string, ReviewForm>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const selectedSubject = subjects.find(subject => subject.id === subjectId);
  const units = useMemo(() => selectedSubject?.syllabus_versions?.filter(version => version.approved_at).flatMap(version => version.syllabus_units || []) || [], [selectedSubject]);

  async function reloadPapers() { setPapers(await getPendingPapers()); }
  useEffect(() => {
    Promise.all([getAdminSubjects(), getPendingPapers()]).then(([catalog, pending]) => {
      setSubjects(catalog);
      setPapers(pending);
      if (catalog.length) setSubjectId(catalog[0].id);
    }).catch(err => setError(err instanceof Error ? err.message : 'Could not load admin data.'));
  }, []);
  useEffect(() => {
    if (!subjectId) { setSimilarGroups([]); return; }
    getSimilarGroups(subjectId).then(setSimilarGroups).catch(err => setError(err instanceof Error ? err.message : 'Could not load similar question suggestions.'));
  }, [subjectId]);

  async function onSuggestSimilarGroups() {
    if (!subjectId) return;
    setBusy(true); setError(''); setMessage('Comparing verified questions for similar concepts…');
    try {
      const result = await analyzeSimilarGroups(subjectId);
      setSimilarGroups(await getSimilarGroups(subjectId));
      setMessage(`${result.groups_suggested} new group${result.groups_suggested === 1 ? '' : 's'} suggested from ${result.questions_considered} verified questions. Every group needs your review before students can see it.`);
    } catch (err) { setError(err instanceof Error ? err.message : 'Similarity analysis is unavailable.'); setMessage(''); }
    finally { setBusy(false); }
  }

  async function onReviewSimilarGroup(groupId: string, status: 'verified' | 'rejected') {
    setBusy(true); setError('');
    try {
      await reviewSimilarGroup(groupId, status);
      setSimilarGroups(current => current.filter(group => group.id !== groupId));
      setMessage(status === 'verified' ? 'Similar concept group verified and made available to students.' : 'Similar concept suggestion rejected.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save this group review.'); }
    finally { setBusy(false); }
  }

  async function loadQuestions(paperId: string) {
    setActivePaper(paperId);
    setError('');
    setQuestions([]);
    try {
      const records = await getPaperQuestions(paperId);
      setQuestions(records);
      setReviews(Object.fromEntries(records.map(question => [question.id, {
        unitId: question.question_analysis?.syllabus_unit_id || '',
        topicId: question.question_analysis?.topic_id || '',
        confidence: question.question_analysis?.confidence?.toString() || '',
        priority: question.question_analysis?.priority || '',
        verificationStatus: question.question_analysis?.verification_status === 'verified' || question.question_analysis?.verification_status === 'rejected' ? question.question_analysis.verification_status : 'needs_review',
        rationale: question.question_analysis?.priority_reason?.ai_suggestion_rationale || '',
      }])));
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not load extracted questions.'); }
  }

  async function onUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || !subjectId || !permissionConfirmed) return;
    setBusy(true); setError(''); setMessage('Uploading PDF and starting text extraction or OCR…');
    try {
      const result = await uploadPaper(subjectId, file, year, session, paperFormat, source, sourceUrl, permissionConfirmed);
      setMessage(result.message);
      let status = 'pending';
      for (let attempt = 0; attempt < 30 && (status === 'pending' || status === 'processing'); attempt += 1) {
        await new Promise(resolve => window.setTimeout(resolve, 2000));
        const job = await getJob(result.job_id);
        status = job.status;
        if (status === 'failed') {
          const messages: Record<string, string> = {
            OCR_REQUIRED: 'No readable text was found in this PDF.',
            OCR_UNAVAILABLE: 'This PDF needs OCR. Install Tesseract OCR and the backend dependencies, then restart the API.',
            OCR_PAGE_LIMIT: 'This scanned PDF has more pages than the configured OCR limit. Split it into smaller papers or increase VINAA_OCR_MAX_PAGES.',
            OCR_FAILED: 'Tesseract could not process one or more pages. Check its language data and the API logs.',
            OCR_TIMEOUT: 'OCR timed out on a page. Try a smaller or clearer PDF.',
            OCR_NO_TEXT: 'OCR ran but could not read enough text. Check the scan quality or add questions manually.',
            NO_NUMBERED_QUESTIONS: 'Could not identify numbered questions in this PDF. The paper needs manual extraction.',
          };
          throw new Error(messages[job.error_code || ''] || 'Paper extraction failed. Check the API logs and try again.');
        }
      }
      if (status !== 'completed') throw new Error('Extraction is taking longer than expected. Check the paper status in Admin when it finishes.');
      await reloadPapers();
      await loadQuestions(result.paper.id);
      setMessage('Questions extracted. Review every question and assign its syllabus unit before publishing.');
      setFile(null);
      setPermissionConfirmed(false);
    } catch (err) { setError(err instanceof Error ? err.message : 'Upload failed.'); }
    finally { setBusy(false); }
  }

  function updateQuestion(id: string, fields: Partial<ExtractedQuestion>) {
    setQuestions(current => current.map(question => question.id === id ? { ...question, ...fields } : question));
    updateReview(id, { verificationStatus: 'needs_review' });
  }
  function updateReview(id: string, fields: Partial<ReviewForm>) {
    setReviews(current => ({ ...current, [id]: { ...current[id], ...fields } }));
  }
  async function saveQuestionStatus(question: ExtractedQuestion, verificationStatus: ReviewForm['verificationStatus']) {
    const review = reviews[question.id];
    setBusy(true); setError('');
    try {
      await saveQuestionReview(question, review.unitId, review.topicId, review.confidence, review.priority, verificationStatus);
      updateReview(question.id, { verificationStatus });
      setMessage(verificationStatus === 'verified' ? `Question ${question.question_number || ''} verified.` : verificationStatus === 'rejected' ? `Question ${question.question_number || ''} rejected and excluded from student results.` : `Corrections to question ${question.question_number || ''} saved for review.`);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save the question review.'); }
    finally { setBusy(false); }
  }
  async function onAnalyzeQuestion(question: ExtractedQuestion) {
    setBusy(true); setError(''); setMessage('Requesting a syllabus mapping suggestion…');
    try {
      const suggestion = await analyzeQuestion(question.id);
      updateReview(question.id, {
        unitId: suggestion.syllabus_unit_id || '',
        topicId: suggestion.topic_id || '',
        confidence: suggestion.confidence.toString(),
        verificationStatus: 'needs_review',
        rationale: suggestion.priority_reason?.ai_suggestion_rationale || '',
      });
      setMessage(suggestion.cached ? 'Showing the saved analysis suggestion for review.' : 'Suggestion saved as unverified. Check the official syllabus mapping before verifying.');
    } catch (err) { setError(err instanceof Error ? err.message : 'AI suggestion is unavailable.'); }
    finally { setBusy(false); }
  }
  async function onPublish() {
    setBusy(true); setError('');
    try {
      const result = await publishPaper(activePaper);
      setMessage(`${result.published_question_count} verified question${result.published_question_count === 1 ? '' : 's'} published${result.rejected_question_count ? `; ${result.rejected_question_count} rejected question${result.rejected_question_count === 1 ? '' : 's'} excluded` : ''}.`);
      setActivePaper(''); setQuestions([]);
      await reloadPapers();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not publish the paper.'); }
    finally { setBusy(false); }
  }
  async function onConfirmPaperPermission(paperId: string) {
    setBusy(true); setError('');
    try {
      await confirmPaperPermission(paperId);
      await reloadPapers();
      setMessage('Permission confirmation recorded for this paper.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not confirm paper permission.'); }
    finally { setBusy(false); }
  }
  async function onCreateSubject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      const result = await createSubject({ ...subjectDraft, semester_number: Number(subjectDraft.semester_number) });
      const catalog = await getAdminSubjects();
      setSubjects(catalog); setSubjectId(result.subject.id);
      setMessage(`${result.subject.code} · ${result.subject.name} added to the catalog.`);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save this subject.'); }
    finally { setBusy(false); }
  }
  async function onCreateSyllabus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedSubject) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const units = unitLines.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
        const [number, title, topicText = ''] = line.split('|').map(value => value.trim());
        if (!/^\d+$/.test(number || '') || !title) throw new Error(`Use “unit number | title | optional topics” for: ${line}`);
        return { unit_number: Number(number), title, topics: topicText ? topicText.split(',').map(topic => topic.trim()).filter(Boolean) : [] };
      });
      await createSyllabus(selectedSubject.id, syllabusLabel, syllabusSource, units);
      setSubjects(await getAdminSubjects());
      setMessage('Syllabus saved for review. Check the unit mapping and approve it when the source is verified.');
      setUnitLines('');
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save the syllabus.'); }
    finally { setBusy(false); }
  }
  async function onApproveSyllabus(versionId: string) {
    setBusy(true); setError('');
    try { await approveSyllabus(versionId); setSubjects(await getAdminSubjects()); setMessage('Syllabus approved and available for review mappings.'); }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not approve the syllabus.'); }
    finally { setBusy(false); }
  }
  async function onAddManualQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activePaper) return;
    setBusy(true); setError('');
    try {
      await addManualQuestion(activePaper, { question_number: manualNumber, part: null, marks: null, question_text: manualQuestion });
      setManualQuestion(''); setManualNumber('');
      await loadQuestions(activePaper);
      setMessage('Question added for syllabus mapping and review.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not add this question.'); }
    finally { setBusy(false); }
  }

  return <section className="space-y-6 px-4 pb-24 pt-4">
    <section className="rounded-2xl border border-[#e7e2ed] bg-white p-5">
      <p className="text-xs font-semibold tracking-widest text-[#7955ad]">ADMIN · ACADEMIC DATA</p>
      <h1 className="mt-2 text-2xl font-semibold">Academic data and paper review</h1>
      <p className="mt-2 text-sm leading-6 text-[#736d7e]">Add sourced academic records, upload a permitted paper, check extracted questions against the official syllabus, and publish only after review.</p>
      {error && <p role="alert" className="mt-4 rounded-xl border border-[#eadfcb] bg-[#fcf7ee] p-3 text-sm text-[#785b2f]">{error}</p>}
      {message && <p role="status" className="mt-4 rounded-xl bg-[#f0f4ec] p-3 text-sm text-[#4d6845]">{message}</p>}
      <form onSubmit={onCreateSubject} className="mt-5 grid gap-4">
        <h2 className="text-lg font-semibold">Add academic subject</h2>
        <div className="grid gap-3 sm:grid-cols-2">{([['university_name', 'University'], ['degree_name', 'Degree'], ['department_name', 'Department'], ['department_code', 'Department code (optional)'], ['regulation_name', 'Regulation'], ['semester_number', 'Semester number'], ['subject_code', 'Subject code'], ['subject_name', 'Subject name']] as const).map(([key, label]) => <label key={key} className="block"><span className="mb-1 block text-xs font-medium text-[#51495e]">{label}</span><input className={control} required={key !== 'department_code'} type={key === 'semester_number' ? 'number' : 'text'} min={key === 'semester_number' ? 1 : undefined} max={key === 'semester_number' ? 12 : undefined} value={subjectDraft[key]} onChange={event => setSubjectDraft(current => ({ ...current, [key]: event.target.value }))} /></label>)}</div>
        <button disabled={busy} className="min-h-11 rounded-lg border border-[#8059b0] px-4 text-sm font-semibold text-[#705193] disabled:opacity-50">{busy ? 'Saving…' : 'Save subject'}</button>
      </form>
      {selectedSubject && <form onSubmit={onCreateSyllabus} className="mt-7 grid gap-4 border-t border-[#eeeaf2] pt-5">
        <div><h2 className="text-lg font-semibold">Add official syllabus · {selectedSubject.code}</h2><p className="mt-1 text-xs leading-5 text-[#736d7e]">Only enter content from a source you have checked. Units use one line each: <code>1 | Unit title | optional topic, topic</code>.</p></div>
        <div className="grid gap-3 sm:grid-cols-2"><label className="block"><span className="mb-1 block text-xs font-medium">Version label</span><input className={control} required value={syllabusLabel} onChange={event => setSyllabusLabel(event.target.value)} placeholder="Regulation 2021 · 2021 syllabus" /></label><label className="block"><span className="mb-1 block text-xs font-medium">Official source URL</span><input className={control} type="url" required value={syllabusSource} onChange={event => setSyllabusSource(event.target.value)} placeholder="https://university.edu/..." /></label></div>
        <label className="block"><span className="mb-1 block text-xs font-medium">Units and topics</span><textarea className={`${control} min-h-32 py-3`} required value={unitLines} onChange={event => setUnitLines(event.target.value)} placeholder={'1 | Unit One title | topic one, topic two\n2 | Unit Two title'} /></label>
        <button disabled={busy} className="min-h-11 rounded-lg border border-[#8059b0] px-4 text-sm font-semibold text-[#705193] disabled:opacity-50">Save syllabus for review</button>
        {selectedSubject.syllabus_versions?.map(version => <div key={version.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#f7f3fb] p-3 text-sm"><span>{version.version_label} · {version.approved_at ? 'Approved' : 'Pending approval'}</span>{!version.approved_at && <button type="button" disabled={busy} onClick={() => onApproveSyllabus(version.id)} className="min-h-10 rounded-lg px-3 font-semibold text-[#705193]">Approve source</button>}</div>)}
      </form>}
      {subjects.length === 0 ? <p className="mt-5 rounded-xl bg-[#f7f3fb] p-4 text-sm text-[#655078]">Add a subject above before uploading its papers.</p> : <form onSubmit={onUpload} className="mt-7 grid gap-4 border-t border-[#eeeaf2] pt-5">
        <h2 className="text-lg font-semibold">Upload a question paper</h2>
        <label className="block"><span className="mb-2 block text-sm font-medium text-[#51495e]">Subject</span><select className={control} required value={subjectId} onChange={event => setSubjectId(event.target.value)}>{subjects.map(subject => <option key={subject.id} value={subject.id}>{subject.code} · {subject.name} · {subject.regulations?.name || 'regulation unavailable'}</option>)}</select></label>
        <div className="grid gap-4 sm:grid-cols-2"><label className="block"><span className="mb-2 block text-sm font-medium text-[#51495e]">Exam year</span><input className={control} type="number" min="1900" max="2200" value={year} onChange={event => setYear(event.target.value)} placeholder="2024" /></label><label className="block"><span className="mb-2 block text-sm font-medium text-[#51495e]">Session</span><input className={control} value={session} onChange={event => setSession(event.target.value)} placeholder="Nov / Dec" /></label><label className="block"><span className="mb-2 block text-sm font-medium text-[#51495e]">Paper format</span><input className={control} value={paperFormat} onChange={event => setPaperFormat(event.target.value)} placeholder="Regular, arrear, supplementary…" /></label><label className="block"><span className="mb-2 block text-sm font-medium text-[#51495e]">Source name / permission note</span><input className={control} value={source} onChange={event => setSource(event.target.value)} placeholder="Official portal or permission details" /></label><label className="block sm:col-span-2"><span className="mb-2 block text-sm font-medium text-[#51495e]">Source URL (optional)</span><input className={control} type="url" value={sourceUrl} onChange={event => setSourceUrl(event.target.value)} placeholder="https://…" /></label></div>
        <label className="block"><span className="mb-2 block text-sm font-medium text-[#51495e]">PDF · maximum 20 MB</span><input className={control} required type="file" accept="application/pdf,.pdf" onChange={event => setFile(event.target.files?.[0] || null)} /></label>
        <label className="flex items-start gap-2 text-sm leading-6 text-[#655078]"><input className="mt-1" type="checkbox" checked={permissionConfirmed} onChange={event => setPermissionConfirmed(event.target.checked)} required /><span>I confirm I have permission to upload and process this paper, and the source details above are accurate.</span></label>
        <button disabled={busy || !file || !permissionConfirmed} className="min-h-12 rounded-lg bg-[#8059b0] px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Processing…' : 'Upload and extract text'}</button>
      </form>}
    </section>

    <section className="rounded-2xl border border-[#e7e2ed] bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold">Similar concept review</h2><p className="mt-1 max-w-2xl text-sm leading-6 text-[#736d7e]">AI compares verified questions within their syllabus units. Suggestions stay private until you verify them; exact wording repeats are calculated separately.</p></div><button type="button" disabled={!selectedSubject || busy} onClick={onSuggestSimilarGroups} className="min-h-11 rounded-lg bg-[#8059b0] px-4 text-sm font-semibold text-white disabled:opacity-50">Suggest similar groups</button></div>
      {!selectedSubject && <p className="mt-4 text-sm text-[#736d7e]">Add or select a catalog subject first.</p>}
      {selectedSubject && similarGroups.length === 0 && <p className="mt-4 text-sm text-[#736d7e]">No similar groups await review for {selectedSubject.code}. AI must be enabled on the server to generate suggestions.</p>}
      <div className="mt-4 space-y-3">{similarGroups.map(group => <article key={group.id} className="rounded-xl border border-[#e7e2ed] p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold">{group.label}</h3><p className="mt-1 text-xs text-[#736d7e]">Suggested confidence {Math.round(group.confidence * 100)}% · review before publishing</p><p className="mt-2 text-sm text-[#655078]">{group.reason}</p></div><div className="flex gap-2"><button type="button" disabled={busy} onClick={() => onReviewSimilarGroup(group.id, 'verified')} className="min-h-10 rounded-lg bg-[#59754f] px-3 text-xs font-semibold text-white disabled:opacity-50">Verify</button><button type="button" disabled={busy} onClick={() => onReviewSimilarGroup(group.id, 'rejected')} className="min-h-10 rounded-lg border border-[#e7e2ed] px-3 text-xs font-semibold text-[#655078] disabled:opacity-50">Reject</button></div></div><ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-[#40394c]">{group.question_group_members.map(member => { const row = Array.isArray(member.extracted_questions) ? member.extracted_questions[0] : member.extracted_questions; const papers = row ? (Array.isArray(row.question_papers) ? row.question_papers : [row.question_papers]) : []; const years = papers.map(paper => paper?.exam_year).filter(Boolean).join(', '); return <li key={member.question_id}>{row?.question_number ? `Q${row.question_number} · ` : ''}{row?.question_text}{years ? <span className="ml-2 text-xs text-[#82798b]">{years}</span> : null}</li>; })}</ol></article>)}</div>
    </section>

    <section className="rounded-2xl border border-[#e7e2ed] bg-white p-5">
      <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">Papers awaiting review</h2><button type="button" onClick={() => reloadPapers().catch(err => setError(err.message))} className="min-h-10 rounded-lg px-3 text-sm font-semibold text-[#705193]">Refresh</button></div>
      {papers.length === 0 ? <p className="mt-4 text-sm text-[#736d7e]">No papers are waiting for review.</p> : <div className="mt-4 space-y-2">{papers.map(paper => <div key={paper.id} className={`rounded-lg border p-3 ${activePaper === paper.id ? 'border-[#8059b0] bg-[#f7f3fb]' : 'border-[#e7e2ed]'}`}><button onClick={() => loadQuestions(paper.id)} className="flex min-h-11 w-full items-center justify-between gap-2 text-left text-sm"><span>{paper.exam_year || 'Year unknown'} · {paper.exam_session || 'Session unknown'}{paper.paper_format ? ` · ${paper.paper_format}` : ''} · {paper.source_name || paper.id.slice(0, 8)}</span><span className="shrink-0 text-[#705193]">{paper.analysis_jobs?.[0]?.status || 'pending'}</span></button>{paper.source_url && <a className="mt-1 inline-block text-xs text-[#705193] underline" href={paper.source_url} target="_blank" rel="noreferrer">Open recorded source</a>}<div className="mt-2 flex flex-wrap items-center justify-between gap-2"><span className={`text-xs ${paper.permission_confirmed ? 'text-[#4d6845]' : 'text-[#785b2f]'}`}>{paper.permission_confirmed ? 'Permission confirmed' : 'Permission confirmation required'}</span>{!paper.permission_confirmed && <button type="button" disabled={busy} onClick={() => onConfirmPaperPermission(paper.id)} className="min-h-10 rounded-lg border border-[#8059b0] px-3 text-xs font-semibold text-[#705193] disabled:opacity-50">I confirm permission</button>}</div></div>)}</div>}
    </section>

    {activePaper && <section className="rounded-2xl border border-[#e7e2ed] bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-semibold tracking-widest text-[#7955ad]">REVIEW BEFORE PUBLISHING</p><h2 className="mt-1 text-lg font-semibold">Extracted questions · {questions.length}</h2></div><button type="button" disabled={busy || questions.length === 0 || questions.some(question => reviews[question.id]?.verificationStatus !== 'verified')} onClick={onPublish} className="min-h-11 rounded-lg bg-[#59754f] px-4 text-sm font-semibold text-white disabled:opacity-50">Publish verified paper</button></div>
      {units.length === 0 && <p className="mt-4 rounded-xl border border-[#eadfcb] bg-[#fcf7ee] p-3 text-sm text-[#785b2f]">Add syllabus versions and units for this subject before verifying question mappings.</p>}
      <form onSubmit={onAddManualQuestion} className="mt-4 grid gap-3 rounded-xl bg-[#f7f3fb] p-4"><h3 className="text-sm font-semibold">Add a question manually</h3><div className="grid gap-3 sm:grid-cols-[160px_1fr]"><label className="block"><span className="mb-1 block text-xs font-medium">Question number</span><input className={control} value={manualNumber} onChange={event => setManualNumber(event.target.value)} placeholder="1(a)" /></label><label className="block"><span className="mb-1 block text-xs font-medium">Question text</span><input className={control} required minLength={3} value={manualQuestion} onChange={event => setManualQuestion(event.target.value)} /></label></div><button disabled={busy} className="min-h-10 justify-self-start rounded-lg border border-[#8059b0] px-4 text-sm font-semibold text-[#705193] disabled:opacity-50">Add to paper</button></form>
      <div className="mt-4 space-y-4">{questions.map(question => {
        const review = reviews[question.id] || { unitId: '', topicId: '', confidence: '', priority: '', verificationStatus: 'needs_review' as const, rationale: '' };
        const topics = units.find(unit => unit.id === review.unitId)?.syllabus_topics || [];
        return <article key={question.id} className="rounded-xl border border-[#e7e2ed] p-4"><div className="mb-3 flex items-center justify-between gap-2"><label className="flex items-center gap-2 text-xs font-semibold text-[#736d7e]">QUESTION <input className="min-h-9 w-20 rounded-md border border-[#e4e2e9] px-2" value={question.question_number || ''} onChange={event => updateQuestion(question.id, { question_number: event.target.value || null })} /></label><span className={`text-xs font-semibold ${review.verificationStatus === 'verified' ? 'text-[#4d6845]' : review.verificationStatus === 'rejected' ? 'text-[#96482e]' : 'text-[#785b2f]'}`}>{question.extraction_method} · {review.verificationStatus === 'verified' ? 'Verified' : review.verificationStatus === 'rejected' ? 'Rejected' : 'Needs review'}</span></div>
          <textarea className={`${control} min-h-28 py-3`} value={question.question_text} onChange={event => updateQuestion(question.id, { question_text: event.target.value })} aria-label={`Question ${question.question_number || ''} text`} />
          {review.rationale && <p className="mt-3 rounded-lg bg-[#f7f3fb] p-3 text-xs leading-5 text-[#655078]">AI suggestion · {review.rationale}</p>}<button type="button" disabled={busy || units.length === 0} onClick={() => onAnalyzeQuestion(question)} className="mt-3 min-h-10 rounded-lg border border-[#8059b0] px-3 text-xs font-semibold text-[#705193] disabled:opacity-50">Suggest unit/topic with AI</button>
          <div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="block"><span className="mb-1 block text-xs font-medium">Syllabus unit</span><select className={control} value={review.unitId} onChange={event => updateReview(question.id, { unitId: event.target.value, topicId: '', verificationStatus: 'needs_review' })}><option value="">Select unit</option>{units.map(unit => <option key={unit.id} value={unit.id}>Unit {unit.unit_number} · {unit.title}</option>)}</select></label><label className="block"><span className="mb-1 block text-xs font-medium">Topic (optional)</span><select className={control} value={review.topicId} onChange={event => updateReview(question.id, { topicId: event.target.value, verificationStatus: 'needs_review' })}><option value="">Select topic</option>{topics.map(topic => <option key={topic.id} value={topic.id}>{topic.title}</option>)}</select></label>
            <label className="block"><span className="mb-1 block text-xs font-medium">Exam part</span><select className={control} value={question.part || ''} onChange={event => updateQuestion(question.id, { part: (event.target.value || null) as ExtractedQuestion['part'] })}><option value="">Unknown</option><option>A</option><option>B</option><option>C</option></select></label><label className="block"><span className="mb-1 block text-xs font-medium">Marks</span><input className={control} type="number" min="0" max="100" value={question.marks ?? ''} onChange={event => updateQuestion(question.id, { marks: event.target.value ? Number(event.target.value) : null })} /></label>
            <label className="block"><span className="mb-1 block text-xs font-medium">Reviewer confidence (0–1)</span><input className={control} type="number" min="0" max="1" step="0.01" value={review.confidence} onChange={event => updateReview(question.id, { confidence: event.target.value, verificationStatus: 'needs_review' })} placeholder="e.g. 0.9" /></label><label className="block"><span className="mb-1 block text-xs font-medium">Priority (optional)</span><select className={control} value={review.priority} onChange={event => updateReview(question.id, { priority: event.target.value, verificationStatus: 'needs_review' })}><option value="">Unassigned</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></label></div>
          <div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={() => saveQuestionStatus(question, 'needs_review')} className="min-h-11 rounded-lg border border-[#8059b0] px-4 text-sm font-semibold text-[#705193] disabled:opacity-50">Save corrections</button><button type="button" disabled={busy || !review.unitId || !review.confidence} onClick={() => saveQuestionStatus(question, 'verified')} className="min-h-11 rounded-lg bg-[#8059b0] px-4 text-sm font-semibold text-white disabled:opacity-50">Save and verify</button><button type="button" disabled={busy} onClick={() => saveQuestionStatus(question, 'rejected')} className="min-h-11 rounded-lg border border-[#d4b5a7] px-4 text-sm font-semibold text-[#96482e] disabled:opacity-50">Reject question</button></div>
        </article>;
      })}</div>
    </section>}
  </section>;
}
