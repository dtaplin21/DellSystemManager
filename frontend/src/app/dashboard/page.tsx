'use client';
export const dynamic = 'force-dynamic';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { makeAuthenticatedRequest } from '@/lib/api';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { ChevronDown } from 'lucide-react';
import './dashboard.css';

interface Project {
  id: string;
  name: string;
  location?: string;
  status?: string;
  created_at?: string;
  updated_at?: string;
}

interface DashboardStats {
  qualityTestsThisMonth: number;
  panelLayouts: number;
  documents: number;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function panelCount(layout: unknown): number {
  if (!layout || typeof layout !== 'object') {
    return 0;
  }
  const panels = (layout as { panels?: unknown }).panels;
  if (Array.isArray(panels)) {
    return panels.length;
  }
  if (typeof panels === 'string') {
    try {
      const parsed = JSON.parse(panels);
      return Array.isArray(parsed) ? parsed.length : 0;
    } catch {
      return 0;
    }
  }
  return 0;
}

function isCurrentMonth(value: unknown): boolean {
  if (value === null || value === undefined || value === '') {
    return false;
  }
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) {
    return false;
  }
  const now = new Date();
  return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
}

async function readJson(response: Response): Promise<unknown> {
  if (!response.ok) {
    return null;
  }
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export default function Dashboard() {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>([]);
  const [stats, setStats] = useState<DashboardStats>({
    qualityTestsThisMonth: 0,
    panelLayouts: 0,
    documents: 0,
  });
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const fetchDashboard = async () => {
      try {
        setIsLoading(true);
        const response = await makeAuthenticatedRequest('/api/projects');
        if (!response.ok) {
          console.error('Failed to fetch projects:', response.status, response.statusText);
          setProjects([]);
          setStats({ qualityTestsThisMonth: 0, panelLayouts: 0, documents: 0 });
          return;
        }

        const data = await response.json();
        const nextProjects = Array.isArray(data) ? (data as Project[]) : [];
        setProjects(nextProjects);

        const projectStats = await Promise.all(
          nextProjects.map(async project => {
            const [qcResponse, documentsResponse, layoutResponse] = await Promise.all([
              makeAuthenticatedRequest(`/api/qc-data/${project.id}`),
              makeAuthenticatedRequest(`/api/documents/${project.id}`),
              makeAuthenticatedRequest(`/api/panels/layout/${project.id}`),
            ]);
            const qcRows = asArray(await readJson(qcResponse));
            const documentRows = asArray(await readJson(documentsResponse));
            const layout = await readJson(layoutResponse);
            return {
              qualityTestsThisMonth: qcRows.filter(row =>
                isCurrentMonth((row as { date?: unknown }).date)
              ).length,
              documents: documentRows.length,
              panelLayouts: panelCount(layout) > 0 ? 1 : 0,
            };
          })
        );

        setStats(
          projectStats.reduce(
            (totals, item) => ({
              qualityTestsThisMonth: totals.qualityTestsThisMonth + item.qualityTestsThisMonth,
              panelLayouts: totals.panelLayouts + item.panelLayouts,
              documents: totals.documents + item.documents,
            }),
            { qualityTestsThisMonth: 0, panelLayouts: 0, documents: 0 }
          )
        );
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        console.error('Error fetching dashboard data:', errorMessage, error);
        setProjects([]);
        setStats({ qualityTestsThisMonth: 0, panelLayouts: 0, documents: 0 });
      } finally {
        setIsLoading(false);
      }
    };

    fetchDashboard();
  }, []);

  return (
    <div className="dashboard-page">
      <div className="dashboard-container">
        {/* Main Content */}
        <main>
          <h1 className="dashboard-title">Quality Control Dashboard</h1>
          <p className="dashboard-subtitle">
            Monitor your geosynthetic projects, track quality control metrics, and manage panel
            layouts efficiently.
          </p>

          {/* Stats Grid */}
          <div className="dashboard-grid">
            <div className="dashboard-card">
              <div className="card-header">
                <div className="card-icon primary">📊</div>
                <div>
                  <h3 className="card-title">Active Projects</h3>
                  <p className="card-description">Currently ongoing projects</p>
                </div>
              </div>
              <div className="card-value">{projects.length}</div>
              <div className="card-actions">
                <Link href="/dashboard/projects" className="btn btn-secondary">
                  View All
                </Link>
              </div>
            </div>

            <div className="dashboard-card">
              <div className="card-header">
                <div className="card-icon success">✅</div>
                <div>
                  <h3 className="card-title">Quality Tests</h3>
                  <p className="card-description">Completed this month</p>
                </div>
              </div>
              <div className="card-value">{stats.qualityTestsThisMonth}</div>
              <div className="card-actions">
                <Link href="/dashboard/qc-data" className="btn btn-secondary">
                  View Data
                </Link>
              </div>
            </div>

            <div className="dashboard-card">
              <div className="card-header">
                <div className="card-icon warning">🎯</div>
                <div>
                  <h3 className="card-title">Panel Layouts</h3>
                  <p className="card-description">Optimized designs created</p>
                </div>
              </div>
              <div className="card-value">{stats.panelLayouts}</div>
              <div className="card-actions">
                <Link href="/dashboard/projects" className="btn btn-orange">
                  View Projects
                </Link>
              </div>
            </div>

            <div className="dashboard-card">
              <div className="card-header">
                <div className="card-icon ai">💬</div>
                <div>
                  <h3 className="card-title">AI Panel Workspace</h3>
                  <p className="card-description">
                    Unified workspace for document analysis, panel generation, and AI chat
                  </p>
                </div>
              </div>
              <div className="card-value">Ready</div>
              <div className="card-actions">
                {projects.length > 0 ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button className="btn btn-primary">
                        Open Workspace
                        <ChevronDown className="ml-2 h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-64 max-h-96 overflow-y-auto">
                      {projects.map(project => (
                        <DropdownMenuItem
                          key={project.id}
                          onClick={() =>
                            router.push(`/dashboard/projects/${project.id}/ai-workspace`)
                          }
                          className="cursor-pointer"
                        >
                          <div className="flex flex-col">
                            <span className="font-medium">{project.name}</span>
                            {project.location && (
                              <span className="text-xs text-muted-foreground">
                                {project.location}
                              </span>
                            )}
                          </div>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : (
                  <Link href="/dashboard/projects" className="btn btn-primary">
                    {isLoading ? 'Loading...' : 'No Projects - Create One'}
                  </Link>
                )}
              </div>
            </div>

            <div className="dashboard-card">
              <div className="card-header">
                <div className="card-icon info">📄</div>
                <div>
                  <h3 className="card-title">Documents</h3>
                  <p className="card-description">Reports and specifications</p>
                </div>
              </div>
              <div className="card-value">{stats.documents}</div>
              <div className="card-actions">
                <Link href="/dashboard/documents" className="btn btn-secondary">
                  Browse Files
                </Link>
              </div>
            </div>
          </div>

          {/* Quick Actions */}
          <div className="quick-actions">
            <h2>Quick Actions</h2>
            <div className="actions-grid">
              <Link href="/dashboard/projects" className="action-item">
                <div className="action-icon primary">➕</div>
                <span className="action-text">New Project</span>
              </Link>

              {projects.length > 0 ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <div className="action-item cursor-pointer">
                      <div className="action-icon ai">🤖</div>
                      <span className="action-text">AI Panel Workspace</span>
                    </div>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-64 max-h-96 overflow-y-auto">
                    {projects.map(project => (
                      <DropdownMenuItem
                        key={project.id}
                        onClick={() =>
                          router.push(`/dashboard/projects/${project.id}/ai-workspace`)
                        }
                        className="cursor-pointer"
                      >
                        <div className="flex flex-col">
                          <span className="font-medium">{project.name}</span>
                          {project.location && (
                            <span className="text-xs text-muted-foreground">
                              {project.location}
                            </span>
                          )}
                        </div>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <Link href="/dashboard/projects" className="action-item">
                  <div className="action-icon ai">🤖</div>
                  <span className="action-text">AI Panel Workspace</span>
                </Link>
              )}

              <Link href="/dashboard/qc-data" className="action-item">
                <div className="action-icon success">📈</div>
                <span className="action-text">Upload QC Data</span>
              </Link>

              <Link href="/dashboard/documents" className="action-item">
                <div className="action-icon purple">📋</div>
                <span className="action-text">Generate Report</span>
              </Link>
            </div>
          </div>

          {/* Recent Projects */}
          <div className="recent-projects">
            <h2>Recent Projects</h2>
            {isLoading ? (
              <div className="loading-spinner">
                <div className="spinner"></div>
              </div>
            ) : (
              <div>
                {projects.length === 0 ? (
                  <p className="dashboard-subtitle">
                    No projects yet. Create a project to start tracking QC data.
                  </p>
                ) : (
                  projects.map(project => (
                    <div key={project.id} className="project-item">
                      <div className="project-info">
                        <h3>{project.name}</h3>
                        <div className="project-meta">
                          {[
                            project.location,
                            project.status,
                            project.updated_at
                              ? `Updated ${new Date(project.updated_at).toLocaleDateString()}`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' • ')}
                        </div>
                      </div>
                    </div>
                  ))
                )}

                <div className="card-actions" style={{ marginTop: '1.5rem' }}>
                  <Link href="/dashboard/projects" className="btn btn-primary">
                    View All Projects
                  </Link>
                </div>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
