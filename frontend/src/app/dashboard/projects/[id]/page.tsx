'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/hooks/use-toast';
import { fetchProjectById, makeAuthenticatedRequest } from '@/lib/api';
import ProjectEditModal from '@/components/project-edit-modal.jsx';
import { updateProject } from '@/lib/api';
import ImageAnalysisTab from '@/components/image-analysis/image-analysis-tab';

interface Project {
  id: string;
  name: string;
  description: string;
  status: string;
  client: string;
  location: string;
  startDate: string;
  endDate: string;
  area: number;
  progress: number;
  cardinalDirection?: 'north' | 'south' | 'east' | 'west';
}

export default function ProjectDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const [project, setProject] = useState<Project | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const { toast } = useToast();
  const [id, setId] = useState<string>('');
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [cardinalDirection, setCardinalDirection] = useState<'north' | 'south' | 'east' | 'west'>(
    'north'
  );
  const [isUpdatingDirection, setIsUpdatingDirection] = useState(false);

  useEffect(() => {
    const loadParams = async () => {
      const resolvedParams = await params;
      setId(resolvedParams.id);
    };
    loadParams();
  }, [params]);

  useEffect(() => {
    if (!id) {
      return;
    }

    const loadProject = async () => {
      try {
        setIsLoading(true);
        const data = await fetchProjectById(id);
        setProject(data);

        // Fetch cardinal direction from the authenticated panels endpoint
        try {
          const dirResponse = await makeAuthenticatedRequest(
            `/api/panels/layout/${id}/cardinal-direction`
          );
          if (dirResponse.ok) {
            const dirData = await dirResponse.json();
            if (dirData.success && dirData.cardinalDirection) {
              setCardinalDirection(dirData.cardinalDirection);
            }
          }
        } catch (error) {
          console.error('Error loading cardinal direction:', error);
        }
      } catch (error) {
        toast({
          title: 'Error',
          description: 'Failed to load project details. Please try again.',
          variant: 'destructive',
        });
      } finally {
        setIsLoading(false);
      }
    };

    loadProject();
  }, [id, toast]);

  const handleCardinalDirectionChange = async (direction: 'north' | 'south' | 'east' | 'west') => {
    if (!id) {
      return;
    }

    setIsUpdatingDirection(true);
    try {
      const response = await makeAuthenticatedRequest(
        `/api/panels/layout/${id}/cardinal-direction`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cardinalDirection: direction }),
        }
      );

      if (response.ok) {
        setCardinalDirection(direction);
        toast({
          title: 'Success',
          description: 'Cardinal direction updated successfully',
        });
      } else {
        throw new Error('Failed to update cardinal direction');
      }
    } catch (error) {
      toast({
        title: 'Error',
        description: 'Failed to update cardinal direction. Please try again.',
        variant: 'destructive',
      });
    } finally {
      setIsUpdatingDirection(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex justify-center py-8">
        <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  if (!project) {
    return (
      <div className="text-center py-8">
        <h2 className="text-xl font-semibold mb-2">Project Not Found</h2>
        <p className="text-gray-500 mb-4">
          The project you&apos;re looking for does not exist or you don&apos;t have access to it.
        </p>
        <Link href="/dashboard/projects">
          <Button>Back to Projects</Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold">{project.name}</h1>
          <p className="text-gray-500">{project.description}</p>
        </div>
        <div className="flex space-x-2">
          <Button variant="outline" onClick={() => setIsEditOpen(true)}>
            Edit Project
          </Button>
          <Button variant="destructive">Delete Project</Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Project Details</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <h3 className="text-sm font-medium text-gray-500">Client</h3>
              <p>{project.client}</p>
            </div>
            <div>
              <h3 className="text-sm font-medium text-gray-500">Location</h3>
              <p>{project.location}</p>
            </div>
            <div>
              <h3 className="text-sm font-medium text-gray-500">Start Date</h3>
              <p>{new Date(project.startDate).toLocaleDateString()}</p>
            </div>
            <div>
              <h3 className="text-sm font-medium text-gray-500">End Date</h3>
              <p>{project.endDate ? new Date(project.endDate).toLocaleDateString() : 'Not set'}</p>
            </div>
            <div>
              <h3 className="text-sm font-medium text-gray-500">Area</h3>
              <p>
                {typeof project.area === 'number'
                  ? `${project.area.toLocaleString()} sq ft`
                  : 'N/A'}
              </p>
            </div>
            <div>
              <h3 className="text-sm font-medium text-gray-500">Status</h3>
              <p>{project.status}</p>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Panel Layout Configuration</CardTitle>
          <CardDescription>
            Configure cardinal direction orientation for the panel layout
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium text-gray-700 mb-2 block">
                Cardinal Direction
              </label>
              <p className="text-sm text-gray-500 mb-3">
                Set the orientation of North/South/East/West for this project. This helps AI agents
                understand location descriptions in forms.
              </p>
              <div className="grid grid-cols-4 gap-2">
                {(['north', 'south', 'east', 'west'] as const).map(direction => (
                  <button
                    key={direction}
                    onClick={() => handleCardinalDirectionChange(direction)}
                    disabled={isUpdatingDirection}
                    className={`px-4 py-2 rounded border-2 transition-all ${
                      cardinalDirection === direction
                        ? 'border-blue-600 bg-blue-50 text-blue-700 font-semibold'
                        : 'border-gray-300 bg-white text-gray-700 hover:border-gray-400'
                    } disabled:opacity-50 disabled:cursor-not-allowed`}
                  >
                    {direction.charAt(0).toUpperCase() + direction.slice(1)}
                  </button>
                ))}
              </div>
              {isUpdatingDirection && <p className="text-sm text-gray-500 mt-2">Updating...</p>}
            </div>
          </div>
        </CardContent>
      </Card>

      <Tabs defaultValue="overview">
        <TabsList className="w-full border-b">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="panels">Panel Layout</TabsTrigger>
          <TabsTrigger value="documents">Documents</TabsTrigger>
          <TabsTrigger value="qc-data">QC Data</TabsTrigger>
          <TabsTrigger value="image-analysis">Image Analysis</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="pt-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle>Project Status</CardTitle>
                <CardDescription>Current completion status</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex items-center space-x-4">
                  <div className="w-full bg-gray-200 rounded-full h-4">
                    <div
                      className="bg-blue-600 h-4 rounded-full"
                      style={{ width: `${project.progress}%` }}
                    ></div>
                  </div>
                  <span className="text-sm font-medium">{project.progress}%</span>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Quick Actions</CardTitle>
                <CardDescription>Common actions for this project</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 gap-2">
                  <Link href={`/dashboard/projects/${id}/panel-layout`}>
                    <Button variant="outline" className="w-full">
                      View Panel Layout
                    </Button>
                  </Link>
                  <Link href={`/dashboard/projects/${id}/documents`}>
                    <Button variant="outline" className="w-full">
                      Upload Documents
                    </Button>
                  </Link>
                  <Link href={`/dashboard/projects/${id}/qc-data`}>
                    <Button variant="outline" className="w-full">
                      Enter QC Data
                    </Button>
                  </Link>
                  <Link href={`/dashboard/projects/${id}/ai-workspace`}>
                    <Button variant="outline" className="w-full">
                      AI Panel Workspace
                    </Button>
                  </Link>
                  <Button variant="outline" className="w-full">
                    Export Reports
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="panels" className="pt-4">
          <Card>
            <CardHeader>
              <CardTitle>Panel Layout</CardTitle>
              <CardDescription>View and edit panel layouts</CardDescription>
            </CardHeader>
            <CardContent>
              <Link href={`/dashboard/projects/${id}/panel-layout`}>
                <Button>Go to Panel Layout</Button>
              </Link>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="documents" className="pt-4">
          <Card>
            <CardHeader>
              <CardTitle>Documents</CardTitle>
              <CardDescription>Manage project documents</CardDescription>
            </CardHeader>
            <CardContent>
              <Link href={`/dashboard/projects/${id}/documents`}>
                <Button>View Documents</Button>
              </Link>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="qc-data" className="pt-4">
          <Card>
            <CardHeader>
              <CardTitle>QC Data</CardTitle>
              <CardDescription>Manage quality control data</CardDescription>
            </CardHeader>
            <CardContent>
              <Link href={`/dashboard/projects/${id}/qc-data`}>
                <Button>View QC Data</Button>
              </Link>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="image-analysis" className="pt-4">
          <Card>
            <CardHeader>
              <CardTitle>Image Analysis</CardTitle>
              <CardDescription>
                Upload an image of destruct or repair work to automatically populate panel layout
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ImageAnalysisTab projectId={id} />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {project && (
        <ProjectEditModal
          isOpen={isEditOpen}
          onClose={() => setIsEditOpen(false)}
          project={project}
          onSave={async (updated: any) => {
            try {
              const saved = await updateProject(project.id, {
                name: updated.name,
                description: updated.description,
                location: updated.location,
                status: updated.status,
                scale: undefined,
              });
              setProject({ ...project, ...saved });
              toast({ title: 'Project updated', description: 'Changes saved successfully.' });
            } catch (err) {
              toast({
                title: 'Update failed',
                description: 'Could not save changes.',
                variant: 'destructive',
              });
            }
          }}
        />
      )}
    </div>
  );
}
