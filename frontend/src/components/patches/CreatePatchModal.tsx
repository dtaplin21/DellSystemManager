'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { PATCH_CONFIG } from '@/types/patch';

interface CreatePatchModalProps {
  onClose: () => void;
  onCreatePatch: (patch: {
    patchNumber: string;
    date: string;
    location: string;
    notes: string;
    x: number;
    y: number;
    radius: number;
    diameter: number;
  }) => void;
}

export default function CreatePatchModal({ onClose, onCreatePatch }: CreatePatchModalProps) {
  const [patchData, setPatchData] = useState({
    patchNumber: '',
    date: new Date().toISOString().slice(0, 10),
    location: '',
    notes: '',
    diameter: PATCH_CONFIG.DIAMETER.toFixed(2),
    radius: PATCH_CONFIG.RADIUS.toFixed(2),
    x: 100,
    y: 100,
  });

  const [errors, setErrors] = useState<Record<string, string>>({});

  const validate = () => {
    const newErrors: Record<string, string> = {};
    const diameter = Number(patchData.diameter);
    const radius = Number(patchData.radius);

    if (!patchData.patchNumber) {
      newErrors.patchNumber = 'Patch number is required';
    }
    if (!Number.isFinite(diameter) || diameter <= 0) {
      newErrors.diameter = 'Enter a diameter greater than 0';
    }
    if (!Number.isFinite(radius) || radius <= 0) {
      newErrors.radius = 'Enter a radius greater than 0';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;

    if (name === 'diameter') {
      const diameter = Number(value);
      setPatchData({
        ...patchData,
        diameter: value,
        radius:
          Number.isFinite(diameter) && diameter > 0 ? (diameter / 2).toFixed(2) : patchData.radius,
      });
      return;
    }

    if (name === 'radius') {
      const radius = Number(value);
      setPatchData({
        ...patchData,
        radius: value,
        diameter:
          Number.isFinite(radius) && radius > 0 ? (radius * 2).toFixed(2) : patchData.diameter,
      });
      return;
    }

    setPatchData({
      ...patchData,
      [name]: value,
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (validate()) {
      onCreatePatch({
        patchNumber: patchData.patchNumber,
        date: patchData.date,
        location: patchData.location,
        notes: patchData.notes,
        x: patchData.x,
        y: patchData.y,
        diameter: Number(patchData.diameter),
        radius: Number(patchData.radius),
      });
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
      <div className="bg-white rounded-lg p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-2xl font-bold">Add New Patch</h2>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-700">
            &times;
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
            <div>
              <label className="block mb-1">Date</label>
              <input
                type="date"
                name="date"
                value={patchData.date}
                onChange={handleChange}
                className="w-full p-2 border rounded"
              />
            </div>

            <div>
              <label className="block mb-1">
                Patch Number *
                {errors.patchNumber && (
                  <span className="text-red-500 ml-1 text-sm">{errors.patchNumber}</span>
                )}
              </label>
              <input
                type="text"
                name="patchNumber"
                value={patchData.patchNumber}
                onChange={handleChange}
                className={`w-full p-2 border rounded ${errors.patchNumber ? 'border-red-500' : ''}`}
                placeholder="e.g. PATCH-01"
              />
            </div>

            <div>
              <label className="block mb-1">
                Diameter (ft)
                {errors.diameter && (
                  <span className="text-red-500 ml-1 text-sm">{errors.diameter}</span>
                )}
              </label>
              <input
                type="number"
                name="diameter"
                min="0.01"
                step="0.01"
                value={patchData.diameter}
                onChange={handleChange}
                className={`w-full p-2 border rounded ${errors.diameter ? 'border-red-500' : ''}`}
              />
            </div>

            <div>
              <label className="block mb-1">
                Radius (ft)
                {errors.radius && (
                  <span className="text-red-500 ml-1 text-sm">{errors.radius}</span>
                )}
              </label>
              <input
                type="number"
                name="radius"
                min="0.01"
                step="0.01"
                value={patchData.radius}
                onChange={handleChange}
                className={`w-full p-2 border rounded ${errors.radius ? 'border-red-500' : ''}`}
              />
            </div>
          </div>

          <p className="text-xs text-gray-500 mb-4">
            These dimensions are saved with the patch details. Every patch is drawn at the same size
            on the layout.
          </p>

          <div className="mb-4">
            <label className="block mb-1">Patch Location / Comment</label>
            <textarea
              name="location"
              value={patchData.location}
              onChange={handleChange}
              className="w-full p-2 border rounded"
              placeholder="e.g. Northeast corner, 2' inset"
              rows={2}
            />
          </div>

          <div className="mb-4">
            <label className="block mb-1">Notes</label>
            <textarea
              name="notes"
              value={patchData.notes}
              onChange={handleChange}
              className="w-full p-2 border rounded"
              placeholder="Additional notes about this patch"
              rows={2}
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">Create Patch</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
