'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useProjects } from '@/contexts/ProjectsProvider';
import { config } from '@/lib/config';
import { getRequiredAuthHeaders } from '@/lib/api';

interface Choices {
  createPanels: boolean;
  defaultWidth: number | null;
  defaultLength: number | null;
  tables: { id: string; formType: string | null; columns: Record<string, string> }[];
}
interface Note {
  row: number;
  reason: string;
}
interface TableReport {
  id: string;
  sheet: string;
  title: string | null;
  headers: string[];
  confidence: number;
  rowCount: number;
  samples: unknown[][];
  ready: number;
  alreadyImported: number;
  blockedCount: number;
  blocked: Note[];
  warningCount: number;
  warnings: Note[];
}
interface Preview {
  importId: string;
  fileName: string;
  choices: Choices;
  tables: TableReport[];
  forms: Record<string, { label: string; fields: Record<string, { label: string; key: boolean }> }>;
  formsReady: number;
  missingSize: number;
  newPanels: { panelNumber: string; width: number | null; length: number | null }[];
}
interface Result {
  formsCreated: number;
  panelsCreated: number;
  needReview: number;
  skipped: number;
}

async function send<T>(path: string, body: FormData | object): Promise<T> {
  const headers: Record<string, string> = await getRequiredAuthHeaders();
  const isFile = body instanceof FormData;
  if (!isFile) {
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(
    `${config.backend.baseUrl.replace(/\/+$/, '')}/api/excel-import/${path}`,
    {
      method: 'POST',
      headers,
      body: isFile ? body : JSON.stringify(body),
    }
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || 'Something went wrong. Please try again.');
  }
  return data as T;
}

function Notes({ title, count, notes }: { title: string; count: number; notes: Note[] }) {
  if (!count) {
    return null;
  }
  return (
    <details className="text-sm">
      <summary className="cursor-pointer font-medium">
        {title}: {count}
      </summary>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-gray-600">
        {notes.map((note, i) => (
          <li key={i}>
            Row {note.row}: {note.reason}
          </li>
        ))}
        {count > notes.length && <li>and {count - notes.length} more</li>}
      </ul>
    </details>
  );
}

