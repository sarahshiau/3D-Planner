import { Injectable } from '@angular/core';
import { defer, firstValueFrom, forkJoin, fromEvent, merge, Observable, takeUntil, timeout, TimeoutError, timer } from 'rxjs';
import type { StoreTaskAction } from '../models/store-task-v2.model';
export type ProjectSaveAction = StoreTaskAction | 'rename';
import type { BaseTaskPayload } from '../models/task-payload.model';
import {
  mergeHeatmapIntoCompleteCalcResult, normalizeCompleteCalcResultResponse, resolveTaskOutputMetadata,
} from '../utils/result-payload.util';
import { isDuplicateTaskName } from '../utils/task-name.util';
import { TaskInputError } from '../utils/task-input-compatibility';
import { validateTaskComputeInput } from '../builders/store-task-v2.serializer';
import { ResultApiService } from './result-api.service';
import { SimulationApiService } from './simulation-api.service';
import { TaskApiService } from './task-api.service';

const PROGRESS_TIMEOUT_MS = 60 * 60 * 1000;
const PROGRESS_POLL_INTERVAL_MS = 3000;
const PROGRESS_POLL_REQUEST_TIMEOUT_MS = 10000;

class ProgressPollingTimeoutError extends Error {}
class UnconfirmedTaskError extends Error {
  constructor() {
    super('目前無法確認本輪任務是否已受理，請先查詢專案狀態，避免重複送出。');
  }
}

function lostResponse(error: unknown): boolean {
  return (error as {status?: number})?.status === 0 || error instanceof TimeoutError || isHttpTimeout(error);
}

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
type ComputeFailure = { kind: 'unknown'; message: string } | { kind: 'timeout'; message: string } | { kind: 'failure'; message?: string };
interface StoredResultTarget {
  taskId: string;
  sessionId: string;
  userId: string;
}

type StorePayloadBuilder = (signal: AbortSignal) => Promise<BaseTaskPayload>;

export function validatePreparedCompute(prepared: SimulationPayloads, planning: boolean): void {
  validateTaskComputeInput(prepared.store, planning);
  if (planning) prepared.validatePlanning?.();
}

