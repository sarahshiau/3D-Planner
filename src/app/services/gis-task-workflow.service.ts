import { Injectable } from '@angular/core';
import { defer, firstValueFrom, forkJoin, fromEvent, merge, Observable, takeUntil, timeout, TimeoutError, timer } from 'rxjs';
import type { StoreTaskAction } from '../models/store-task-v2.model';
import type { BaseTaskPayload } from '../models/task-payload.model';
import {
  mergeHeatmapIntoCompleteCalcResult, normalizeCompleteCalcResultResponse, resolveTaskOutputMetadata,
} from '../utils/result-payload.util';
import { isDuplicateTaskName } from '../utils/task-name.util';
import { ResultApiService } from './result-api.service';
import { SimulationApiService } from './simulation-api.service';
import { TaskApiService } from './task-api.service';

const PROGRESS_POLL_MAX_ATTEMPTS = 200;
const PROGRESS_POLL_INTERVAL_MS = 3000;
const PROGRESS_POLL_REQUEST_TIMEOUT_MS = 10000;

export interface SimulationTask {
  taskId: string;
  sessionId: string;
  taskName: string;
}

export function requiresRayTracingTerminal(canUseRayTracing: boolean, terminalCount: number): boolean {
  return canUseRayTracing && terminalCount === 0;
}

type EditorOperationKind = 'save' | 'compute' | 'readResult' | 'storeResult';
type ComputeAvailability = 'ready' | 'inactive' | 'busy' | 'no-station' | 'needs-terminal';
type ComputeFailure = { kind: 'timeout' } | { kind: 'failure'; message?: string };
interface StoredResultTarget {
  taskId: string;
  sessionId: string;
  userId: string;
}

type StorePayloadBuilder = (signal: AbortSignal) => Promise<BaseTaskPayload>;

interface SimulationPayloads {
  store: BaseTaskPayload;
  buildSimulation(): Pick<BaseTaskPayload, 'sessionid'>;
}

function readTaskId(raw: unknown): string {
  if (!raw || typeof raw !== 'object') return '';
  const data = raw as Record<string, unknown>;
  const metadata = data['metadata'] as Record<string, unknown> | undefined;
  return [metadata?.['taskId'], metadata?.['taskid'], data['taskId'], data['taskid']]
    .find((value): value is string => typeof value === 'string' && !!value.trim())?.trim() ?? '';
}

function responseTaskId(response: { body: string | null }): string {
  const body = response.body;
  if (!body) return '';
  try {
    return readTaskId(JSON.parse(body));
  } catch {
    return '';
  }
}