export default function ExcelImportPage() {
  const { projects, selectedProject, selectProject } = useProjects();
  const projectId = selectedProject?.id || '';
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const run = async (label: string, work: () => Promise<void>) => {
    setBusy(label);
    setError('');
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy('');
    }
  };

  const uploadFile = (file: File) =>
    run('Reading the file. Large workbooks can take a minute.', async () => {
      setResult(null);
      setPreview(null);
      const body = new FormData();
      body.append('file', file);
      setPreview(await send<Preview>(projectId, body));
    });

  const update = (change: Partial<Choices>) => {
    if (!preview) {
      return;
    }
    const choices = { ...preview.choices, ...change };
    run('Checking the rows', async () => {
      setPreview(await send<Preview>(`${projectId}/${preview.importId}/preview`, choices));
    });
  };

  const updateTable = (id: string, change: Partial<Choices['tables'][number]>) => {
    if (!preview) {
      return;
    }
    update({
      tables: preview.choices.tables.map(table =>
        table.id === id ? { ...table, ...change } : table
      ),
    });
  };

  const setColumn = (id: string, columns: Record<string, string>, index: number, field: string) => {
    // A field can hold one column, so choosing it here clears it from the other column.
    const next = Object.fromEntries(
      Object.entries(columns).filter(([i, f]) => Number(i) !== index && f !== field)
    );
    if (field) {
      next[index] = field;
    }
    updateTable(id, { columns: next });
  };

  const save = () =>
    run('Creating forms and panels', async () => {
      if (!preview) {
        return;
      }
      setResult(await send<Result>(`${projectId}/${preview.importId}/commit`, preview.choices));
      setPreview(null);
    });

  if (!projectId) {
    return (
      <div className="space-y-4 p-8">
        <h1 className="text-3xl font-bold">Excel Import</h1>
        <p className="text-gray-600">Choose the project this file belongs to.</p>
        <div className="flex flex-wrap gap-2">
          {projects.map(project => (
            <Button key={project.id} variant="outline" onClick={() => selectProject(project.id)}>
              {project.name}
            </Button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-8">
      <div>
        <h1 className="text-3xl font-bold">Excel Import</h1>
        <p className="text-gray-600">
          Fill QC forms and create panels in {selectedProject?.name} from a spreadsheet.
        </p>
      </div>

      <Input
        type="file"
        accept=".xlsx,.xlsm"
        aria-label="Excel file"
        disabled={Boolean(busy)}
        onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) {
            uploadFile(file);
          }
        }}
      />

      {busy && (
        <p role="status" className="text-blue-700">
          {busy}…
        </p>
      )}
      {error && (
        <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-red-800">
          {error}
        </p>
      )}

      {result && (
        <Card>
          <CardHeader>
            <CardTitle>Import complete</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p>
              {result.formsCreated} forms and {result.panelsCreated} panels were created.
              {result.needReview > 0 && ` ${result.needReview} forms have something to check.`}
              {result.skipped > 0 && ` ${result.skipped} rows were skipped.`}
            </p>
            <Button asChild>
              <Link href={`/dashboard/forms?projectId=${projectId}&source=import`}>
                Review the forms
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}

      {preview?.tables.map((table, position) => {
        const choice = preview.choices.tables[position];
        const form = choice.formType ? preview.forms[choice.formType] : null;
        const missing = form
          ? Object.entries(form.fields)
              .filter(([name, field]) => field.key && !Object.values(choice.columns).includes(name))
              .map(([, field]) => field.label)
          : [];
        return (
          <Card key={table.id}>
            <CardHeader>
              <CardTitle>{table.title || table.sheet}</CardTitle>
              <p className="text-sm text-gray-500">
                Sheet {table.sheet}, {table.rowCount} rows
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              <label className="block text-sm font-medium">
                Form
                <select
                  className="mt-1 block w-full rounded border p-2 sm:w-80"
                  value={choice.formType || ''}
                  disabled={Boolean(busy)}
                  onChange={event =>
                    updateTable(table.id, { formType: event.target.value || null, columns: {} })
                  }
                >
                  <option value="">Do not import this table</option>
                  {Object.entries(preview.forms).map(([key, item]) => (
                    <option key={key} value={key}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              {form && (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b">
                        <th className="p-2">Column in the file</th>
                        <th className="p-2">First rows</th>
                        <th className="p-2">Form field</th>
                      </tr>
                    </thead>
                    <tbody>
                      {table.headers.map((header, index) => (
                        <tr key={index} className="border-b">
                          <td className="p-2 font-medium">{header}</td>
                          <td className="p-2 text-gray-500">
                            {table.samples
                              .map(row => row[index])
                              .filter(v => v !== null && v !== undefined)
                              .join(' · ')}
                          </td>
                          <td className="p-2">
                            <select
                              aria-label={`Form field for ${header}`}
                              className="w-full rounded border p-1"
                              disabled={Boolean(busy)}
                              value={choice.columns[index] || ''}
                              onChange={event =>
                                setColumn(table.id, choice.columns, index, event.target.value)
                              }
                            >
                              <option value="">Not used</option>
                              {Object.entries(form.fields).map(([name, field]) => (
                                <option key={name} value={name}>
                                  {field.label}
                                  {field.key ? ' *' : ''}
                                </option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {missing.length > 0 && (
                <p className="text-sm text-red-700">Choose the column for: {missing.join(', ')}</p>
              )}
              {form && (
                <p className="text-sm font-medium">
                  {table.ready} rows ready
                  {table.alreadyImported > 0 && `, ${table.alreadyImported} already imported`}
                </p>
              )}
              <Notes
                title="Rows that will be skipped"
                count={table.blockedCount}
                notes={table.blocked}
              />
              <Notes
                title="Rows to check after import"
                count={table.warningCount}
                notes={table.warnings}
              />
            </CardContent>
          </Card>
        );
      })}

      {preview && (
        <Card>
          <CardHeader>
            <CardTitle>Panels</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={preview.choices.createPanels}
                disabled={Boolean(busy)}
                onChange={event => update({ createPanels: event.target.checked })}
              />
              Create missing panels
            </label>
            {preview.newPanels.length > 0 && (
              <p className="text-sm">
                {preview.newPanels.length} new panels:{' '}
                {preview.newPanels
                  .slice(0, 30)
                  .map(p => p.panelNumber)
                  .join(', ')}
                {preview.newPanels.length > 30 && ` and ${preview.newPanels.length - 30} more`}.
                They are lined up below the existing panels, ready to drag into place.
              </p>
            )}
            {(preview.missingSize > 0 ||
              preview.choices.defaultWidth ||
              preview.choices.defaultLength) && (
              <form
                className="flex flex-wrap items-end gap-3"
                onSubmit={event => {
                  event.preventDefault();
                  const size = new FormData(event.currentTarget);
                  update({
                    defaultWidth: Number(size.get('width')),
                    defaultLength: Number(size.get('length')),
                  });
                }}
              >
                <p className="w-full text-sm">
                  Some panels have no size in the file. Enter the size to use for them.
                </p>
                <label className="text-sm">
                  Width (ft)
                  <Input
                    name="width"
                    type="number"
                    min="0.1"
                    step="any"
                    required
                    defaultValue={preview.choices.defaultWidth ?? ''}
                  />
                </label>
                <label className="text-sm">
                  Length (ft)
                  <Input
                    name="length"
                    type="number"
                    min="0.1"
                    step="any"
                    required
                    defaultValue={preview.choices.defaultLength ?? ''}
                  />
                </label>
                <Button type="submit" variant="outline" disabled={Boolean(busy)}>
                  Use this size
                </Button>
              </form>
            )}
            <Button
              onClick={save}
              disabled={Boolean(busy) || !preview.formsReady || preview.missingSize > 0}
            >
              Create {preview.formsReady} forms
              {preview.newPanels.length > 0 && ` and ${preview.newPanels.length} panels`}
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
