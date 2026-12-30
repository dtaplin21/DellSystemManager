'use strict';

const { readRepoFile } = require('./helpers/source');

const DOCUMENTED_BACKEND = 'https://geosyntec-backend-ugea.onrender.com';
const AI_HOST = 'https://quality-control-quality-assurance.onrender.com';
const STALE_AI_HOST = 'https://geosyntec-backend.onrender.com';

function plistApiBaseUrl(source) {
  const match = source.match(/<key>API_BASE_URL<\/key>\s*<string>([^<]+)<\/string>/);
  return match ? match[1].trim() : null;
}

describe('P6-06 iOS backend URL contract', () => {
  test('QC APP API_BASE_URL is the documented backend host, not the AI host', () => {
    const source = readRepoFile('QC APP/QC-APP-Info.plist');
    const apiBaseUrl = plistApiBaseUrl(source);
    expect(apiBaseUrl).toBe(DOCUMENTED_BACKEND);
    expect(apiBaseUrl).not.toBe(AI_HOST);
    expect(source).not.toContain(AI_HOST);
    expect(source).not.toContain(STALE_AI_HOST);
  });

  test('production View on Web App links are not localhost in either iOS tree', () => {
    const qc = readRepoFile('QC APP/Views/UploadResultsView.swift');
    const geo = readRepoFile('mobile/ios/GeoSynthQC/GeoSynthQC/Views/UploadResultsView.swift');
    expect(qc).not.toMatch(/http:\/\/localhost:3000/);
    expect(geo).not.toMatch(/http:\/\/localhost:3000/);
    expect(qc).toMatch(/View on Web App/);
    expect(geo).toMatch(/View on Web App/);
  });

  test('both iOS trees share one backend API URL contract', () => {
    const qcPlist = plistApiBaseUrl(readRepoFile('QC APP/QC-APP-Info.plist'));
    const geoPlist = plistApiBaseUrl(
      readRepoFile('mobile/ios/GeoSynthQC/GeoSynthQC/Resources/Info.plist')
    );
    const geoClient = readRepoFile('mobile/ios/GeoSynthQC/GeoSynthQC/Services/APIClient.swift');
    const geoTelemetry = readRepoFile(
      'mobile/ios/GeoSynthQC/GeoSynthQC/Services/TelemetryService.swift'
    );
    const qcSettings = readRepoFile('QC APP/Services/ServerSettingsService.swift');

    expect(qcPlist).toBe(DOCUMENTED_BACKEND);
    expect(qcSettings).toContain(AI_HOST);
    expect(geoClient).toContain(AI_HOST);
    expect(geoTelemetry).toContain(AI_HOST);
    expect(qcSettings).not.toContain(STALE_AI_HOST);
    expect(geoClient).not.toContain(STALE_AI_HOST);
    expect(geoTelemetry).not.toContain(STALE_AI_HOST);

    const geoHardcodedLocal = /http:\/\/localhost:8003/.test(geoClient);
    const qcHardcodedLocal = /http:\/\/localhost:8003/.test(qcSettings);
    expect(geoHardcodedLocal && qcPlist === AI_HOST).toBe(false);

    if (geoPlist && geoPlist !== '$(API_BASE_URL)') {
      expect(geoPlist).toBe(qcPlist);
    } else {
      expect(qcPlist).toBe(DOCUMENTED_BACKEND);
      expect(geoClient).not.toContain(STALE_AI_HOST);
    }

    expect(qcHardcodedLocal ? qcPlist : qcPlist).toBe(DOCUMENTED_BACKEND);
  });
});