function progressNumber(raw: unknown): number | null {
  if (typeof raw !== 'number' && (typeof raw !== 'string' || !raw.trim())) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function readProgress(response: unknown): { value: number | null; complete: boolean } {
  const data = response as {
    pathLoss?: { progress?: unknown };
    rayTracing?: { progress?: unknown } | null;
    progress?: unknown;
    data?: { progress?: unknown };
    result?: { progress?: unknown };
  } | null;
  const modern = data?.pathLoss != null || data?.rayTracing != null;
  if (modern) {
    const pathLoss = progressNumber(data?.pathLoss?.progress);
    const rayTracing = progressNumber(data?.rayTracing?.progress);
    if (pathLoss === -1 || rayTracing === -1) throw new Error('Simulation progress reported error (progress: -1)');
    return {
      value: rayTracing === null ? pathLoss : Math.min(pathLoss ?? 0, rayTracing),
      complete: pathLoss === 100 && (data?.rayTracing == null || rayTracing === 100),
    };
  }

  const value = progressNumber(data?.progress ?? data?.data?.progress ?? data?.result?.progress);
  if (value === -1) throw new Error('Simulation progress reported error (progress: -1)');
  return { value, complete: value === 100 || value === 1 };
}

function isLegacyMalformedProgress(error: unknown): boolean {
  const failure = error as { error?: { text?: string } | string } | null;
  const text = typeof failure?.error === 'string' ? failure.error : failure?.error?.text ?? '';
  return text.includes('"progress":,"index":-1') || text.includes('\\"progress\\":,\\"index\\":-1');
}

function displayedSessionId(raw: unknown): string {
  const source = raw && typeof raw === 'object' ? raw as Record<string, unknown> : null;
  return String(resolveTaskOutputMetadata(raw).sessionId || source?.['sessionId'] || source?.['sessionid'] || '').trim();
}

/** One instance belongs to one editor and owns its saved project identity. */
@Injectable()
export class GisTaskWorkflow {
  private readonly lifecycle = new AbortController();
  private saveQueue: Promise<void> = Promise.resolve();
  private savedId = '';
  private savedName = '';
  private operation: { kind: EditorOperationKind; controller: AbortController } | null = null;
  private storedResultAvailable = false;
  private storedResultTaskId = '';
  private storedResultSessionId = '';

  constructor(
    private readonly taskApi: TaskApiService,
    private readonly simulationApi: SimulationApiService,
    private readonly resultApi: ResultApiService,
  ) {}

  get projectTaskId(): string {
    return this.savedId;
  }

  get signal(): AbortSignal {
    return this.lifecycle.signal;
  }

  computeAvailability(context: {
    editing: boolean;
    showingComputeDialog: boolean;
    hasStation(): boolean;
    rayTracing: boolean;
    terminals: number;
  }): ComputeAvailability {
    if (!context.editing || this.signal.aborted) return 'inactive';
    if (this.busy || context.showingComputeDialog) return 'busy';
    if (!context.hasStation()) return 'no-station';
    if (requiresRayTracingTerminal(context.rayTracing, context.terminals)) return 'needs-terminal';
    return 'ready';
  }

  classifyComputeFailure(error: unknown): ComputeFailure {
    const detail = error as { status?: unknown; name?: unknown; message?: unknown } | null | undefined;
    if (Number(detail?.status) === 504 || error instanceof TimeoutError || detail?.name === 'TimeoutError') {
      return { kind: 'timeout' };
    }

    const message = String(detail?.message ?? '').trim();
    if (message.includes('timeout') || message.includes('Timeout')) return { kind: 'timeout' };

    if (/^(找不到已儲存|儲存回應|儲存缺少|模擬回應|運算期間|結果回應)/.test(message)) {
      return { kind: 'failure', message };
    }
    return { kind: 'failure' };
  }

  restoreProject(taskId: string, taskName: string): void {
    this.savedId = taskId.trim();
    this.savedName = taskName;
  }

  actionFor(taskName: string): StoreTaskAction {
    if (!this.savedId) return 'create';
    return taskName === this.savedName ? 'update' : 'storeAsNew';
  }

  planSave(taskName: string, existingNames: readonly string[] = []) {
    const action = this.actionFor(taskName);
    return { action, duplicate: action === 'storeAsNew' && isDuplicateTaskName(taskName, existingNames) };
  }

  async readExistingProjectNames(userId: string, sessionId: string, signal: AbortSignal): Promise<string[]> {
    const response = await this.request(this.taskApi.getTaskNameGroupList(userId, sessionId), signal);
    return (response?.taskNameGroupList ?? []).map(item => String(item.taskName ?? '').trim()).filter(Boolean);
  }

  get busy(): boolean {
    return this.operation !== null;
  }

  isRunning(kind: EditorOperationKind): boolean {
    return this.operation?.kind === kind;
  }

  async runEditorOperation(kind: EditorOperationKind, work: (signal: AbortSignal) => Promise<void>): Promise<void> {
    if (this.busy || this.lifecycle.signal.aborted) return;
    const operation = { kind, controller: new AbortController() };
    this.operation = operation;
    try {
      await work(operation.controller.signal);
    } finally {
      if (this.operation === operation) this.operation = null;
    }
  }

  cancelOperation(kind: EditorOperationKind): void {
    if (this.operation?.kind !== kind) return;
    this.operation.controller.abort();
    this.operation = null;
  }

  get hasStoredResult(): boolean {
    return this.storedResultAvailable;
  }

  restoreStoredResult(taskId: string, sessionId: string, available: boolean): void {
    this.storedResultAvailable = available;
    this.storedResultSessionId = sessionId;
    if (available) this.storedResultTaskId = taskId.trim();
  }

  rememberStoredResult(taskId: string): void {
    this.storedResultAvailable = true;
    this.storedResultTaskId = taskId.trim();
  }

  storedResultTarget(user: string, currentSessionId: string, displayedResult: unknown): StoredResultTarget | null {
    const taskId = (this.storedResultTaskId || this.savedId).trim();
    const sessionId = (this.storedResultSessionId || displayedSessionId(displayedResult) || currentSessionId || '').trim();
    const userId = String(user ?? '').trim();
    return taskId && sessionId && userId ? { taskId, sessionId, userId } : null;
  }

  async readStoredResult({ taskId, sessionId, userId }: StoredResultTarget, signal: AbortSignal) {
    const projectId = this.savedId;
    const [raw, heatmap] = await this.request(forkJoin([
      this.taskApi.getHistoryDetail(userId, sessionId, taskId),
      this.resultApi.getHeatmap(taskId, sessionId),
    ]), signal, null);
    if (this.savedId !== projectId) throw new Error('專案已變更');
    const normalized = normalizeCompleteCalcResultResponse(raw);
    const detail = resolveTaskOutputMetadata(normalized);
    if (detail.taskId && detail.taskId !== taskId) throw new Error('歷史結果的任務 ID 與請求不符');
    if (detail.sessionId && detail.sessionId !== sessionId) throw new Error('歷史結果的 sessionId 與請求不符');
    if (detail.sessionId) this.storedResultSessionId = detail.sessionId;
    this.storedResultTaskId = taskId;
    return mergeHeatmapIntoCompleteCalcResult(normalized, heatmap);
  }

  close(): void {
    this.lifecycle.abort();
    this.operation?.controller.abort();
    this.operation = null;
  }

  save(
    action: StoreTaskAction,
    taskName: string,
    build: StorePayloadBuilder,
    signal = this.lifecycle.signal,
  ): Promise<{ action: StoreTaskAction; taskId: string; projectId: string; sessionId: string }> {
    const pending = this.saveQueue.then(async () => {
      this.checkActive(signal);
      if (!taskName) throw new Error('專案名稱不可為空');
      const projectId = this.savedId;
      const resolvedAction = action === 'create' && projectId ? this.actionFor(taskName) : action;
      if (resolvedAction !== 'create' && !projectId) {
        throw new Error('找不到已儲存的專案 ID，請先儲存專案');
      }

      const payload = await this.request(defer(() => build(signal)), signal);
      const sessionId = payload.sessionid?.trim();
      if (!sessionId) throw new Error('儲存缺少 sessionId，請重新登入後再試');
      if (this.savedId !== projectId) throw new Error('專案已變更');
      const requestId = resolvedAction === 'create' || resolvedAction === 'storeAsCopy' ? '' : projectId;
      const response = await this.request(this.taskApi.postStoreTask(payload, {
        action: resolvedAction, taskId: requestId, taskName,
      }), signal);
      if (this.savedId !== projectId) throw new Error('專案已變更');
      const returnedId = responseTaskId(response);
      if (resolvedAction === 'update' && returnedId && returnedId !== projectId) {
        throw new Error('更新回應的專案 ID 與請求不符');
      }
      const taskId = resolvedAction === 'update' ? projectId : returnedId;
      if (!taskId) throw new Error('儲存回應缺少任務 ID');
      if (resolvedAction !== 'update' && projectId && taskId === projectId) {
        throw new Error('儲存回應沿用原專案 ID');
      }
      if (resolvedAction !== 'storeAsCopy') this.restoreProject(taskId, taskName);
      if (resolvedAction === 'storeAsNew') {
        this.storedResultAvailable = false;
        this.storedResultTaskId = '';
      }
      return { action: resolvedAction, taskId, projectId, sessionId };
    });
    this.saveQueue = pending.then(() => undefined, () => undefined);
    return pending;
  }

  async simulate(
    taskName: string,
    prepare: (signal: AbortSignal) => Promise<SimulationPayloads>,
    currentSessionId: () => string,
    signal: AbortSignal,
    onProgress: (percent: number) => void,
  ): Promise<{ task: SimulationTask; result: ReturnType<typeof normalizeCompleteCalcResultResponse> }> {
    let prepared!: SimulationPayloads;
    const copy = await this.save('storeAsCopy', taskName, async runSignal => {
      prepared = await prepare(runSignal);
      return prepared.store;
    }, signal);
    const checkProject = () => {
      this.checkActive(signal);
      if (this.savedId !== copy.projectId) throw new Error('運算期間專案已變更');
    };

    checkProject();
    const { sessionId } = copy;
    if (currentSessionId().trim() !== sessionId) throw new Error('運算期間登入狀態已變更');
    const payload = prepared.buildSimulation();
    if (payload.sessionid?.trim() !== sessionId) throw new Error('運算期間登入狀態已變更');
    const response = await this.request(this.simulationApi.postSimulation(payload, {
      taskId: copy.taskId, sessionId, taskName,
    }), signal);
    checkProject();
    const taskId = responseTaskId(response);
    if (!taskId) throw new Error('模擬回應缺少任務 ID');
    if (taskId === copy.projectId) throw new Error('模擬回應使用了編輯專案 ID');

    await this.poll(taskId, sessionId, signal, (percent) => {
      checkProject();
      onProgress(percent);
    });
    checkProject();
    const [complete, heatmap] = await this.request(forkJoin([
      this.resultApi.getCompleteCalcResult(taskId, sessionId),
      this.resultApi.getHeatmap(taskId, sessionId),
    ]), signal);
    checkProject();
    const resultTaskId = readTaskId(complete);
    const resultSessionId = resolveTaskOutputMetadata(complete).sessionId;
    if (resultTaskId && resultTaskId !== taskId) throw new Error('結果回應的任務 ID 與模擬任務不符');
    if (resultSessionId && resultSessionId !== sessionId) throw new Error('結果回應的 sessionId 與模擬任務不符');

    return {
      task: { taskId, sessionId, taskName },
      result: mergeHeatmapIntoCompleteCalcResult(normalizeCompleteCalcResultResponse(complete), heatmap),
    };
  }

  storeResult(task: SimulationTask, userId: string, signal = this.lifecycle.signal) {
    return this.request(this.taskApi.postStoreResult({ ...task, userId }), signal);
  }

  private async poll(
    taskId: string,
    sessionId: string,
    signal: AbortSignal,
    onProgress: (percent: number) => void,
  ): Promise<void> {
    for (let attempt = 1; attempt <= PROGRESS_POLL_MAX_ATTEMPTS; attempt++) {
      try {
        const response = await this.request(
          this.resultApi.getProgress(taskId, sessionId), signal, PROGRESS_POLL_REQUEST_TIMEOUT_MS,
        );
        const progress = readProgress(response);
        if (progress.complete) {
          onProgress(100);
          return;
        }
        if (progress.value != null) onProgress(Math.min(95, Math.max(0, Math.round(progress.value))));
      } catch (error) {
        this.checkActive(signal);
        if (isLegacyMalformedProgress(error)) return;
        if (!(error instanceof TimeoutError)) throw error;
      }
      if (attempt < PROGRESS_POLL_MAX_ATTEMPTS) await this.request(timer(PROGRESS_POLL_INTERVAL_MS), signal);
    }
    throw new Error('Simulation progress polling timeout');
  }

  private checkActive(signal: AbortSignal): void {
    this.lifecycle.signal.throwIfAborted();
    signal.throwIfAborted();
  }

  private async request<T>(source: Observable<T>, signal: AbortSignal, timeoutMs: number | null = 30000): Promise<T> {
    this.checkActive(signal);
    const abort$ = fromEvent(signal, 'abort');
    const stopped$ = signal === this.lifecycle.signal ? abort$ : merge(abort$, fromEvent(this.lifecycle.signal, 'abort'));
    try {
      const response = timeoutMs === null ? source : source.pipe(timeout(timeoutMs));
      const result = await firstValueFrom(response.pipe(takeUntil(stopped$)));
      this.checkActive(signal);
      return result;
    } catch (error) {
      this.checkActive(signal);
      throw error;
    }
  }
}
