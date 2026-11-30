import { useEffect, useState } from 'react';
import type { CatalogSubject } from '../lib/academic';

type Props = { catalog: CatalogSubject[]; value: string; onChange: (subjectId: string) => void; required?: boolean };
type Option = [string | undefined, string | number | undefined];
const control = 'w-full min-h-12 rounded-lg border border-[#e4e2e9] bg-white px-3.5 text-sm text-[#292535] outline-none transition focus:border-[#8460c4] focus-visible:ring-2 focus-visible:ring-[#bda4e3]/40 disabled:bg-[#f5f3f7] disabled:text-[#827d8b]';

function options<T extends string | number | undefined>(pairs: Array<[string | undefined, T]>) {
  return [...new Map(pairs).entries()].filter(([id, label]) => Boolean(id) && label !== undefined && label !== '').sort((a, b) => String(a[1]).localeCompare(String(b[1]), undefined, { numeric: true }));
}

export default function AcademicCatalogPicker({ catalog, value, onChange, required = true }: Props) {
  const [universityId, setUniversityId] = useState('');
  const [degreeId, setDegreeId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [regulationId, setRegulationId] = useState('');
  const [semesterId, setSemesterId] = useState('');
  const selected = catalog.find(item => item.id === value);

  useEffect(() => {
    if (!selected) return;
    setUniversityId(selected.universityId || '');
    setDegreeId(selected.degreeId || '');
    setDepartmentId(selected.departmentId || '');
    setRegulationId(selected.regulationId || '');
    setSemesterId(selected.semesterId || '');
  }, [selected?.id, catalog]);

  const universitySubjects = catalog.filter(item => item.universityId === universityId);
  const degreeSubjects = universitySubjects.filter(item => item.degreeId === degreeId);
  const departmentSubjects = degreeSubjects.filter(item => item.departmentId === departmentId);
  const regulationSubjects = departmentSubjects.filter(item => item.regulationId === regulationId);
  const universities = options(catalog.map(item => [item.universityId, item.university]));
  const degrees = options(universitySubjects.map(item => [item.degreeId, item.degree]));
  const departments = options(degreeSubjects.map(item => [item.departmentId, item.department]));
  const regulations = options(departmentSubjects.map(item => [item.regulationId, item.regulation]));
  const semesters = [...new Map(regulationSubjects.map(item => [item.semesterId, item.semester])).entries()].filter(([id, number]) => Boolean(id) && number !== null).sort((a, b) => Number(a[1]) - Number(b[1]));
  const subjects = regulationSubjects.filter(item => item.semesterId === semesterId);
  const change = (setter: (id: string) => void, id: string, downstream: Array<(id: string) => void>) => {
    setter(id);
    downstream.forEach(clear => clear(''));
    onChange('');
  };

  return <div className="grid gap-3">
    <label className="block"><span className="mb-1 block text-sm font-medium text-[#51495e]">University</span><select className={control} required={required} value={universityId} onChange={event => change(setUniversityId, event.target.value, [setDegreeId, setDepartmentId, setRegulationId, setSemesterId])}><option value="">{universities.length ? 'Select a university' : 'No universities in catalog'}</option>{universities.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
    <label className="block"><span className="mb-1 block text-sm font-medium text-[#51495e]">Degree</span><select className={control} required={required} disabled={!universityId} value={degreeId} onChange={event => change(setDegreeId, event.target.value, [setDepartmentId, setRegulationId, setSemesterId])}><option value="">Select a degree</option>{degrees.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
    <label className="block"><span className="mb-1 block text-sm font-medium text-[#51495e]">Department</span><select className={control} required={required} disabled={!degreeId} value={departmentId} onChange={event => change(setDepartmentId, event.target.value, [setRegulationId, setSemesterId])}><option value="">Select a department</option>{departments.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
    <label className="block"><span className="mb-1 block text-sm font-medium text-[#51495e]">Regulation</span><select className={control} required={required} disabled={!departmentId} value={regulationId} onChange={event => change(setRegulationId, event.target.value, [setSemesterId])}><option value="">Select a regulation</option>{regulations.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
    <label className="block"><span className="mb-1 block text-sm font-medium text-[#51495e]">Semester</span><select className={control} required={required} disabled={!regulationId} value={semesterId} onChange={event => change(setSemesterId, event.target.value, [])}><option value="">Select a semester</option>{semesters.map(([id, number]) => <option key={id} value={id}>Semester {number}</option>)}</select></label>
    <label className="block"><span className="mb-1 block text-sm font-medium text-[#51495e]">Subject</span><select className={control} required={required} disabled={!semesterId} value={value} onChange={event => onChange(event.target.value)}><option value="">Select a subject</option>{subjects.map(item => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</select></label>
  </div>;
}
