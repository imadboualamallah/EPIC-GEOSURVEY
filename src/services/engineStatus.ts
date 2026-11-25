/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface EngineFlag {
  configured: boolean;
  detail?: string;
}

export interface EngineStatusResponse {
  rtklib: EngineFlag;
  gemini: EngineFlag & { model?: string };
  nodeodm: EngineFlag;
  dwg: EngineFlag;
}

export async function fetchEngineStatus(rtklibPath?: string): Promise<EngineStatusResponse> {
  const q = rtklibPath ? `?rtklibPath=${encodeURIComponent(rtklibPath)}` : '';
  const res = await fetch(`/api/system/engines${q}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as EngineStatusResponse;
}
