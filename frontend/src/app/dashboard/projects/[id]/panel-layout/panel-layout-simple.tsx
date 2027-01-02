'use client';

import React, { useState } from 'react';
import { useParams } from 'next/navigation';
import { usePanelData } from '@/hooks/usePanelData';
import { PanelLayoutErrorBoundary } from '@/components/panels/PanelLayoutErrorBoundary';
import {
  LoadingFallback,
  ErrorFallback,
  EmptyStateFallback,
} from '@/components/panels/PanelLayoutFallbacks';
import { PanelLayoutRefactored } from '@/components/panels/PanelLayoutRefactored';
import CreatePanelModal from '@/components/panels/CreatePanelModal';
import { Panel } from '@/types/panel';

// Simple, clean implementation using the new architecture
export default function PanelLayoutSimple() {
  const params = useParams();
  const projectId = params.id as string;
  const [showCreatePanelModal, setShowCreatePanelModal] = useState(false);

  // Use our custom hook for data management
  const {
    dataState,
    isLoading,
    error,
    panels,
    updatePanelPosition,
    addPanel,
    refreshData,
    clearLocalStorage,
  } = usePanelData({ projectId });

  // Handle panel position updates
  const handlePanelPositionUpdate = (
    panelId: string,
    position: { x: number; y: number; rotation?: number }
  ) => {
    updatePanelPosition(panelId, {
      x: position.x,
      y: position.y,
      rotation: position.rotation ?? 0,
    });
  };

  const handleAddPanel = () => {
    setShowCreatePanelModal(true);
  };

  const handleCreatePanel = async (panelData: {
    shape?: Panel['shape'];
    width?: number;
    length?: number;
    rollNumber?: string;
    panelNumber?: string;
    date?: string;
    location?: string;
  }) => {
    const newPanel: Omit<Panel, 'id'> = {
      shape: panelData.shape || 'rectangle',
      x: 100 + panels.length * 50,
      y: 100 + panels.length * 30,
      width: panelData.width || 40,
      height: panelData.length || 100,
      rotation: 0,
      fill: '#87CEEB',
      color: '#87CEEB',
      rollNumber: panelData.rollNumber || `ROLL-${panels.length + 1}`,
      panelNumber: panelData.panelNumber || `${panels.length + 1}`,
      date: panelData.date || new Date().toISOString().slice(0, 10),
      location: panelData.location || '',
      isValid: true,
    };

    await addPanel(newPanel);
    setShowCreatePanelModal(false);
  };

  // Handle clearing localStorage and retrying
  const handleClearStorageAndRetry = async () => {
    clearLocalStorage();
    await refreshData();
  };

  return (
    <PanelLayoutErrorBoundary>
      <div className="h-full w-full">
        {/* Loading state */}
        {isLoading && <LoadingFallback />}

        {/* Error state */}
        {error && (
          <ErrorFallback
            error={error}
            onRetry={refreshData}
            onClearStorage={handleClearStorageAndRetry}
          />
        )}

        {/* Empty state */}
        {dataState.state === 'empty' && (
          <EmptyStateFallback
            onAddPanel={handleAddPanel}
            onImportLayout={() => console.log('Import layout clicked')}
          />
        )}

        {/* Loaded state with panels */}
        {dataState.state === 'loaded' && panels.length > 0 && (
          <PanelLayoutRefactored
            panels={panels}
            projectId={
              Array.isArray(params.id) ? params.id[0] || 'unknown' : params.id || 'unknown'
            }
            featureFlags={{
              ENABLE_PERSISTENCE: true,
              ENABLE_DRAGGING: true,
              ENABLE_LOCAL_STORAGE: true,
              ENABLE_DEBUG_LOGGING: process.env.NODE_ENV === 'development',
              ENABLE_WEBSOCKET_UPDATES: false,
            }}
          />
        )}

        {/* Loaded state but no panels */}
        {dataState.state === 'loaded' && panels.length === 0 && (
          <EmptyStateFallback
            onAddPanel={handleAddPanel}
            onImportLayout={() => console.log('Import layout clicked')}
          />
        )}

        {showCreatePanelModal && (
          <CreatePanelModal
            onClose={() => setShowCreatePanelModal(false)}
            onCreatePanel={handleCreatePanel}
          />
        )}
      </div>
    </PanelLayoutErrorBoundary>
  );
}