interface SimulationPayloads {
  store: BaseTaskPayload;
  buildSimulation(): Pick<BaseTaskPayload, 'sessionid'>;
  validatePlanning?(): void;
  onStored?(): void;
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

type EngineProgress = {
  progress?: unknown;
  error?: { code?: string; msg?: string; detail?: { terminationReason?: string } } | null;
};

function readProgress(response: unknown, planning: boolean, rayTracingSeen: boolean): { value: number | null; complete: boolean } {
  const data = response as {
    pathLoss?: EngineProgress;
    rayTracing?: EngineProgress | null;
    progress?: unknown;
    data?: { progress?: unknown };
    result?: { progress?: unknown };
  } | null;
  if (planning || data?.pathLoss != null || rayTracingSeen) {
    const pathLoss = progressNumber(data?.pathLoss?.progress);
    const rayTracing = progressNumber(data?.rayTracing?.progress);
    if (pathLoss === -1 || rayTracing === -1) {
      const reason = pathLoss === -1 ? data?.pathLoss?.error : data?.rayTracing?.error;
      if (!planning) {
        const engine = pathLoss === -1 ? '路徑損耗' : '射線追蹤';
        const reasonText = [reason?.msg, reason?.code, reason?.detail?.terminationReason].filter(Boolean).join(' / ');
        throw new Error('模擬失敗（' + engine + '）' + (reasonText ? '：' + reasonText : ''));
      }
      if (reason?.code === 'TIMEOUT') throw new Error('規劃失敗，後端運算已逾時（TIMEOUT）');
      const label = pathLoss === -1 ? '規劃失敗' : '規劃失敗（射線追蹤）';
      const message = reason?.code === 'PLAN_NO_ANSWER' ? '找不到符合目標的部署方案' : reason?.msg;
      const info = [reason?.code, reason?.detail?.terminationReason].filter(Boolean).join(' / ');
      throw new Error(label + (message ? '：' + message : '') + (info ? '（' + info + '）' : ''));
    }
    if (planning && (pathLoss == null || pathLoss < 0 || pathLoss > 100)) {
      throw new Error('規劃進度回應缺少有效的 pathLoss.progress');
    }
    const rayTracingDisabled = data?.rayTracing === null && !rayTracingSeen;
    return {
      value: planning || rayTracing === null ? pathLoss : Math.min(pathLoss ?? 0, rayTracing),
      complete: pathLoss === 100 && (rayTracingDisabled || rayTracing === 100),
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

function isHttpTimeout(error: unknown): boolean {
  const status = (error as { status?: number } | null)?.status;
  return status === 408 || status === 504;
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

  classifyComputeFailure(error: unknown, planning = false): ComputeFailure {
    if (error instanceof UnconfirmedTaskError) return { kind: 'unknown', message: error.message };
    if (error instanceof TaskInputError) return { kind: 'failure', message: error.message };
    const detail = error as { status?: unknown; name?: unknown; message?: unknown } | null | undefined;
    const message = String(detail?.message ?? '').trim();
    if (error instanceof ProgressPollingTimeoutError) {
      return {
        kind: 'timeout',
        message: planning ? '前端已等待規劃進度 60 分鐘，已停止查詢。' : '前端已等待模擬進度 60 分鐘，已停止查詢。',
      };
    }
    if (message.startsWith('模擬失敗') || (planning && message.startsWith('規劃失敗'))) return { kind: 'failure', message };
    if (isHttpTimeout(error) || error instanceof TimeoutError || detail?.name === 'TimeoutError'
      || message.includes('timeout') || message.includes('Timeout')) {
      return { kind: 'timeout', message: planning ? '規劃流程中的單次請求逾時，請稍後再試。' : '運算逾時，請再試一次' };
    }

    if (planning && Number(detail?.status) === 409) return { kind: 'failure', message: '規劃任務忙碌中，請稍後再試' };
    if (planning && Number(detail?.status) === 422) {
      let body = (error as { error: unknown }).error;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
      const issues = (body as { errors?: unknown })?.errors;
      const explanation = Array.isArray(issues) ? issues.filter(item => typeof item === 'string').join('；') : '';
      return { kind: 'failure', message: '規劃資料未通過驗證' + (explanation ? '：' + explanation : '') };
    }
    if (/^(規劃|RIS |找不到已儲存|儲存回應|儲存缺少|模擬回應|運算期間|結果回應)/.test(message)) {
      return { kind: 'failure', message };
    }
    return { kind: 'failure' };
  }

  restoreProject(taskId: string, taskName: string): void {
    if (taskId.trim() !== this.savedId) this.restoreStoredResult('', '', false);
    this.savedId = taskId.trim();
    this.savedName = taskName;
  }

  actionFor(taskName: string): StoreTaskAction {
    if (!this.savedId) return 'create';
    if (taskName !== this.savedName) return 'storeAsNew';
    return this.draftAction;
  }

  private get draftAction(): 'storeAsCopy' | 'update' {
    return this.hasStoredResult ? 'storeAsCopy' : 'update';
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
    this.storedResultSessionId = available ? sessionId : '';
    this.storedResultTaskId = available ? taskId.trim() : '';
  }

  storedResultTarget(user: string, currentSessionId: string, displayedResult: unknown): StoredResultTarget | null {
    if (!this.hasStoredResult) return null;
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
    action: ProjectSaveAction,
    taskName: string,
    build: StorePayloadBuilder,
    signal = this.lifecycle.signal,
  ): Promise<{ action: StoreTaskAction; taskId: string; projectId: string; sessionId: string; previousResultId: string }> {
    const pending = this.saveQueue.then(async () => {
      this.checkActive(signal);
      if (!taskName) throw new Error('專案名稱不可為空');
      const projectId = this.savedId;
      const previousResultId = this.storedResultTaskId;
      // Re-evaluate queued draft writes after earlier saves have changed the active version.
      let resolvedAction = action;
      if (projectId && action === 'create') resolvedAction = this.actionFor(taskName);
      if (action === 'update' || action === 'storeAsCopy') resolvedAction = this.draftAction;
      if (resolvedAction !== 'create' && !projectId) {
        throw new Error('找不到已儲存的專案 ID，請先儲存專案');
      }

      const payload = await this.request(defer(() => build(signal)), signal);
      const sessionId = payload.sessionid?.trim();
      if (!sessionId) throw new Error('儲存缺少 sessionId，請重新登入後再試');
      if (this.savedId !== projectId) throw new Error('專案已變更');
      // SAV-02 keeps the original project and results. API storeAsNew moves the
      // original task, so a UI Save As must create an independent task instead.
      if (resolvedAction === 'rename' && this.hasStoredResult) {
        throw new Error('已有運算結果，請另存新檔以保留原結果。');
      }
      const apiAction = resolvedAction === 'rename' ? 'storeAsNew'
        : resolvedAction === 'storeAsNew' ? 'create' : resolvedAction;
      const requestId = apiAction === 'create' || apiAction === 'storeAsCopy' ? '' : projectId;
      const response = await this.request(this.taskApi.postStoreTask(payload, {
        action: apiAction, taskId: requestId, taskName,
      }), signal);
      if (this.savedId !== projectId) throw new Error('專案已變更');
      const returnedId = responseTaskId(response);
      if (resolvedAction === 'rename' && returnedId !== projectId) {
        throw new Error('改名回應的專案 ID 與請求不符');
      }
      if (resolvedAction === 'update' && returnedId && returnedId !== projectId) {
        throw new Error('更新回應的專案 ID 與請求不符');
      }
      const taskId = resolvedAction === 'update' ? projectId : returnedId;
      if (!taskId) throw new Error('儲存回應缺少任務 ID');
      if (resolvedAction !== 'update' && resolvedAction !== 'rename' && projectId && taskId === projectId) {
        throw new Error('儲存回應沿用原專案 ID');
      }
      if (taskId === previousResultId) throw new Error('儲存回應沿用原結果 ID');
      this.restoreProject(taskId, taskName);
      return { action: resolvedAction === 'rename' ? 'update' as const : resolvedAction, taskId, projectId, sessionId, previousResultId };
    });
    this.saveQueue = pending.then(() => undefined, () => undefined);
    return pending;
  }

  async compute(
    taskName: string,
    prepare: (signal: AbortSignal) => Promise<SimulationPayloads>,
    currentSessionId: () => string,
    signal: AbortSignal,
    onProgress: (percent: number) => void,
    mode: 'planning' | 'simulation' = 'simulation',
  ): Promise<{ task: SimulationTask; result: ReturnType<typeof normalizeCompleteCalcResultResponse> }> {
    let prepared!: SimulationPayloads;
    const planning = mode === 'planning';
    const action = this.actionFor(taskName);
    const projectId = this.savedId;
    let recoveringSave = false;
    const saved = await this.save(action, taskName, async runSignal => {
      prepared = await prepare(runSignal);
      validatePreparedCompute(prepared, planning);
      return prepared.store;
    }, signal).catch(error => {
      this.checkActive(signal);
      if (!lostResponse(error)) throw error;
      // A create/copy with no response has no new ID. Never query the source project instead.
      if (action !== 'update' || !projectId || projectId !== this.savedId || !prepared?.store.sessionid) {
        throw new UnconfirmedTaskError();
      }
      recoveringSave = true;
      return { taskId: projectId, projectId, action, previousResultId: this.storedResultTaskId, sessionId: prepared.store.sessionid };
    });
    const checkProject = () => {
      this.checkActive(signal);
      if (this.savedId !== saved.taskId) throw new Error('運算期間專案已變更');
      if (currentSessionId().trim() !== saved.sessionId) throw new Error('運算期間登入狀態已變更');
    };

    checkProject();
    if (!recoveringSave) prepared.onStored?.();
    const { sessionId } = saved;
    const payload = planning ? prepared.store : prepared.buildSimulation();
    if (payload.sessionid?.trim() !== sessionId) throw new Error('運算期間登入狀態已變更');
    const options = { taskId: saved.taskId, sessionId, taskName };
    let taskId = saved.taskId;
    let reconcile = recoveringSave;
    if (!reconcile) {
      try {
        const response = await this.request(planning ? this.simulationApi.postCalculation(payload, options)
          : this.simulationApi.postSimulation(payload, options), signal);
        taskId = responseTaskId(response);
      } catch (error) {
        checkProject();
        if (!lostResponse(error)) throw error;
        reconcile = true;
      }
    }
    checkProject();
    const label = planning ? '規劃' : '模擬';
    if (!taskId) throw new Error(label + '回應缺少任務 ID');
    if (saved.action !== 'update' && taskId === saved.projectId) throw new Error(label + '回應使用了原專案 ID');
    if (taskId === saved.previousResultId) throw new Error(label + '回應使用了原結果 ID');

    await this.poll(taskId, sessionId, signal, (percent) => {
      checkProject();
      onProgress(percent);
    }, planning, reconcile);
    checkProject();
    const [complete, heatmap] = await this.request(forkJoin([
      this.resultApi.getCompleteCalcResult(taskId, sessionId),
      this.resultApi.getHeatmap(taskId, sessionId),
    ]), signal);
    checkProject();
    const resultTaskId = readTaskId(complete);
    const resultSessionId = resolveTaskOutputMetadata(complete).sessionId;
    if (resultTaskId && resultTaskId !== taskId) throw new Error('結果回應的任務 ID 與' + label + '任務不符');
    if (resultSessionId && resultSessionId !== sessionId) throw new Error('結果回應的 sessionId 與' + label + '任務不符');

    return {
      task: { taskId, sessionId, taskName },
      result: mergeHeatmapIntoCompleteCalcResult(normalizeCompleteCalcResultResponse(complete), heatmap),
    };
  }

  async storeResult(task: SimulationTask, userId: string, signal = this.lifecycle.signal) {
    const projectId = this.savedId;
    const result = await this.request(this.taskApi.postStoreResult({ ...task, userId }), signal);
    if (this.savedId !== projectId) throw new Error('專案已變更');
    this.restoreStoredResult(task.taskId, task.sessionId, true);
    return result;
  }

  private async poll(
    taskId: string,
    sessionId: string,
    signal: AbortSignal,
    onProgress: (percent: number) => void,
    planning: boolean,
    reconcile = false,
  ): Promise<void> {
    const deadline = Date.now() + PROGRESS_TIMEOUT_MS;
    let rayTracingSeen = false;
    for (;;) {
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) break;
      try {
        const response = await this.request(
          this.resultApi.getProgress(taskId, sessionId), signal, Math.min(PROGRESS_POLL_REQUEST_TIMEOUT_MS, remainingMs),
        );
        if (Date.now() >= deadline) break;
        if (reconcile) {
          const reportedId = readTaskId(response);
          const reportedSession = displayedSessionId(response);
          if ((reportedId && reportedId !== taskId) || (reportedSession && reportedSession !== sessionId)) {
            throw new UnconfirmedTaskError();
          }
          if (progressNumber(response?.pathLoss?.progress ?? response?.progress) == null) {
            throw new UnconfirmedTaskError();
          }
          reconcile = false;
        }
        rayTracingSeen ||= response?.rayTracing != null;
        const progress = readProgress(response, planning, rayTracingSeen);
        if (progress.complete) {
          onProgress(100);
          return;
        }
        if (progress.value != null) onProgress(Math.min(95, Math.max(0, Math.round(progress.value))));
      } catch (error) {
        this.checkActive(signal);
        // Only retry the progress GET. A timeout on one read does not terminate or restart the job.
        if (reconcile && !lostResponse(error)) {
          // A 404 can also mean stored/expired. Only explicit rejection permits another submission.
          const detail = error as { status?: number; error?: { code?: string } };
          if (detail.status === 401 || detail.status === 403) throw error;
          if (detail.error?.code === 'NOT_ACCEPTED') throw new TaskInputError('本輪運算未受理，請再試一次。');
          throw new UnconfirmedTaskError();
        }
        const retryable = (error as { status?: number })?.status === 0 ||
          (reconcile && isHttpTimeout(error)) || error instanceof TimeoutError ||
          (planning ? isHttpTimeout(error) : isLegacyMalformedProgress(error));
        if (!retryable) throw error;
      }
      const delayMs = Math.min(PROGRESS_POLL_INTERVAL_MS, deadline - Date.now());
      if (delayMs <= 0) break;
      await this.request(timer(delayMs), signal);
    }
    if (reconcile) throw new UnconfirmedTaskError();
    throw new ProgressPollingTimeoutError((planning ? 'Planning' : 'Simulation') + ' progress polling timeout');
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
